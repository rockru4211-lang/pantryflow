-- Opening the standard mobile count follows the existing editable store membership.
-- Custom count scopes continue through the existing role checks.
do $migration$
declare
  source text := pg_get_functiondef('public.start_pilot_count(uuid,jsonb)'::regprocedure);
  old_rule text := 'if not private.has_active_store_role(p_store_id,array[''ADMIN'',''SUPERVISOR'']';
  new_rule text := 'if not (v_type=''SINGLE_RESTAURANT'' and p_selection is null) and not private.has_active_store_role(p_store_id,array[''ADMIN'',''SUPERVISOR'']';
begin
  if strpos(source,new_rule)>0 then return; end if;
  if strpos(source,old_rule)=0 or strpos(source,'assert_store_editable')=0
     or strpos(source,'STORE_MEMBERSHIP_REQUIRED')=0 then
    raise exception 'Unexpected count start contract';
  end if;
  execute replace(source,old_rule,new_rule);
end
$migration$;
