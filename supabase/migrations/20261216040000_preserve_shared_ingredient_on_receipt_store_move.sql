-- Translate an explicit receipt selection to the same shared ingredient in the destination.
create or replace function private.receipt_move_ingredient_selections(
 p_source uuid,p_target uuid,p_lines jsonb
) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(entry.key,
  case when destination.id is not null then
    (entry.value-'ingredient_match_revision'-'create_ingredient'-'ingredient_match_pending')
      ||jsonb_build_object('ingredient_id',destination.id)
   when source.id is not null then
    (entry.value-'ingredient_id'-'ingredient_match_revision'-'create_ingredient')
      ||jsonb_build_object('ingredient_match_pending',true)
   else entry.value-'ingredient_id'-'ingredient_match_revision'
  end),'{}'::jsonb)
 from jsonb_each(p_lines) entry
 left join private.ingredient_masters source
   on source.store_id=p_source and source.id::text=entry.value->>'ingredient_id'
 left join lateral (
  select min(target.id::text)::uuid id
  from private.ingredient_masters target
  join public.stores destination_store on destination_store.id=target.store_id
  join public.stores source_store on source_store.id=p_source
  where target.store_id=p_target and destination_store.organization_id=source_store.organization_id
    and target.canonical_ingredient_id is null
    and private.shared_ingredient_id(target.id)=private.shared_ingredient_id(source.id)
  having count(*)=1
 ) destination on entry.value->'ingredient_match_pending' is distinct from 'true'::jsonb;
$$;
revoke all on function private.receipt_move_ingredient_selections(uuid,uuid,jsonb) from public,anon,authenticated;

do $migration$
declare
 definition text:=pg_get_functiondef('private.correct_receipt_store(uuid,uuid,uuid,jsonb,uuid)'::regprocedure);
 anchor text:=$anchor$line_values=coalesce((select jsonb_object_agg(key,value-'ingredient_id'-'ingredient_match_revision') from jsonb_each(line_values)),'{}')$anchor$;
begin
 if strpos(definition,anchor)=0 then raise exception 'UNEXPECTED_RECEIPT_STORE_SELECTION'; end if;
 execute replace(definition,anchor,'line_values=private.receipt_move_ingredient_selections(p_store,p_target,line_values)');
end
$migration$;
