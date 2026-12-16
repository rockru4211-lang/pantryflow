-- Keep the same authenticated read and valuation rules. Only the read endpoint
-- gets a longer deadline. Do not change role defaults or mutation timeouts.
create function public.inventory_month_read(p_store_id uuid,p_month date)
returns jsonb language sql security invoker set search_path='' set jit=off set statement_timeout='30s'
as $$ select public.baihuayuan_inventory_month(p_store_id,p_month,'read','{}'::jsonb) $$;
revoke all on function public.inventory_month_read(uuid,date) from public,anon;
grant execute on function public.inventory_month_read(uuid,date) to authenticated;

-- Avoid assembling receipt histories for the picker index and existing-item
-- saves. Preserve the full response for existing clients and newly created CPs.
do $patch$
declare d text:=pg_get_functiondef('public.inventory_catalog_links(uuid,jsonb)'::regprocedure);
begin
 if strpos(d,'if p_change is not null then')=0 or strpos(d,'items:=public.get_purchase_catalog_baseline(p_store_id);')=0
 then raise exception 'Unexpected inventory link reader'; end if;
 d:=replace(d,'if p_change is not null then',$q$
 if not coalesce(private.recipe_allowed(p_store_id),false) or not exists(
   select from public.stores s where s.id=p_store_id and s.name in ('BeApe','Gras'))
 then raise insufficient_privilege;end if;
 if p_change is not null and p_change <> '{"index":true}'::jsonb then$q$);
 d:=replace(d,'items:=public.get_purchase_catalog_baseline(p_store_id);',$q$
 if p_change='{"index":true}'::jsonb or (p_change->>'compact'='true' and not (p_change ? 'item')) then
  select jsonb_agg(jsonb_build_object(
   'source_row',b.source_row,'item_code',b.catalog_code,'item_name',b.item_name,
   'supplier_name',b.supplier_name,'purchase_unit',coalesce(b.display_unit,b.purchase_unit),
   'specification',coalesce(b.display_specification,b.specification),
   'store_alias',b.store_aliases->>p_store_id::text,'listed_price',null,
   'catalog_aliases',coalesce(a.aliases,'[]'::jsonb)
  ) order by b.supplier_name,b.item_name,b.source_row) into items
  from private.purchase_catalog_baseline b left join (
   select m.merged_into,jsonb_agg(jsonb_build_object('name',m.item_name)) aliases
   from private.purchase_catalog_baseline m where m.organization_id=org and m.merged_into is not null and m.removed_at is null
   group by m.merged_into
  ) a on a.merged_into=b.source_row
  where b.organization_id=org and not b.archived and b.merged_into is null and b.removed_at is null
    and b.catalog_code ~ '^CP-[0-9]+$';
 else
  items:=public.get_purchase_catalog_baseline(p_store_id);
 end if;$q$);
 execute d;
end $patch$;
alter function public.inventory_catalog_links(uuid,jsonb) set jit=off;
alter function public.inventory_catalog_links(uuid,jsonb) set statement_timeout='30s';
notify pgrst,'reload schema';
