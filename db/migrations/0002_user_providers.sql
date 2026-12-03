create table user_providers (
  user_id uuid primary key references users on delete cascade,
  protocol text not null check (protocol in ('anthropic', 'openai-compatible')),
  base_url text not null,
  encrypted_key text,
  model text not null,
  updated_at timestamptz not null default now(),
  check (protocol <> 'anthropic' or encrypted_key is not null)
);

alter table user_providers enable row level security;
alter table user_providers force row level security;
create policy user_providers_owner on user_providers
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

grant select, insert, update, delete on user_providers to mindsprout_app;
