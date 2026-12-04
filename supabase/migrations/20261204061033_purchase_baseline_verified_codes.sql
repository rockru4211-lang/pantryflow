create or replace function public.get_purchase_catalog_baseline(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare org uuid;
begin
 if auth.uid() is null or not private.recipe_allowed(p_store_id) or not private.office_data_access(p_store_id) then
  raise exception 'APP_FORBIDDEN' using errcode='42501';
 end if;
 select organization_id into org from public.stores
 where id=p_store_id and is_active and name in ('BeApe','Gras');

 return (
  with entries as materialized (
   select * from private.purchase_catalog_baseline where organization_id=org
  ), evidence as materialized (
   select distinct private.ingredient_match_text(p.supplier) supplier,
    regexp_replace(private.ingredient_match_text(a.name),'\s+','','g') item,
    private.recipe_unit(p.unit) unit, private.recipe_factor(p.unit) factor,
    private.history_key(p.specification) specification,
    private.shared_ingredient_id(a.ingredient_id) identity
   from private.live_ingredient_receipt_prices p
   join public.stores s on s.id=p.store_id and s.organization_id=org and s.name in ('BeApe','Gras')
   join private.ingredient_aliases a on a.store_id=p.store_id and a.source_key='p:'||p.product_id::text
    and a.source_unit=private.recipe_unit(p.unit) and a.specification=p.specification
   where p.unit<>'' and exists(select 1 from entries)
  ), matches as (
   select b.source_row, min(e.identity::text)::uuid identity
   from entries b join evidence e on e.supplier=private.ingredient_match_text(b.supplier_name)
    and e.item=regexp_replace(private.ingredient_match_text(b.item_name),'\s+','','g')
    and e.unit=private.recipe_unit(b.purchase_unit) and e.factor=private.recipe_factor(b.purchase_unit)
    and e.specification=private.history_key(b.specification)
   where b.purchase_unit<>''
   group by b.source_row having count(distinct e.identity)=1
  )
  select jsonb_agg(jsonb_build_object(
   'source_row',b.source_row,'supplier_name',b.supplier_name,'item_name',b.item_name,
   'category',b.category,'specification',b.specification,'purchase_unit',b.purchase_unit,
   'listed_price',b.listed_price,'listed_purchase_date',b.listed_purchase_date,
   'item_code',case when m.identity is not null then private.managed_ingredient_code(m.identity) end
  ) order by b.supplier_name,b.item_name,b.source_row)
  from entries b left join matches m using(source_row)
 );
end $$;
