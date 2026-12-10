begin;
alter table private.purchase_catalog_baseline add column if not exists store_aliases jsonb not null default '{}';
create or replace function private.wine_portions(spec text) returns jsonb language sql immutable set search_path='' as $$
select jsonb_build_object('from','瓶','spec',spec,'amount',720,'unit','ml','glass_ml',120,'gift_ml',100)
$$;
update private.purchase_catalog_baseline set cost_conversion=private.wine_portions(coalesce(display_specification,specification,'')),revision=revision+1
where organization_id='7e6693e0-8530-4903-9b3d-0c1c47730d9f' and not archived and coalesce(display_category,category)='酒水' and coalesce(display_unit,purchase_unit)='瓶' and cost_conversion is null and catalog_code in ('CP-0238','CP-0239','CP-0240','CP-0241','CP-0242','CP-0243','CP-0244','CP-0250','CP-0254','CP-0259','CP-0260','CP-0261','CP-0262','CP-0263','CP-0265','CP-0266','CP-0294','CP-0297','CP-0298','CP-0299','CP-0300','CP-0303','CP-0306','CP-0311','CP-0312','CP-0313','CP-0314','CP-0315','CP-0316','CP-0317','CP-0319','CP-0320');
do $patch$
declare d text;
begin
d:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
if position('store_aliases' in d)=0 then
 d:=replace(d,'''source_row'',b.source_row,',$new$
 'store_alias',coalesce(b.store_aliases->>p_store_id::text,(select nullif(trim(u.count_name),'') from private.ingredient_usage_names u where u.store_id=p_store_id and u.ingredient_id=m.identity limit 1),''),
 'glass_ml',b.cost_conversion->'glass_ml','gift_ml',b.cost_conversion->'gift_ml',
 'source_row',b.source_row,$new$);
 if position('store_aliases' in d)=0 then raise exception 'unexpected read';end if;execute d;
end if;
d:=pg_get_functiondef('public.manage_purchase_catalog_item(uuid,integer,integer,text,jsonb)'::regprocedure);
if position('store_aliases' in d)=0 then
 d:=replace(d,'set display_name=new_name,display_category=new_category,',$new$
 set display_name=case when new_category='酒水' then null else new_name end,display_category=new_category,
 store_aliases=case when new_category='酒水' and p_values?'store_alias' then store_aliases||jsonb_build_object(p_store_id::text,left(trim(p_values->>'store_alias'),120)) else store_aliases end,
 cost_conversion=case when new_category='酒水' and new_unit='瓶' and coalesce(p_values->>'wine',case when cost_conversion?'glass_ml' then 'yes' end)='yes' then private.wine_portions(new_spec)
 when cost_conversion?'glass_ml' then null else cost_conversion end,
 $new$);
 if position('store_aliases' in d)=0 then raise exception 'unexpected edit';end if;execute d;
end if;
end $patch$;
notify pgrst,'reload schema';
commit;
