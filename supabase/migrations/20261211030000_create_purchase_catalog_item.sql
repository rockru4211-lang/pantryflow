create or replace function public.create_purchase_catalog_item(p_store_id uuid,p_item jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 org uuid;
 actor uuid:=auth.uid();
 prior private.app_requests;
 item_name text:=trim(coalesce(p_item->>'item_name',''));
 category text:=p_item->>'category';
 supplier text:=trim(coalesce(p_item->>'supplier_name',''));
 spec text:=trim(coalesce(p_item->>'specification',''));
 unit text:=trim(coalesce(p_item->>'purchase_unit',''));
 item_key text:=private.history_key(item_name);
 create_data jsonb;
 master_id uuid;
 root_id uuid;
 peer_id uuid;
 peer_master uuid;
 new_row integer;
 code text;
begin
 if actor is null or not coalesce(private.recipe_allowed(p_store_id,true)
   and private.office_data_access(p_store_id) and private.store_access_mode(p_store_id)='EDIT',false)
 then raise insufficient_privilege; end if;
 select organization_id into org from public.stores where id=p_store_id and is_active and name in ('BeApe','Gras');
 if org is null then raise insufficient_privilege; end if;
 if p_request_id is null or jsonb_typeof(p_item) is distinct from 'object'
   or item_key='' or length(item_name)>200
   or category is null or category not in ('食材','耗材','酒水')
   or length(supplier)>200 or length(spec)>500 or length(unit)>80
 then raise exception 'INVALID_CATALOG_ITEM' using errcode='22023'; end if;

 perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
 select * into prior from private.app_requests where store_id=p_store_id and request_id=p_request_id;
 if found then
  if prior.actor_id<>actor or prior.action<>'purchase_catalog.create' or prior.payload<>p_item
  then raise exception 'REQUEST_CONFLICT' using errcode='23505'; end if;
  return public.get_purchase_catalog_baseline(p_store_id);
 end if;
 if exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=org
   and item_key in (private.history_key(b.item_name),private.history_key(coalesce(b.display_name,b.item_name)))
   and private.history_key(spec)=private.history_key(coalesce(b.display_specification,b.specification))
   and (unit='' or coalesce(b.display_unit,b.purchase_unit)=''
     or (private.recipe_unit(unit)=private.recipe_unit(coalesce(b.display_unit,b.purchase_unit))
         and private.recipe_factor(unit)=private.recipe_factor(coalesce(b.display_unit,b.purchase_unit)))))
 then raise exception 'DUPLICATE_CATALOG_ITEM' using errcode='23505'; end if;

 create_data:=jsonb_build_object('name',item_name,'category',category,'unit',coalesce(nullif(unit,''),'待補單位'));
 master_id:=(private.ingredient_operation(p_store_id,'ingredient.save',create_data,gen_random_uuid())->>'id')::uuid;
 root_id:=private.shared_ingredient_id(master_id);
 code:=private.managed_ingredient_code(master_id);
 for peer_id in select s.id from public.stores s
  where s.organization_id=org and s.id<>p_store_id and s.is_active and s.name in ('BeApe','Gras')
   and private.recipe_allowed(s.id,true) and private.office_data_access(s.id) and private.store_access_mode(s.id)='EDIT'
  order by s.id
 loop
  peer_master:=(private.ingredient_operation(peer_id,'ingredient.save',create_data,gen_random_uuid())->>'id')::uuid;
  peer_master:=private.shared_ingredient_id(peer_master);
  if peer_master<>root_id then
   insert into private.ingredient_code_links(ingredient_id,target_id,actor_id) values(peer_master,root_id,actor);
  end if;
 end loop;

 select coalesce(max(b.source_row),0)+1 into new_row from private.purchase_catalog_baseline b where b.organization_id=org;
 insert into private.purchase_catalog_baseline(organization_id,source_row,supplier_name,item_name,category,specification,purchase_unit,catalog_code)
 values(org,new_row,coalesce(nullif(supplier,''),'未指定供應商'),item_name,category,spec,unit,code);
 insert into private.app_requests(store_id,request_id,actor_id,action,payload,result)
 values(p_store_id,p_request_id,actor,'purchase_catalog.create',p_item,jsonb_build_object('source_row',new_row,'item_code',code));
 return public.get_purchase_catalog_baseline(p_store_id);
end $$;

revoke all on function public.create_purchase_catalog_item(uuid,jsonb,uuid) from public,anon;
grant execute on function public.create_purchase_catalog_item(uuid,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
