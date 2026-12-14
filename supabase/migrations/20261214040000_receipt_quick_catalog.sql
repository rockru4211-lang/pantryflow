-- Only an explicitly requested new line can extend the reviewed list.
-- Run inside receipt completion, after resolution, so a failed receipt rolls back both.
create or replace function private.register_receipt_catalog_item(
 s uuid, master uuid, vendor text, label text, pack text, basis text, kind text
) returns void language plpgsql security invoker set search_path='' as $$
declare
 org uuid;
 assigned text;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(s,true) and private.office_data_access(s)
  and private.store_access_mode(s)='EDIT',false) then return; end if;
 select st.organization_id,private.managed_ingredient_code(m.id) into org,assigned
 from public.stores st join private.ingredient_masters m on m.store_id=st.id
 where st.id=s and st.is_active and st.name in ('BeApe','Gras') and m.id=master;
 if org is null or nullif(trim(assigned),'') is null or nullif(trim(vendor),'') is null
  or nullif(trim(label),'') is null or nullif(trim(basis),'') is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
 if exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=org and
  (b.catalog_code=assigned or (private.history_key(label) in
   (private.history_key(b.item_name),private.history_key(coalesce(b.display_name,b.item_name)))
   and private.history_key(pack)=private.history_key(coalesce(b.display_specification,b.specification))
   and (coalesce(b.display_unit,b.purchase_unit)='' or
    (private.recipe_unit(basis)=private.recipe_unit(coalesce(b.display_unit,b.purchase_unit))
     and private.recipe_factor(basis)=private.recipe_factor(coalesce(b.display_unit,b.purchase_unit)))))))
 then return; end if;
 insert into private.purchase_catalog_baseline(organization_id,source_row,supplier_name,item_name,category,specification,purchase_unit,catalog_code)
 select org,coalesce(max(b.source_row),0)+1,trim(vendor),trim(label),
  case when kind in ('耗材','酒水') then kind else '食材' end,coalesce(pack,''),basis,assigned
 from private.purchase_catalog_baseline b where b.organization_id=org;
end $$;
revoke all on function private.register_receipt_catalog_item(uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
do $patch$
declare
 body text:=pg_get_functiondef('private.sync_receipt_entry_items(uuid,jsonb)'::regprocedure);
 anchor text:='    active_keys:=array_append(active_keys,line->>''row_key'');';
begin
 if strpos(body,'private.register_receipt_catalog_item(')>0 then return; end if;
 if strpos(body,anchor)=0 then raise exception 'unexpected receipt projection'; end if;
 execute replace(body,anchor,$insert$
    if line->'create_ingredient'='true'::jsonb then
      perform private.register_receipt_catalog_item(batch.store_id,ingredient,p_account->>'supplier_name',
        item_name,product_spec,unit_name,line->>'category');
    end if;
$insert$||anchor);
end $patch$;
