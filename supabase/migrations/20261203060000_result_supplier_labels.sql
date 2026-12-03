create function private.count_result_suppliers(items jsonb, zones jsonb)
returns jsonb language sql stable set search_path='' as $$
 with exact_zone as (
  select distinct on (z->>'product_id',z->>'zone_id') z->>'product_id' as product,z->>'zone_id' as zone,trim(z->>'supplier') as supplier
  from jsonb_array_elements(zones) as z
 )
 select coalesce(jsonb_agg(i.item || jsonb_build_object('supplier',
   coalesce(nullif(trim(i.item->>'supplier'),''),nullif(e.supplier,''),nullif(trim(v.name),''))) order by i.pos),'[]'::jsonb)
 from jsonb_array_elements(items) with ordinality i(item,pos)
 left join exact_zone e on e.product=i.item->>'product_id' and e.zone=i.item->>'zone_id'
 left join public.products p on p.id=(i.item->>'product_id')::uuid
 left join public.suppliers v on v.id=p.current_supplier_id and v.organization_id=p.organization_id
$$;
revoke all on function private.count_result_suppliers(jsonb,jsonb) from public,anon,authenticated;
do $$
declare src text:=pg_get_functiondef('public.beape_count_result(uuid,text,uuid,uuid)'::regprocedure);
begin
 if strpos(src,'''rows'',raw,''missing'',missing')=0 then raise exception 'Unexpected result shape';end if;
 execute replace(src,'''rows'',raw,''missing'',missing',
  '''rows'',private.count_result_suppliers(raw,s.snapshot->''zones''),''missing'',private.count_result_suppliers(missing,s.snapshot->''zones'')');
end $$;
