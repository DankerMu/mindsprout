alter table user_providers
  add column context_tokens integer check (context_tokens between 1000 and 10000000);
