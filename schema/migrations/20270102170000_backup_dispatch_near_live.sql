-- Near-live GitHub backup dispatch. The token is NOT in this file.
-- Nic stores a fine-grained PAT in Vault as github_backup_dispatch_token.
-- If that secret is absent, the trigger is a no-op.
-- public.kb_anchors is a view, so AFTER STATEMENT triggers attach to kb.anchors
-- and kb.contributions (the admitted-contributions table).

begin;

create extension if not exists pg_net with schema extensions;

-- pg_net queues Authorization headers until the request is sent. Keep those
-- rows off anon/authenticated even if a login role is added later.
revoke all on schema net from public, anon, authenticated;
revoke all on all tables in schema net from public, anon, authenticated;
revoke all on all sequences in schema net from public, anon, authenticated;
revoke all on all functions in schema net from public, anon, authenticated;

create table if not exists private.backup_dispatch_throttle (
  id boolean primary key default true check (id),
  last_dispatch_at timestamptz not null default '-infinity'::timestamptz
);
insert into private.backup_dispatch_throttle (id, last_dispatch_at)
values (true, '-infinity'::timestamptz)
on conflict (id) do nothing;

alter table private.backup_dispatch_throttle enable row level security;
alter table private.backup_dispatch_throttle force row level security;
revoke all on private.backup_dispatch_throttle from public, anon, authenticated;

create or replace function app.dispatch_github_backup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_claimed boolean := false;
begin
  select s.decrypted_secret
    into v_token
    from vault.decrypted_secrets s
   where s.name = 'github_backup_dispatch_token'
   limit 1;

  if v_token is null or btrim(v_token) = '' then
    return;
  end if;

  -- Fine-grained GitHub PATs only. Anything else is ignored and never logged.
  if v_token !~ '^github_pat_' then
    return;
  end if;

  update private.backup_dispatch_throttle
     set last_dispatch_at = pg_catalog.now()
   where id = true
     and last_dispatch_at <= pg_catalog.now() - interval '2 minutes'
  returning true into v_claimed;

  if v_claimed is not true then
    return;
  end if;

  perform net.http_post(
    url := 'https://api.github.com/repos/BogaertN/forge-mobile/actions/workflows/supabase-backup.yml/dispatches',
    body := '{"ref":"main"}'::jsonb,
    headers := pg_catalog.jsonb_build_object(
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || v_token,
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'forge-mobile-backup-dispatch',
      'Content-Type', 'application/json'
    ),
    timeout_milliseconds := 10000
  );
exception
  when others then
    -- Never fail the knowledge write, and never raise a message that could include the token.
    return;
end;
$$;

alter function app.dispatch_github_backup() owner to postgres;
revoke all on function app.dispatch_github_backup() from public, anon, authenticated;
grant execute on function app.dispatch_github_backup() to postgres, service_role;

create or replace function app.backup_dispatch_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.dispatch_github_backup();
  return null;
end;
$$;

alter function app.backup_dispatch_trigger() owner to postgres;
revoke all on function app.backup_dispatch_trigger() from public, anon, authenticated;
grant execute on function app.backup_dispatch_trigger() to postgres, service_role;

drop trigger if exists kb_anchors_backup_dispatch on kb.anchors;
create trigger kb_anchors_backup_dispatch
  after insert or update or delete on kb.anchors
  for each statement
  execute function app.backup_dispatch_trigger();

drop trigger if exists kb_contributions_backup_dispatch on kb.contributions;
create trigger kb_contributions_backup_dispatch
  after insert or update or delete on kb.contributions
  for each statement
  execute function app.backup_dispatch_trigger();

comment on function app.dispatch_github_backup() is
  'Dispatches the supabase-backup workflow at most once per 2 minutes when Vault secret github_backup_dispatch_token is present. No-op otherwise.';

commit;
