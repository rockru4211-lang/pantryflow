-- Resolve missing classifications after the financial snapshot has been built.
-- Do not rewrite line_values, approval hashes, archived documents or manual overrides.
create or replace function private.category_from_supplier(value text)
returns text language sql immutable set search_path='' as $$
 select case btrim(value) when '酒類' then '酒水' when '調料' then '食材'
  when '待分類' then null when '未分類' then null else nullif(btrim(value),'') end
$$;
revoke all on function private.category_from_supplier(text) from public,anon,authenticated;

create or replace function private.receipt_category_defaults(shop uuid,accounts jsonb)
returns jsonb language sql stable set search_path='' as $$
 with bills as materialized (
  select a,seq,a->>'supplier_name' vendor, array(select distinct btrim(v)
   from jsonb_array_elements_text(a->'receipt_categories') v where btrim(v) not in ('','待分類','未分類')) tags
  from jsonb_array_elements(accounts) with ordinality t(a,seq)
 ), vendors as materialized (
  select n.vendor,coalesce(private.category_from_supplier(d.supplier_category),catalog.label) label
  from (select distinct vendor from bills where cardinality(tags)=0 and nullif(trim(vendor),'') is not null) n
  join public.stores st on st.id=shop
  join public.suppliers s on s.id=private.supplier_identity(st.organization_id,n.vendor)
   and s.organization_id=st.organization_id and s.is_active and not s.is_removed
  left join private.supplier_details d on d.supplier_id=s.id
  left join lateral (
   select min(coalesce(b.display_category,b.category)) label
   from private.purchase_catalog_baseline b
   where b.organization_id=st.organization_id and b.supplier_name=s.name
    and not b.archived and b.removed_at is null and b.merged_into is null
    and nullif(trim(d.supplier_category),'') is null
   having count(distinct coalesce(b.display_category,b.category))=1
  ) catalog on true
 ), resolved as (
  select b.*,v.label,case cardinality(tags) when 0 then v.label when 1 then tags[1] end basis
  from bills b left join vendors v on cardinality(b.tags)=0 and b.vendor=v.vendor
 )
 select coalesce(jsonb_agg(case when a->>'record_state'<>'LIVE' or a->'receipt_entry_metadata' ? 'equipment' then a
 else a || case when label is null then '{}'::jsonb else jsonb_build_object(
  'receipt_categories',jsonb_build_array(label),'supplier_category_default',true) end
 || case when basis in ('食材','酒水','耗材','調料') then jsonb_build_object('lines',(
  select coalesce(jsonb_agg(case when coalesce(l->>'handling','NORMAL')='NORMAL'
   and coalesce(btrim(l->>'category'),'') in ('','待分類','未分類') and nullif(trim(l->>'product_name'),'') is not null
   and l->>'product_name' !~ '^(其他)?(運費|運送費|配送費|宅配費)([（(].*[）)])?$'
   then l||jsonb_build_object('category',basis,'categorySource',case when label is null then 'receipt' else 'supplier' end)
   else l end order by pos),'[]'::jsonb)
  from jsonb_array_elements(coalesce(nullif(a->'lines','null'::jsonb),'[]'::jsonb)) with ordinality t(l,pos)
 )) else '{}'::jsonb end end order by seq),'[]'::jsonb) from resolved
$$;
revoke all on function private.receipt_category_defaults(uuid,jsonb) from public,anon,authenticated;

-- Product and ingredient defaults are derived from unambiguous links. Never create
-- a manual product override for a supplier default, or edit closed inventory.
create or replace view private.product_category_defaults as
 with purchases as (
  select i.product_id,min(d.supplier_category) label
  from private.receipt_entry_items i join public.suppliers s on s.id=i.supplier_id and s.is_active and not s.is_removed
  join private.supplier_details d on d.supplier_id=s.id
  where i.retired_at is null and d.supplier_category in ('食材','酒水','耗材')
  group by i.product_id having count(distinct d.supplier_category)=1
 )
 select p.id product_id,coalesce(c.category,
  case when d.supplier_category in ('食材','酒水','耗材') then d.supplier_category end,b.label) category
 from public.products p
 left join private.product_categories c on c.product_id=p.id
 left join public.suppliers s on s.id=p.current_supplier_id and s.organization_id=p.organization_id and s.is_active and not s.is_removed
 left join private.supplier_details d on d.supplier_id=s.id
 left join purchases b on b.product_id=p.id;
revoke all on private.product_category_defaults from public,anon,authenticated;

create or replace view private.ingredient_category_defaults as
 select ingredient_id,store_id,min(category) category from (
  select a.ingredient_id,a.store_id,d.category from private.ingredient_aliases a
  join private.product_category_defaults d on a.source_key='p:'||d.product_id
  join public.products p on p.id=d.product_id join public.stores st on st.id=a.store_id and st.organization_id=p.organization_id
  union all
  select m.id,m.store_id,coalesce(b.display_category,b.category)
  from private.purchase_catalog_baseline b join private.ingredient_masters m on m.id=b.catalog_ingredient_id
  join public.stores st on st.id=m.store_id and st.organization_id=b.organization_id
  where not b.archived and b.removed_at is null and b.merged_into is null
 ) sources where category in ('食材','酒水','耗材','調料')
 group by ingredient_id,store_id having count(distinct category)=1;
