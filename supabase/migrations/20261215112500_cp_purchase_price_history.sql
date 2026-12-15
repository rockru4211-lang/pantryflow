-- One purchasing basis per CP, vendor and pack. Never rewrite accounting rows.
create or replace function private.cp_spec(v text) returns text language sql immutable set search_path='' as $$
 select case when k ~ '^[0-9]+(\.[0-9]+)?(公斤|kg|克|公克|g|毫升|ml|公升|升|l)$'
 then trim_scale(substring(k from '^[0-9.]+')::numeric*private.recipe_factor(regexp_replace(k,'^[0-9.]+','')))::text||
 private.recipe_unit(regexp_replace(k,'^[0-9.]+','')) else k end from (select private.history_key(v) k) x
$$;
revoke all on function private.cp_spec(text) from public,anon,authenticated;

create or replace function private.cp_purchase_rows(org uuid,ids uuid[])
returns table(cp text,vendor text,shop text,dt date,amount numeric,at_time timestamptz,ref uuid,identity_id uuid,live boolean)
language sql stable set search_path='' set jit=off set enable_nestloop=off as $$
 with stores as materialized (
  select id,name from public.stores where organization_id=org and is_active and id=any(ids) and name in ('BeApe','Gras')
 ), items as materialized (
  select distinct k.catalog_code code,private.history_key(b.supplier_name) supplier,
    private.history_key(n.label) item,private.purchase_unit_key(coalesce(k.display_unit,k.purchase_unit)) u,
    private.cp_spec(coalesce(k.display_specification,k.specification)) spec,private.history_key(coalesce(k.display_specification,k.specification)) printed
  from private.purchase_catalog_baseline b join private.purchase_catalog_baseline k
   on k.organization_id=b.organization_id and k.source_row=coalesce(b.merged_into,b.source_row)
  cross join lateral (values(b.item_name),(b.display_name)) n(label)
  where b.organization_id=org and b.removed_at is null and k.removed_at is null and not k.archived
    and k.catalog_code ~ '^CP-[0-9]+$' and nullif(n.label,'') is not null
 ), edits as materialized (
  select e.batch_id,e.store_id,e.updated_at,e.header,e.line_values
  from stores s join private.receipt_account_edits e on e.store_id=s.id
  join public.receipt_upload_batches b on b.id=e.batch_id and b.store_id=e.store_id and b.organization_id=org
  where e.review_completed_source is not null and b.status in ('READY_FOR_REVIEW','COMPLETED')
    and e.run_id is not distinct from (select r.id from public.receipt_ocr_runs r where r.batch_id=b.id order by version desc limit 1)
    and coalesce(e.entry_metadata->>'skipPrice','false')<>'true' and not (coalesce(e.entry_metadata,'{}') ? 'equipment')
    and not exists(select from private.receipt_duplicate_links d where d.batch_id=b.id)
    and not exists(select from private.baihuayuan_record_flags f where f.store_id=s.id and f.entity_id=b.id and f.entity_type='RECEIPT_BATCH' and f.state<>'LIVE')
 ), manual as materialized (
  select e.store_id,e.batch_id,e.updated_at,private.receipt_account_date(e.header->>'receipt_date') d,
   e.header->>'supplier_name' vendor,l.key,l.value v
  from edits e cross join lateral jsonb_each(e.line_values) l
  where coalesce(l.value->>'handling','NORMAL')='NORMAL' and coalesce(l.value->>'ingredient_match_pending','false')<>'true'
    and private.receipt_account_number(l.value->>'quantity')>0 and private.receipt_account_number(l.value->>'unit_price')>0
    and nullif(l.value->>'product_name','') is not null and nullif(l.value->>'unit','') is not null
 ), raw as materialized (
  select p.store_id,p.effective_date d,p.created_at ts,p.id rid,p.source_ref->>'supplier_name' vendor,p.name label,
    p.unit u,p.source_ref->>'specification' spec,p.price price,p.id price_id,false live,
    private.cp_spec((p.purchase->>'content_quantity')||(p.purchase->>'content_unit')) pack
  from stores s join private.recipe_price_entries p on p.store_id=s.id
  where p.source_kind='purchase' and p.review_status='confirmed' and p.source_ref->>'batch_id' is null
    and (p.purchase->>'unit' is null or lower(trim(p.unit))=lower(trim(p.purchase->>'unit')))
  union all
  select p.store_id,p.effective_date,p.created_at,p.batch_id,p.supplier,x.name,p.unit,p.specification,p.price,null,true,null
  from stores s join private.live_ingredient_receipt_prices p on p.store_id=s.id join public.products x on x.id=p.product_id
  where not exists(select from manual m where m.batch_id=p.batch_id and m.key=p.row_key)
  union all
  select m.store_id,m.d,m.updated_at,m.batch_id,m.vendor,m.v->>'product_name',m.v->>'unit',m.v->>'specification',
    private.receipt_account_number(m.v->>'unit_price'),null,true,null from manual m
 ), suppliers as materialized (
  select v,private.history_key(coalesce(names_map.name,v)) normalized
  from (select distinct vendor v from raw union select distinct supplier from items) names
  left join lateral (select private.supplier_display_name(org,v) as name offset 0) names_map on true
  where nullif(v,'') is not null
 ), bases as materialized (
  select i.*,s.normalized from items i join suppliers s on s.v=i.supplier
 ), sources as materialized (
  select row_number() over() seq,r.*,s.normalized,private.history_key(r.label) item,private.purchase_unit_key(r.u) unit_key,
    private.cp_spec(r.spec) spec_key
  from raw r join suppliers s on s.v=r.vendor
  where r.d is not null and r.price>0 and r.price<1000000000 and nullif(r.u,'') is not null
 ), candidates as materialized (
  select r.seq,min(b.code) code from sources r join bases b on b.normalized=r.normalized and b.u=r.unit_key
   and (b.item=r.item or (b.spec<>'' and b.spec=r.spec_key and b.item=r.item||b.printed))
   and (b.spec=r.spec_key or (r.spec_key='' and b.spec<>'' and
      (right(b.item,length(b.printed))=b.printed or (not r.live and b.item=r.item and r.pack=b.spec)))
      or (b.spec='' and private.purchase_unit_key(r.spec_key)=r.unit_key))
  group by r.seq having count(distinct b.code)=1
 ), links as materialized (
  select a.store_id,ref_id,min(a.ingredient_id::text)::uuid ingredient from private.ingredient_aliases a
   cross join lateral unnest(a.reference_ids) ref_id where a.store_id=any(ids)
   group by a.store_id,ref_id having count(distinct a.ingredient_id)=1
 )
 select c.code,r.normalized,s.name,r.d,r.price,r.ts,r.rid,l.ingredient,r.live
 from candidates c join sources r on r.seq=c.seq join stores s on s.id=r.store_id
 left join links l on l.store_id=r.store_id and l.ref_id=r.price_id
