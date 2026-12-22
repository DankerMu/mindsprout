create table map_versions (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  map_id text not null,
  roots jsonb not null,
  node_count integer not null,
  created_at timestamptz not null default now(),
  foreign key (owner_id, map_id) references maps (owner_id, id) on delete cascade
);
create index map_versions_owner_map_id_id on map_versions (owner_id, map_id, id);

alter table map_versions enable row level security;
alter table map_versions force row level security;
create policy map_versions_owner on map_versions
  using (owner_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (owner_id = nullif(current_setting('app.user_id', true), '')::uuid);

grant select, insert, delete on map_versions to mindsprout_app;
