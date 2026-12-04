alter table private.purchase_catalog_baseline
 add column display_name text,
 add column display_category text check (display_category in ('食材','耗材','酒水')),
 add column display_specification text,
 add column display_unit text,
 add column substitute_row integer,
 add column archived boolean not null default false,
 add column revision integer not null default 0,
 add foreign key (organization_id, substitute_row) references private.purchase_catalog_baseline(organization_id,source_row),
 add check (source_row is distinct from substitute_row);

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
    private.shared_ingredient_id(a.ingredient_id) identity, p.effective_date, p.created_at, p.id, p.price
   from private.live_ingredient_receipt_prices p
   join public.stores s on s.id=p.store_id and s.organization_id=org and s.name in ('BeApe','Gras')
   join private.ingredient_aliases a on a.store_id=p.store_id and a.source_key='p:'||p.product_id::text
    and a.source_unit=private.recipe_unit(p.unit) and a.specification=p.specification
   where p.unit<>'' and exists(select 1 from entries)
  ), matches as (
   select b.source_row, min(e.identity::text)::uuid identity,
    (array_agg(e.price order by e.effective_date desc,e.created_at desc nulls last,e.id desc nulls last) filter (where e.price is not null and e.effective_date is not null))[1] latest_price,
    max(e.effective_date) filter (where e.price is not null) latest_date
   from entries b join evidence e on e.supplier=private.ingredient_match_text(b.supplier_name)
    and e.item=regexp_replace(private.ingredient_match_text(b.item_name),'\s+','','g')
    and e.unit=private.recipe_unit(b.purchase_unit) and e.factor=private.recipe_factor(b.purchase_unit)
    and e.specification=private.history_key(b.specification)
   where b.purchase_unit<>''
   group by b.source_row having count(distinct e.identity)=1
  )
  select jsonb_agg(jsonb_build_object(
   'source_row',b.source_row,'supplier_name',b.supplier_name,'item_name',b.item_name,
   'category',coalesce(b.display_category,b.category),'specification',coalesce(b.display_specification,b.specification),
   'purchase_unit',coalesce(b.display_unit,b.purchase_unit),'display_name',b.display_name,
   'substitute_row',b.substitute_row,'archived',b.archived,'revision',b.revision,
   'can_manage',private.recipe_allowed(p_store_id,true) and private.store_access_mode(p_store_id)='EDIT',
   'listed_price',case when coalesce(b.display_unit,b.purchase_unit)<>b.purchase_unit or coalesce(b.display_specification,b.specification)<>b.specification then null
     when m.latest_date>=coalesce(b.listed_purchase_date,'-infinity'::date)
     then m.latest_price else b.listed_price end,
   'listed_purchase_date',case when coalesce(b.display_unit,b.purchase_unit)<>b.purchase_unit or coalesce(b.display_specification,b.specification)<>b.specification then null
     when m.latest_date>=coalesce(b.listed_purchase_date,'-infinity'::date)
     then m.latest_date else b.listed_purchase_date end,
   'item_code',case when m.identity is not null then private.managed_ingredient_code(m.identity) end
  ) order by b.supplier_name,b.item_name,b.source_row)
  from entries b left join matches m using(source_row)
 );
end $$;

create function public.manage_purchase_catalog_item(p_store_id uuid,p_row integer,p_revision integer,p_action text,p_values jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; target integer; new_name text; new_category text; new_spec text; new_unit text;
begin
 if auth.uid() is null or not private.recipe_allowed(p_store_id,true) or not private.office_data_access(p_store_id)
  or private.store_access_mode(p_store_id) is distinct from 'EDIT'
 then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 select organization_id into org from public.stores where id=p_store_id and is_active and name in ('BeApe','Gras');
 if org is null then raise exception 'APP_FORBIDDEN' using errcode='42501'; end if;

 if p_action='edit' then
  new_name:=btrim(p_values->>'display_name'); new_category:=p_values->>'category';
  new_spec:=btrim(p_values->>'specification'); new_unit:=btrim(p_values->>'purchase_unit');
  if coalesce(length(new_name),0) not between 1 and 300 or new_category is null or new_category not in ('食材','耗材','酒水')
   or coalesce(length(new_spec),501)>500 or coalesce(length(new_unit),81)>80
  then raise exception 'INVALID_CATALOG_ITEM' using errcode='22023';end if;
  update private.purchase_catalog_baseline set display_name=new_name,display_category=new_category,
   display_specification=new_spec,display_unit=new_unit,revision=revision+1
  where organization_id=org and source_row=p_row and revision=p_revision and not archived;
 elsif p_action='substitute' then
  target:=(p_values->>'substitute_row')::integer;
  if target is not null and (target=p_row or not exists(
   select 1 from private.purchase_catalog_baseline where organization_id=org and source_row=target and not archived
  )) then raise exception 'INVALID_CATALOG_SUBSTITUTE' using errcode='22023';end if;
  update private.purchase_catalog_baseline set substitute_row=target,revision=revision+1
  where organization_id=org and source_row=p_row and revision=p_revision and not archived;
 elsif p_action in ('archive','restore') then
  update private.purchase_catalog_baseline set archived=(p_action='archive'),revision=revision+1
  where organization_id=org and source_row=p_row and revision=p_revision and archived=(p_action='restore');
 else raise exception 'INVALID_CATALOG_ACTION' using errcode='22023';
 end if;
 if not found then raise exception 'REVISION_CONFLICT' using errcode='40001';end if;
 return public.get_purchase_catalog_baseline(p_store_id);
end $$;
revoke all on function public.manage_purchase_catalog_item(uuid,integer,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.manage_purchase_catalog_item(uuid,integer,integer,text,jsonb) to authenticated;