$$;
revoke all on function private.cp_purchase_rows(uuid,uuid[]) from public,anon,authenticated;

-- Share only price, business date and store. Do not publish document keys or lines.
create or replace function private.cp_series(org uuid,ids uuid[]) returns jsonb
language sql stable set search_path='' as $$
 with evidence as materialized (
  select * from private.cp_purchase_rows(org,ids)
 ), links as materialized (
  select i,private.managed_ingredient_code(i) k from (select distinct identity_id i from evidence where identity_id is not null) m
 ), unique_links as (
  select cp,min(k) legacy from evidence e join links l on l.i=e.identity_id group by cp having count(distinct k)=1
 ), receipts as (
  select cp,vendor,shop,dt,live,case when live then ref end batch,max(at_time) ts,min(amount) price
  from evidence group by cp,vendor,shop,dt,live,case when live then ref end
  having min(amount)=max(amount)
 ), timeline as (
  select cp,jsonb_agg(jsonb_build_object('date',dt,'price',price,'store',shop,'supplier',vendor,'live',live)
   order by dt desc,live desc,ts desc nulls last,batch,shop) points
  from receipts group by cp
 )
 select coalesce(jsonb_object_agg(t.cp,jsonb_build_object('points',points,'legacy',u.legacy)),'{}')
 from timeline t left join unique_links u using(cp)
$$;
revoke all on function private.cp_series(uuid,uuid[]) from public,anon,authenticated;

