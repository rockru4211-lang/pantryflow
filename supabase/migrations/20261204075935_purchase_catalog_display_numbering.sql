alter table private.purchase_catalog_baseline add column catalog_code text;
create unique index purchase_catalog_baseline_catalog_code on private.purchase_catalog_baseline(organization_id,catalog_code) where catalog_code is not null;
create or replace function public.get_purchase_catalog_baseline(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare org uuid; can_manage boolean;
begin
 if auth.uid() is null or not private.recipe_allowed(p_store_id) or not private.office_data_access(p_store_id) then
  raise exception 'APP_FORBIDDEN' using errcode='42501';
 end if;
 select organization_id into org from public.stores
 where id=p_store_id and is_active and name in ('BeApe','Gras');

 can_manage:=private.recipe_allowed(p_store_id,true) and private.store_access_mode(p_store_id)='EDIT';

 return (
  with entries as materialized (
   select * from private.purchase_catalog_baseline where organization_id=org
  ), evidence as materialized (
   select distinct private.ingredient_match_text(p.supplier) supplier,
    regexp_replace(private.ingredient_match_text(a.name),'\s+','','g') item,
    private.recipe_unit(p.unit) unit, private.recipe_factor(p.unit) factor,
    private.history_key(p.specification) specification,
    a.ingredient_id, p.effective_date, p.created_at, p.id, p.price
   from private.live_ingredient_receipt_prices p
   join public.stores s on s.id=p.store_id and s.organization_id=org and s.name in ('BeApe','Gras')
   join private.ingredient_aliases a on a.store_id=p.store_id and a.source_key='p:'||p.product_id::text
    and a.source_unit=private.recipe_unit(p.unit) and a.specification=p.specification
   where p.unit<>'' and exists(select 1 from entries)
  ), matched_evidence as materialized (
   select b.source_row,e.*,private.shared_ingredient_id(e.ingredient_id) identity
   from entries b join evidence e on e.supplier=private.ingredient_match_text(b.supplier_name)
    and e.item=regexp_replace(private.ingredient_match_text(b.item_name),'\s+','','g')
    and e.unit=private.recipe_unit(b.purchase_unit) and e.factor=private.recipe_factor(b.purchase_unit)
    and e.specification=private.history_key(b.specification)
   where b.purchase_unit<>''
  ), matches as (
   select e.source_row, min(e.identity::text)::uuid identity,
    (array_agg(e.price order by e.effective_date desc,e.created_at desc nulls last,e.id desc nulls last) filter (where e.price is not null and e.effective_date is not null))[1] latest_price,
    max(e.effective_date) filter (where e.price is not null) latest_date
   from matched_evidence e group by e.source_row having count(distinct e.identity)=1
  )
  select jsonb_agg(jsonb_build_object(
   'source_row',b.source_row,'supplier_name',b.supplier_name,'item_name',b.item_name,
   'category',coalesce(b.display_category,b.category),'specification',coalesce(b.display_specification,b.specification),
   'purchase_unit',coalesce(b.display_unit,b.purchase_unit),'display_name',b.display_name,
   'substitute_row',b.substitute_row,'archived',b.archived,'revision',b.revision,
   'can_manage',can_manage,
   'listed_price',case when coalesce(b.display_unit,b.purchase_unit)<>b.purchase_unit or coalesce(b.display_specification,b.specification)<>b.specification then null
     when m.latest_date>=coalesce(b.listed_purchase_date,'-infinity'::date)
     then m.latest_price else b.listed_price end,
   'listed_purchase_date',case when coalesce(b.display_unit,b.purchase_unit)<>b.purchase_unit or coalesce(b.display_specification,b.specification)<>b.specification then null
     when m.latest_date>=coalesce(b.listed_purchase_date,'-infinity'::date)
     then m.latest_date else b.listed_purchase_date end,
   'item_code',coalesce(b.catalog_code,private.managed_ingredient_code(m.identity)),
   'legacy_item_code',private.managed_ingredient_code(m.identity)
  ) order by b.supplier_name,b.item_name,b.source_row)
  from entries b left join matches m using(source_row)
 );
end $$;

