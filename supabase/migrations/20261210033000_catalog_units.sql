begin;
alter table private.purchase_catalog_baseline add column if not exists cost_conversion jsonb;
create or replace function private.catalog_units(r jsonb,manual jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare u text:=lower(trim(r->>'purchase_unit')); s text:=lower(regexp_replace(r->>'specification','[[:space:]]','','g')); n numeric; t text; a text[];
begin
 if manual->>'from'=r->>'purchase_unit' and manual->>'spec'=r->>'specification' then n:=(manual->>'amount')::numeric;t:=manual->>'unit';
 elsif u in ('公斤','kg','斤','g','克') then t:='g';n:=case when u='斤' then 600 when u in ('g','克') then 1 else 1000 end;
 elsif u in ('l','公升','ml','毫升') then t:='ml';n:=case when u in ('l','公升') then 1000 else 1 end;
 elsif u in ('包','瓶','罐','盒','桶','塊','個','條','盤','can','箱(12)','組(6)') then
 a:=regexp_match(s,'^([0-9]+[.]?[0-9]*)(kg|公斤|g|克|ml|毫升|l|公升)(/([^/]+)|[*×]([0-9]+)(包|瓶|罐))?$');
 if a is not null and (a[3] is null or coalesce(a[4],a[6])=u) then
 t:=case when a[2] in ('ml','毫升','l','公升') then 'ml' else 'g' end;
 n:=a[1]::numeric*case when a[2] in ('kg','公斤','l','公升') then 1000 else 1 end*case u when '箱(12)' then 12 when '組(6)' then 6 else 1 end;
 end if;
 end if;
 if n is null and u in ('個','顆','粒','隻','支','捲','雙','件','條','塊') then n:=1;t:=u;end if;
 if n<=0 then n:=null;t:=null;end if;
 return r||jsonb_build_object('cost_amount',n,'cost_unit',t,'unit_cost',(r->>'listed_price')::numeric/nullif(n,0));
end $$;
do $$declare d text:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);begin
 if position('private.catalog_units(' in d)=0 then
 d:=replace(replace(d,'jsonb_agg(jsonb_build_object(', 'jsonb_agg(private.catalog_units(jsonb_build_object('),') order by b.supplier_name', '),b.cost_conversion) order by b.supplier_name');
 if position('b.cost_conversion' in d)=0 then raise exception 'unexpected catalog definition';end if;execute d;
 end if;
end $$;
create or replace function public.save_catalog_units(p_store_id uuid,p_changes jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; x jsonb; n numeric; t text;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id,true) and private.office_data_access(p_store_id) and private.store_access_mode(p_store_id)='EDIT',false) then raise insufficient_privilege;end if;
 select organization_id into strict org from public.stores where id=p_store_id and is_active and name in ('BeApe','Gras');
 for x in select value from jsonb_array_elements(p_changes) order by (value->>'id')::int loop
 n:=(x->>'amount')::numeric;t:=trim(x->>'unit');
 if n is null or n<=0 or n>100000000 or coalesce(length(t),0) not between 1 and 12 then raise exception 'invalid conversion';end if;
 update private.purchase_catalog_baseline set cost_conversion=jsonb_build_object('from',coalesce(display_unit,purchase_unit),'spec',coalesce(display_specification,specification),'amount',n,'unit',t),revision=revision+1
 where organization_id=org and source_row=(x->>'id')::int and revision=(x->>'revision')::int and not archived and coalesce(display_unit,purchase_unit,'')<>'';
 if not found then raise serialization_failure;end if;
 end loop;
 return public.get_purchase_catalog_baseline(p_store_id);
end $$;
revoke all on function public.save_catalog_units(uuid,jsonb) from public,anon;
grant execute on function public.save_catalog_units(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
