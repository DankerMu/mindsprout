import type { Sql } from 'postgres';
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
          // Its own statement: a statement that waits for the lock keeps its pre-wait snapshot
          // of map_versions, so the snapshot below must start only after the lock is held.
          const stored = await tx`select 1 from maps where id = ${map.id} for update`;
          // The overwritten roots never leave the database: compared and counted where stored.
          const inserted = stored.length
            ? await tx`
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
          where m.id = ${map.id} and m.schema_version = 1
            and m.map->'roots' <> (${document}::jsonb)->'roots'
            and coalesce((
              select v.created_at <= now() - interval '10 minutes' from map_versions v
              where v.owner_id = m.owner_id and v.map_id = m.id order by v.id desc limit 1
            ), true)
          returning id
        `
            : [];
          if (inserted.length)
            await tx`
          delete from map_versions where id in (
            select id from map_versions where map_id = ${map.id} order by id desc offset 20
          )
        `;
          await tx`
          insert into maps (owner_id, id, schema_version, map)
          values (${userId}, ${map.id}, 1, ${document})
          on conflict (owner_id, id) do update
          set schema_version = excluded.schema_version, map = excluded.map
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
    };
  }
}
