create table ai_usage (
  user_id uuid not null references users on delete cascade,
  day date not null,
  mode text not null check (mode in ('generate', 'grow')),
  calls integer not null check (calls > 0),
  primary key (user_id, day, mode)
);

alter table ai_usage enable row level security;
alter table ai_usage force row level security;
create policy ai_usage_owner on ai_usage
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

grant select, insert, update on ai_usage to mindsprout_app;
