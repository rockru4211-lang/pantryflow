do $migration$
declare
  src text := pg_get_functiondef('public.save_pilot_count_drafts_v2(uuid,uuid,jsonb)'::regprocedure);
  old_lock text := E'  where s.id=p_session_id\n  for update;';
  role_anchor text := E'    raise exception ''STORE_COUNTER_REQUIRED'' using errcode=''42501'';\n  end if;';
  new_lock text := $lock$
  -- Never queue the entire Data API behind one busy BeApe count.
  if private.feature_scope(v_store) then
    perform 1 from public.inventory_count_sessions where id=p_session_id for update nowait;
  else
    perform 1 from public.inventory_count_sessions where id=p_session_id for update;
  end if;
$lock$;
begin
  if strpos(src, old_lock) = 0 or strpos(src, role_anchor) = 0 then
    raise exception 'COUNT_DRAFT_LOCK_MIGRATION_ANCHOR_MISSING';
  end if;
  execute replace(replace(src, old_lock, '  where s.id=p_session_id;'), role_anchor, role_anchor||new_lock);
end
$migration$;
