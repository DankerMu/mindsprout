import type { Parameter, Sql, TransactionSql } from 'postgres';
import {
  byRecency,
  type MapRepository,
  type MapSummary,
  type MapVersions,
  type MindMap,
  UnsupportedSchemaVersionError,
} from '../acl/map';

type MapRow = { map: MindMap } & Record<'schema_version', number>;
type VersionRow = { id: string } & Record<'created_at', Date> & Record<'node_count', number>;

// Serialize saves and restores without blocking the foreign key check of a chat turn.
// Read map_versions in a later statement so it sees changes committed while this lock waited.
async function lockMap(tx: TransactionSql, mapId: string) {
  const [row] = await tx<Pick<MapRow, 'schema_version'>[]>`
    select schema_version from maps where id = ${mapId} for no key update
  `;
  return row;
}

// Stores the map's current roots as a version; they never leave the database: compared and
// counted where stored. Given a save's incoming document, it stores one only when the roots differ
// and the newest version is at least 10 minutes old (design D7); without one it always stores.
function snapshot(tx: TransactionSql, mapId: string, incoming?: Parameter) {
  return tx`
  insert into map_versions (owner_id, map_id, roots, node_count)
  select m.owner_id, m.id, m.map->'roots', (
    with recursive nodes(node) as (
      select jsonb_array_elements(m.map->'roots')
      union all
      select jsonb_array_elements(node->'children') from nodes
    )
    select count(*) from nodes
  )
  from maps m
  where m.id = ${mapId} and m.schema_version = 1 and (${incoming === undefined} or (
    m.map->'roots' <> (${incoming ?? null}::jsonb)->'roots'
    and coalesce((
      select v.created_at <= now() - interval '10 minutes' from map_versions v
      where v.owner_id = m.owner_id and v.map_id = m.id order by v.id desc limit 1
    ), true)
  ))
  returning id
`;
}

// A version id the bigint column can hold, checked before it reaches a cast that would fail.
function storableVersionId(id: string): boolean {
  return /^\d+$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

// Retention: all but the map's newest 20 versions go; age expires none.
function trim(tx: TransactionSql, mapId: string) {
  return tx`
  delete from map_versions where id in (
    select id from map_versions where map_id = ${mapId} order by id desc offset 20
  )
`;
}

export class PostgresMapStore {
  constructor(private readonly sql: Sql) {}

  forUser(userId: string): MapRepository {
    return {
      list: () =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const rows = await tx<MapSummary[]>`
          select id, title, updated_at as "updatedAt" from maps
          where title is not null and updated_at is not null
          order by updated_at desc, id collate "C" asc
        `;
          return Array.from(rows).sort(byRecency);
        }),
      get: (id) =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const [row] = await tx<MapRow[]>`select map, schema_version from maps where id = ${id}`;
          if (!row) return undefined;
          if (row.schema_version > 1)
            throw new UnsupportedSchemaVersionError(row.schema_version, 1);
          return row.map;
        }),
      put: (map) =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const document = tx.json(map);
          // A missing row cannot be locked. If another first save wins, lock its row
          // before versioning it, or try the insert again if it was deleted meanwhile.
          while (!(await lockMap(tx, map.id))) {
            const created = await tx`
              insert into maps (owner_id, id, schema_version, map)
              values (${userId}, ${map.id}, 1, ${document})
              on conflict (owner_id, id) do nothing returning id
            `;
            if (created.length) return;
          }
          const inserted = await snapshot(tx, map.id, document);
          if (inserted.length) await trim(tx, map.id);
          await tx`
            update maps set schema_version = 1, map = ${document}
            where owner_id = ${userId} and id = ${map.id}
          `;
        }),
      delete: (id) =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          await tx`delete from maps where id = ${id}`;
        }),
    };
  }

  // Under RLS a map the user does not have lists [] like a map without versions; the route
  // tells the two apart by reading the map first (design D8).
  versionsForUser(userId: string): MapVersions {
    return {
      list: (mapId) =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          // Ordered by the bigint id here: postgres.js returns it as a string, which sorts wrong.
          const rows = await tx<VersionRow[]>`
          select id, created_at, node_count from map_versions
          where map_id = ${mapId} order by id desc limit 20
        `;
          return rows.map((row) => ({
            id: row.id,
            createdAt: row.created_at.toISOString(),
            nodeCount: row.node_count,
          }));
        }),
      restore: (mapId, versionId) =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const locked = await lockMap(tx, mapId);
          if (!locked) return undefined;
          if (locked.schema_version !== 1)
            throw new UnsupportedSchemaVersionError(locked.schema_version, 1);
          if (!storableVersionId(versionId)) return undefined;
          const found = await tx`
          select 1 from map_versions where id = ${versionId} and map_id = ${mapId}
        `;
          if (!found.length) return undefined;
          await snapshot(tx, mapId);
          // Read before the trim, so the oldest of 20 is restored too. The stamp has the form of
          // toISOString(), which every other writer of updatedAt uses and the map list sorts by.
          const [restored] = await tx<[Pick<MapRow, 'map'>]>`
          update maps m set map = m.map || jsonb_build_object(
            'roots', v.roots,
            'updatedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          )
          from map_versions v
          where m.id = ${mapId} and v.id = ${versionId} and v.owner_id = m.owner_id
            and v.map_id = m.id
          returning m.map
        `;
          await trim(tx, mapId);
          return restored.map;
        }),
    };
  }
}
