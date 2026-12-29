-- Restrict accounting expansion to receipts not already represented by manual lines.
-- Keep the original role checks, price grouping and per-store purchase history.
set local lock_timeout='2s';
create index if not exists app_requests_saved_review_batch_time_idx
 on private.app_requests (store_id, created_at, (result#>>'{account,batch_id}'), (result#>>'{account,edit_revision}'))
 where action='receipt.review-correct' and result->>'saved'='true';
CREATE OR REPLACE FUNCTION private.cp_market_evidence(org uuid, ids uuid[])
 RETURNS TABLE(cp text, vendor text, shop text, dt date, amount numeric, at_time timestamp with time zone, ref uuid, identity_id uuid, live boolean, base numeric, qty numeric, net numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
 SET enable_nestloop TO 'off'
AS $function$
 with stores as materialized (
  select id,name from public.stores where organization_id=org and is_active and id=any(ids) and name in ('BeApe','Gras')
 ), items as materialized (
  select distinct k.catalog_code code,private.history_key(b.supplier_name) supplier,
    private.history_key(n.label) item,private.purchase_unit_key(coalesce(k.display_unit,k.purchase_unit)) u,
    private.cp_spec(coalesce(k.display_specification,k.specification)) spec,private.history_key(coalesce(k.display_specification,k.specification)) printed
  from private.purchase_catalog_baseline b join private.purchase_catalog_baseline k
   on k.organization_id=b.organization_id and k.source_row=coalesce(b.merged_into,b.source_row)
  cross join lateral (select b.item_name union all select b.display_name union all select h.title from private.catalog_previous_names h where h.organization_id=b.organization_id and h.source_row=b.source_row) n(label)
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
 ), live_rows as materialized (
  select p.store_id,p.effective_date,p.created_at,p.batch_id,p.supplier,x.name label,p.unit,p.specification,p.price,p.row_key
  from stores s join private.live_ingredient_receipt_prices p on p.store_id=s.id join public.products x on x.id=p.product_id
  where not exists(select from manual m where m.batch_id=p.batch_id and m.key=p.row_key)
 ), receipt_facts as materialized (
  select edit.store_id,edit.batch_id,l->>'row_key' row_key,
   private.receipt_account_number(l->>'unit_price') price,private.purchase_unit_key(l->>'unit') unit_key,
   min(private.receipt_account_number(l->>'quantity')) qty,
   min(private.receipt_account_number(l->>'subtotal')) net
  from (select distinct store_id,batch_id from live_rows) st join private.receipt_account_edits edit on edit.store_id=st.store_id and edit.batch_id=st.batch_id
  join private.app_requests a on a.store_id=edit.store_id and a.created_at=edit.updated_at
   and a.action='receipt.review-correct' and a.result#>>'{account,batch_id}'=edit.batch_id::text
   and a.result#>>'{account,edit_revision}'=edit.revision::text and a.result->>'saved'='true'
  cross join lateral jsonb_array_elements(a.result#>'{account,lines}') l
  group by 1,2,3,4,5 having count(*)=1
 ), raw as materialized (
  select p.store_id,p.effective_date d,p.created_at ts,p.id rid,p.source_ref->>'supplier_name' vendor,p.name label,
    p.unit u,p.source_ref->>'specification' spec,p.price price,p.id price_id,false live,
    private.cp_spec((p.purchase->>'content_quantity')||(p.purchase->>'content_unit')) pack,null::numeric base,null::numeric qty,null::numeric net
  from stores s join private.recipe_price_entries p on p.store_id=s.id
  where p.source_kind='purchase' and p.review_status='confirmed' and p.source_ref->>'batch_id' is null
    and (p.purchase->>'unit' is null or lower(trim(p.unit))=lower(trim(p.purchase->>'unit')))
  union all
  select p.store_id,p.effective_date,p.created_at,p.batch_id,p.supplier,p.label,p.unit,p.specification,p.price,null,true,null,null,q.qty,q.net
  from live_rows p left join receipt_facts q on q.store_id=p.store_id and q.batch_id=p.batch_id and q.row_key=p.row_key
   and q.price=p.price and q.unit_key=private.purchase_unit_key(p.unit)
  union all
  select m.store_id,m.d,m.updated_at,m.batch_id,m.vendor,m.v->>'product_name',m.v->>'unit',m.v->>'specification',
    private.receipt_account_number(m.v->>'unit_price'),null,true,null,case when jsonb_typeof(m.v->'discount')='object' then private.receipt_account_number(m.v#>>'{discount,base_price}') else private.receipt_account_number(m.v->>'unit_price') end,
   private.receipt_account_number(m.v->>'quantity'),private.receipt_account_number(m.v->>'subtotal') from manual m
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
   cross join lateral unnest(a.reference_ids) ref_id where a.store_id=any(ids) and ref_id in (select price_id from sources where price_id is not null)
   group by a.store_id,ref_id having count(distinct a.ingredient_id)=1
 )
 select c.code,r.normalized,s.name,r.d,r.price,r.ts,r.rid,l.ingredient,r.live,r.base,r.qty,r.net
 from candidates c join sources r on r.seq=c.seq join stores s on s.id=r.store_id
 left join links l on l.store_id=r.store_id and l.ref_id=r.price_id
$function$
;
alter function public.get_purchase_catalog_baseline(uuid) set jit to off;
