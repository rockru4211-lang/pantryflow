create function public.get_purchase_catalog_baseline(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare org uuid;
begin
 if auth.uid() is null or not private.recipe_allowed(p_store_id) or not private.office_data_access(p_store_id) then
  raise exception 'APP_FORBIDDEN' using errcode='42501';
 end if;
 select organization_id into org from public.stores
 where id=p_store_id and is_active and name in ('BeApe','Gras');
 return (select jsonb_agg(jsonb_build_object(
  'source_row',b.source_row,'supplier_name',b.supplier_name,'item_name',b.item_name,
  'category',b.category,'specification',b.specification,'purchase_unit',b.purchase_unit,
  'listed_price',b.listed_price,'listed_purchase_date',b.listed_purchase_date
 ) order by b.supplier_name,b.item_name,b.source_row)
 from private.purchase_catalog_baseline b where b.organization_id=org);
end $$;
revoke all on function public.get_purchase_catalog_baseline(uuid) from public,anon,authenticated;
grant execute on function public.get_purchase_catalog_baseline(uuid) to authenticated;
