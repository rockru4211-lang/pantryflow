create function public.remove_purchase_history_items(p_store_id uuid,p_ingredient_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if coalesce(cardinality(p_ingredient_ids),0) not between 1 and 5000 then
  raise exception 'INVALID_HISTORY_SELECTION' using errcode='22023';
 end if;
 if auth.uid() is null or not private.recipe_allowed(p_store_id,true) or not private.office_data_access(p_store_id)
  or private.store_access_mode(p_store_id) is distinct from 'EDIT'
  or not exists(select 1 from public.stores s where s.id=p_store_id and s.is_active and s.name in ('BeApe','Gras')
     and exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=s.organization_id))
  or exists(select 1 from unnest(p_ingredient_ids) as selected(id) where not exists(
     select 1 from private.ingredient_masters m where m.id=selected.id and m.store_id=p_store_id))
 then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 insert into private.purchase_history_hidden(store_id,ingredient_id)
 select p_store_id,selected.id from unnest(p_ingredient_ids) as selected(id)
 on conflict do nothing;
 return public.purchase_history_visibility(p_store_id);
end $$;
revoke all on function public.remove_purchase_history_items(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.remove_purchase_history_items(uuid,uuid[]) to authenticated;
