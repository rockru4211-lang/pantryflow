-- Private photo access policies match the object by its full path.
create index if not exists receipt_documents_storage_path_idx on public.receipt_documents(storage_path);

alter table private.purchase_catalog_baseline
 add column if not exists merged_into integer,
 add column if not exists removed_at timestamptz;
create index if not exists catalog_merged_into_idx on private.purchase_catalog_baseline(organization_id,merged_into);

-- Keep source identifiers and raw prices intact. Use a single hop to the current keeper.
do $migration$
declare
 reader text:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
 writer text:=pg_get_functiondef('public.manage_purchase_catalog_item(uuid,integer,integer,text,jsonb)'::regprocedure);
 anchor text:='  select jsonb_agg(private.catalog_units(jsonb_build_object(';
begin
 if strpos(reader,'catalog_aliases')=0 then
  if strpos(reader,anchor)=0 or strpos(reader,'from entries b left join matches m using(source_row)')=0 then raise exception 'reader changed';end if;
  reader:=replace(reader,anchor,$part$
 , priced as materialized (
  select b.source_row as rid,coalesce(b.merged_into,b.source_row) as keeper,b.cost_conversion as conversion,
   b.merged_into,b.removed_at, jsonb_build_object($part$);
  reader:=replace(reader,'),b.cost_conversion) order by b.supplier_name,b.item_name,b.source_row)
  from entries b left join matches m using(source_row)',$part$
   ) as data from entries b left join matches m using(source_row)
 ), families as (
  select keeper,
   jsonb_agg(data order by (data->>'listed_purchase_date')::date desc nulls last,rid=keeper desc)
    filter(where data->>'listed_price' is not null) as prices,
   jsonb_agg(jsonb_build_object('name',data->>'item_name','display',data->>'display_name','code',data->>'item_code',
    'legacy',data->>'legacy_item_code','supplier',data->>'supplier_name')) filter(where merged_into is not null) as aliases
  from priced where removed_at is null group by keeper
 )
 select coalesce(jsonb_agg(private.catalog_units(p.data||
   jsonb_build_object('catalog_aliases',coalesce(f.aliases,'[]'::jsonb),
    'listed_price',coalesce(f.prices->0->'listed_price',p.data->'listed_price'),
    'listed_purchase_date',coalesce(f.prices->0->'listed_purchase_date',p.data->'listed_purchase_date')),p.conversion)
    order by p.data->>'supplier_name',p.data->>'item_name',p.rid),'[]'::jsonb)
 from priced p join families f on f.keeper=p.rid where p.merged_into is null and p.removed_at is null$part$);
  if strpos(reader,'catalog_aliases')=0 then raise exception 'reader projection changed';end if;
  execute reader;
 end if;
 if strpos(writer,'CATALOG_IN_USE')=0 then
  if strpos(writer,'if p_action=''edit'' then')=0 then raise exception 'writer changed'; end if;
  writer:=replace(writer,'if p_action=''edit'' then',$part$
 perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
 perform 1 from private.purchase_catalog_baseline where organization_id=org and source_row=p_row
  and revision=p_revision and merged_into is null and removed_at is null for update;
 if not found then raise exception 'REVISION_CONFLICT' using errcode='40001';end if;
 if p_action='merge' then
  target:=(p_values->>'target_row')::integer;
  perform 1 from private.purchase_catalog_baseline a join private.purchase_catalog_baseline b on b.organization_id=a.organization_id
   where a.organization_id=org and a.source_row=p_row and b.source_row=target and a.source_row<>target
   and b.revision=(p_values->>'target_revision')::integer and b.removed_at is null and b.merged_into is null
   and not a.archived and not b.archived and b.catalog_code is not null
   and coalesce(a.display_category,a.category)=coalesce(b.display_category,b.category)
   and coalesce(a.display_unit,a.purchase_unit)<>'' and coalesce(a.display_unit,a.purchase_unit)=coalesce(b.display_unit,b.purchase_unit)
   and private.history_key(coalesce(a.display_specification,a.specification))=private.history_key(coalesce(b.display_specification,b.specification))
   and a.cost_conversion is not distinct from b.cost_conversion for update of b;
  if not found then raise exception 'CATALOG_INCOMPATIBLE' using errcode='22023';end if;
  update private.purchase_catalog_baseline set merged_into=target,archived=true,revision=revision+1
   where organization_id=org and (source_row=p_row or merged_into=p_row);
  update private.purchase_catalog_baseline set substitute_row=case when source_row=target then null else target end,revision=revision+1
   where organization_id=org and substitute_row=p_row;
  update private.purchase_catalog_baseline set revision=revision+1 where organization_id=org and source_row=target;
 elsif p_action='delete' then
  -- Tombstone only unused entries. Never free a number or cascade to business records.
  if exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=org and b.source_row=p_row and
    (b.archived or b.listed_price is not null or b.listed_purchase_date is not null
     or exists(select 1 from private.purchase_catalog_baseline x where x.organization_id=org and (x.merged_into=p_row or x.substitute_row=p_row))
     or exists(select 1 from public.products p where p.organization_id=org and private.history_key(p.name) in (private.history_key(b.item_name),private.history_key(b.display_name)))
     or exists(select 1 from private.ingredient_masters m join public.stores st on st.id=m.store_id where st.organization_id=org
       and (private.history_key(m.name)=private.history_key(b.item_name) or private.managed_ingredient_code(m.id)=b.catalog_code)
       and (exists(select 1 from private.ingredient_aliases ia where ia.ingredient_id=m.id)
         or exists(select 1 from private.receipt_ingredient_bindings rb where rb.ingredient_id=m.id)
         or exists(select 1 from private.recipe_cards rc where position(m.id::text in rc.document::text)>0)
         or exists(select 1 from private.recipe_versions rv where position(m.id::text in rv.document::text)>0)
         or exists(select 1 from private.field_product_entries fp where fp.ingredient_id=m.id)
         or exists(select 1 from private.ingredient_price_choices ch where ch.ingredient_id=m.id)
         or exists(select 1 from private.ingredient_code_links cl where cl.target_id=m.id or cl.ingredient_id=m.id)))
    )) then raise exception 'CATALOG_IN_USE' using errcode='22023';end if;
  update private.purchase_catalog_baseline set removed_at=now(),archived=true,revision=revision+1 where organization_id=org and source_row=p_row;
 elsif p_action='edit' then
  if exists(select 1 from private.purchase_catalog_baseline x join private.purchase_catalog_baseline b on b.organization_id=x.organization_id and b.source_row=x.merged_into
    where x.organization_id=org and x.merged_into=p_row and (coalesce(b.display_unit,b.purchase_unit)<>p_values->>'purchase_unit'
     or coalesce(b.display_specification,b.specification)<>p_values->>'specification' or coalesce(b.display_category,b.category)<>p_values->>'category'))
   then raise exception 'CATALOG_INCOMPATIBLE' using errcode='22023';end if;
$part$);
  execute writer;
 end if;
end $migration$;
