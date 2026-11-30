-- Match publishing is an owner/manager operation. Keep is_kombat_staff()
-- unchanged for attendant access to other staff-only Kombat operations.
create or replace function private.is_kombat_match_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null
     and exists (
       select 1
       from private.staff_accounts sa
       where sa.user_id = (select auth.uid())
         and sa.is_active = true
         and sa.role in ('owner','manager')
     );
$function$;

revoke all on function private.is_kombat_match_manager() from public;
grant execute on function private.is_kombat_match_manager() to authenticated;

-- Change only the authorization predicate in the audited atomic publishing
-- RPC. Its validation, idempotency and K=32 Elo calculations remain untouched.
do $migration$
declare
  v_definition text;
  v_old text := 'private.is_kombat_staff()';
  v_new text := 'private.is_kombat_match_manager()';
begin
  v_definition := pg_get_functiondef('public.publish_kombat_match(jsonb)'::regprocedure);
  if position(v_old in v_definition) = 0 then
    raise exception 'Expected Kombat publishing authorization predicate was not found; aborting.';
  end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end;
$migration$;