create or replace function private.cp_priced_row(r jsonb,series jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare block jsonb:=series->(r->>'item_code'); latest jsonb:=block#>'{points,0}';
begin
 if block is null then return r;end if;
 r:=r||jsonb_build_object('purchase_history',block->'points','legacy_item_code',coalesce(r->>'legacy_item_code',block->>'legacy'));
 if (latest->>'date')::date>=coalesce((r->>'listed_purchase_date')::date,'-infinity'::date)
    and (latest->>'live'='true' or r->>'listed_price' is null or (latest->>'date')::date>(r->>'listed_purchase_date')::date) then
  r:=r||jsonb_build_object('listed_price',latest->'price','listed_purchase_date',latest->'date');
 end if;
 return r;
end $$;
revoke all on function private.cp_priced_row(jsonb,jsonb) from public,anon,authenticated;

-- Keep the existing catalog permissions, merged names, exceptions and manual conversions.
do $patch$
declare d text:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
begin
 if strpos(d,'private.cp_priced_row(')>0 then return;end if;
 d:=replace(d,'declare org uuid;','declare org uuid; series jsonb;');
 d:=replace(d,' return (', $q$
 if org is not null then
  series:=private.cp_series(org,array(select st.id from public.stores st where st.organization_id=org
   and st.is_active and st.name in ('BeApe','Gras') and private.recipe_allowed(st.id) and private.office_data_access(st.id)));
 end if;
 return ($q$);
 d:=replace(d,'private.catalog_units(p.data||','private.catalog_units(private.cp_priced_row(p.data||');
 d:=replace(d,')),p.conversion)', ')),series),p.conversion)');
 if position('series:=private.cp_series' in d)=0 or position(')),series),p.conversion)' in d)=0
 or position('private.cp_priced_row(' in d)=0 then raise exception 'unexpected catalog definition';end if;
 execute d;
end $patch$;

-- Only overlay confirmed, uniquely linked ingredient quotes. Keep saved cards intact.
create or replace function private.cp_recipe_prices(s uuid,quotes jsonb,items jsonb)
returns jsonb language sql stable set search_path='' as $$
 with parts as materialized (
  select v, v->>'legacy_item_code' legacy,count(*) over(partition by v->>'legacy_item_code') n
  from jsonb_array_elements(items) v where v->>'item_code' ~ '^CP-[0-9]+$' and v->>'legacy_item_code' is not null
    and coalesce(v->>'archived','false')='false'
 ), eligible as materialized (
  select v,legacy, (v->>'listed_purchase_date')::date dt,
    jsonb_build_object('unit',v->>'purchase_unit','quantity',1,'amount',v->'listed_price')||
    case when (v->>'cost_amount')::numeric>0 and private.recipe_unit(v->>'purchase_unit')<>private.recipe_unit(v->>'cost_unit')
     then jsonb_build_object('conversion_basis','package','content_quantity',v->'cost_amount','content_unit',v->>'cost_unit')
     else '{}'::jsonb end purchase
  from parts where n=1 and v#>>'{purchase_history,0,live}'='true'
    and v#>>'{purchase_history,0,date}'=v->>'listed_purchase_date'
    and (v#>>'{purchase_history,0,price}')::numeric=(v->>'listed_price')::numeric
    and (v->>'listed_purchase_date')::date<=(now() at time zone 'Asia/Taipei')::date
    and not exists(select from jsonb_array_elements(v->'purchase_history') pt
      where pt->>'date'=v->>'listed_purchase_date' and (pt->>'price')::numeric<>(v->>'listed_price')::numeric)
 ), requested as materialized (
  select q,ord,m.id,coalesce(m.canonical_ingredient_id,m.id) root,private.managed_ingredient_code(m.id) legacy
  from jsonb_array_elements(quotes) with ordinality x(q,ord)
  left join private.ingredient_masters m on m.store_id=s and q->>'key'='i:'||m.id and m.review_status='confirmed'
 ), priced as (
  select r.*,e.v,e.dt,e.purchase,private.cost_purchase_price(e.purchase,r.q->>'unit') cost
  from requested r left join eligible e on e.legacy=r.legacy and r.q->>'price' is not null
    and e.dt>=coalesce((r.q->>'effective_date')::date,'-infinity'::date)
    and not exists(select from private.ingredient_supply_state st where st.store_id=s and st.ingredient_id in (r.id,r.root)
      and st.stopped and (st.supplier_key='*' or private.history_key(st.supplier_name)=private.history_key(e.v->>'supplier_name')))
    and (select a.reason from private.ingredient_standard_versions a where a.store_id=s and a.ingredient_id=r.root
      and a.effective_date<=(now() at time zone 'Asia/Taipei')::date order by a.effective_date desc,a.created_at desc limit 1) is distinct from '鎖定進價'
 )
 select coalesce(jsonb_agg(case when cost>0 then q||jsonb_build_object(
  'price',cost,'cost_price',cost,'purchase',purchase,'source_kind','purchase','effective_date',dt,
  'source','進貨 · '||(v->>'supplier_name'),'supplier_name',v->>'supplier_name',
  'reference_id',null,'source_ref',jsonb_build_object('ingredient_id',id,'supplier_name',v->>'supplier_name',
  'specification',v->>'specification','receipt_purchase',purchase,'item_code',v->>'item_code'))
  else q end order by ord),'[]') from priced
$$;
revoke all on function private.cp_recipe_prices(uuid,jsonb,jsonb) from public,anon,authenticated;

do $patch$
declare d text:=pg_get_functiondef('private.recipe_workspace_pricing(uuid)'::regprocedure);
begin
 if strpos(d,'private.cp_recipe_prices(')>0 then return;end if;
 d:=replace(d,'declare current_prices jsonb;', 'declare items jsonb; current_prices jsonb;');
 d:=replace(d,'current_prices:=private.recipe_current_prices(s);',$q$
 if private.office_data_access(s) and exists(select from public.stores where id=s and is_active and name in ('BeApe','Gras')) then
  items:=public.get_purchase_catalog_baseline(s);
 end if;
 current_prices:=private.recipe_current_prices(s);
 if items is not null then current_prices:=private.cp_recipe_prices(s,current_prices,items);end if;
 $q$);
 d:=replace(d,'''prices'',private.recipe_prices(s)', '''prices'',case when items is null then private.recipe_prices(s) else private.cp_recipe_prices(s,private.recipe_prices(s),items) end');
 if strpos(d,'items:=public.get_purchase_catalog_baseline')=0 or strpos(d,'private.cp_recipe_prices(s,private.recipe_prices')=0 then raise exception 'unexpected pricing definition';end if;
 execute d;
end $patch$;
