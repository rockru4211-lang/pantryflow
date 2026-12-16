create or replace function public.select_recipe_catalog_item(p_store_id uuid,p_source_row integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 org uuid;
 item private.purchase_catalog_baseline;
 root_id uuid;
 local_id uuid;
 local_ids uuid[];
 existing_code text;
 unit_name text;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id,true)
   and private.office_data_access(p_store_id) and private.store_access_mode(p_store_id)='EDIT',false)
 then raise insufficient_privilege; end if;
 select s.organization_id into org from public.stores s where s.id=p_store_id and s.is_active and s.name in ('BeApe','Gras');
 if org is null then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
 select b.* into item from private.purchase_catalog_baseline b
  where b.organization_id=org and b.source_row=p_source_row and not b.archived and b.catalog_code ~ '^CP-[0-9]+$'
  for update;
 if not found then raise exception 'CATALOG_ITEM_UNAVAILABLE'; end if;

 root_id:=private.shared_ingredient_id(item.catalog_ingredient_id);
 if root_id is null then
  select entry->>'legacy_item_code' into existing_code
   from jsonb_array_elements(public.get_purchase_catalog_baseline(p_store_id)) entry
   where (entry->>'source_row')::integer=p_source_row;
  if existing_code is not null then
   select array_agg(distinct private.shared_ingredient_id(m.id)) into local_ids
    from private.ingredient_masters m join public.stores s on s.id=m.store_id
    where s.organization_id=org and s.name in ('BeApe','Gras')
      and private.managed_ingredient_code(m.id)=existing_code;
   if cardinality(local_ids)>1 then raise exception 'CATALOG_INGREDIENT_AMBIGUOUS'; end if;
   root_id:=local_ids[1];
  end if;
 end if;

 if root_id is not null then
  select array_agg(m.id) into local_ids from private.ingredient_masters m
   where m.store_id=p_store_id and m.canonical_ingredient_id is null and private.shared_ingredient_id(m.id)=root_id;
  if cardinality(local_ids)>1 then raise exception 'CATALOG_INGREDIENT_AMBIGUOUS'; end if;
  local_id:=local_ids[1];
 end if;
 if local_id is null then
  unit_name:=coalesce(nullif(item.display_unit,''),nullif(item.purchase_unit,''),'待補單位');
  local_id:=(private.ingredient_operation(p_store_id,'ingredient.save',jsonb_build_object(
   'name',left(item.item_name,180)||' · '||item.catalog_code,'category',coalesce(item.display_category,item.category),'unit',unit_name),
   gen_random_uuid())->>'id')::uuid;
  if root_id is not null then
   insert into private.ingredient_code_links(ingredient_id,target_id,actor_id)
    values(local_id,root_id,auth.uid());
  else
   root_id:=local_id;
  end if;
 end if;
 if item.catalog_ingredient_id is null then
  update private.purchase_catalog_baseline set catalog_ingredient_id=root_id,revision=revision+1
   where organization_id=org and source_row=p_source_row;
 end if;
 return local_id;
end $$;
revoke all on function public.select_recipe_catalog_item(uuid,integer) from public,anon;
grant execute on function public.select_recipe_catalog_item(uuid,integer) to authenticated;
notify pgrst,'reload schema';
