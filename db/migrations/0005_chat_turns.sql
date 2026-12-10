create table chat_turns (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  map_id text not null,
  kind text not null check (kind in ('turn', 'summary')),
  user_text text,
  assistant_text text not null,
  changes jsonb,
  status text check (status in ('completed', 'stopped', 'failed')),
  input_tokens integer,
  estimated_tokens integer,
  created_at timestamptz not null default now(),
  foreign key (owner_id, map_id) references maps (owner_id, id) on delete cascade
);
create index chat_turns_owner_map_id_id on chat_turns (owner_id, map_id, id);

alter table chat_turns enable row level security;
alter table chat_turns force row level security;
create policy chat_turns_owner on chat_turns
  using (owner_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (owner_id = nullif(current_setting('app.user_id', true), '')::uuid);

grant select, insert, delete on chat_turns to mindsprout_app;