revoke all on private.ingredient_category_defaults from public,anon,authenticated;

do $patch$
declare r record; body text;
begin
 for r in select * from (values
 ('public.get_baihuayuan_receipt_accounts(uuid,date,date,text,uuid)',
 'select private.receipt_account_rows(p_store_id,p_from,p_to,p_supplier,p_batch_id)',
 'select private.receipt_category_defaults(p_store_id,private.receipt_account_rows(p_store_id,p_from,p_to,p_supplier,p_batch_id))'),
 ('public.get_baihuayuan_receipt_accounting(uuid)',
 'select private.receipt_account_rows(p_store_id,null,null,null,null)',
 'select private.receipt_category_defaults(p_store_id,private.receipt_account_rows(p_store_id,null,null,null,null))'),
 ('private.inventory_category_rows(jsonb,uuid)',
 'coalesce(c.category,private.classify_product(coalesce(p.name,r->>''name''),coalesce(p.category,r->>''category'')))',
 'coalesce(c.category,nullif(private.classify_product(coalesce(p.name,r->>''name''),coalesce(p.category,r->>''category'')),''待分類''),case when not coalesce((p_state->>''closed'')::boolean,false) then supplier_default.category end,''待分類'')'),
 ('private.inventory_category_rows(jsonb,uuid)',
 'left join private.product_categories c on c.product_id=p.id',
 'left join private.product_category_defaults supplier_default on supplier_default.product_id=p.id left join private.product_categories c on c.product_id=p.id'),
 ('private.app_workspace(uuid,text,jsonb)',
 'coalesce(pc.category,private.classify_product(p.name,p.category))',
 'coalesce(pc.category,nullif(private.classify_product(p.name,p.category),''待分類''),supplier_default.category,''待分類'')'),
 ('private.app_workspace(uuid,text,jsonb)',
 'left join private.product_categories pc on pc.product_id=p.id',
 'left join private.product_category_defaults supplier_default on supplier_default.product_id=p.id left join private.product_categories pc on pc.product_id=p.id'),
 ('private.ingredient_matching_before_usage_names(uuid)',
 'coalesce(m.category,private.classify_product(m.name))',
 'coalesce(m.category,nullif(private.classify_product(m.name),''待分類''),supplier_default.category,''待分類'')'),
 ('private.ingredient_matching_before_usage_names(uuid)',
 'from active m)',
 'from active m left join private.ingredient_category_defaults supplier_default on supplier_default.ingredient_id=m.id and supplier_default.store_id=m.store_id)'),
 ('private.ingredient_supply_payload(uuid)',
 $s$coalesce(x.value->>'category',private.classify_product(x.value->>'name'))$s$,
 $s$coalesce(nullif(x.value->>'category','待分類'),nullif(private.classify_product(x.value->>'name'),'待分類'),supplier_default.category,case when sd.supplier_category in ('食材','酒水','耗材') then sd.supplier_category end,'待分類')$s$),
 ('private.ingredient_supply_payload(uuid)',
 'from quotes x',
 'from quotes x left join private.ingredient_category_defaults supplier_default on supplier_default.ingredient_id=x.ingredient_id and supplier_default.store_id=$1'),
 ('private.ingredient_supply_payload(uuid)',
 'left join public.suppliers sp on sp.id=c.supplier_id',
 'left join public.suppliers sp on sp.id=c.supplier_id left join private.supplier_details sd on sd.supplier_id=sp.id and sp.is_active and not sp.is_removed')
 ) as changes(target,anchor,replacement) order by (anchor like 'coalesce%') loop
  body:=pg_get_functiondef(r.target::regprocedure);
  if strpos(body,r.replacement)>0 then continue;end if;
  if strpos(body,r.anchor)=0 then raise exception 'Unexpected category reader: % %',r.target,r.anchor;end if;
  execute replace(body,r.anchor,r.replacement);
 end loop;
end $patch$;

-- Exercise the derived values within the same transaction as the reader changes.
do $check$
begin
 assert not has_function_privilege('authenticated','private.receipt_category_defaults(uuid,jsonb)','EXECUTE');
 assert not has_table_privilege('authenticated','private.product_category_defaults','select');
 assert private.receipt_category_defaults(null,'[]')='[]'::jsonb;
 assert private.receipt_category_defaults(null,'[{"record_state":"LIVE","receipt_categories":["酒水"],"lines":[{"product_name":"A","category":"待分類"},{"product_name":"B","category":"耗材"}]}]')#>>'{0,lines,0,category}'='酒水';
 assert private.inventory_category_rows('{"rows":[]}',null)->'rows'='[]'::jsonb;
end $check$;
