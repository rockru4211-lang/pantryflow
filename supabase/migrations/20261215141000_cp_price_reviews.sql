-- Only the two verified endpoints share a review. Corrections produce new keys.
create table if not exists private.cp_price_reviews(
 organization_id uuid not null references public.organizations(id) on delete cascade,
 opening_key text not null, latest_key text not null,
 reason text not null, note text not null, revision int not null,
 reviewed_by uuid not null, reviewed_at timestamptz not null default now(),
 primary key(organization_id,opening_key,latest_key)
);
alter table private.cp_price_reviews enable row level security;
revoke all on private.cp_price_reviews from public,anon,authenticated;

create or replace function private.cp_evidence(org uuid,ids uuid[])
returns table(cp text,vendor text,shop text,dt date,amount numeric,at_time timestamptz,ref uuid,identity_id uuid,live boolean,base numeric)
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
    private.cp_spec((p.purchase->>'content_quantity')||(p.purchase->>'content_unit')) pack,null::numeric base
  from stores s join private.recipe_price_entries p on p.store_id=s.id
  where p.source_kind='purchase' and p.review_status='confirmed' and p.source_ref->>'batch_id' is null
    and (p.purchase->>'unit' is null or lower(trim(p.unit))=lower(trim(p.purchase->>'unit')))
  union all
  select p.store_id,p.effective_date,p.created_at,p.batch_id,p.supplier,x.name,p.unit,p.specification,p.price,null,true,null,null
  from stores s join private.live_ingredient_receipt_prices p on p.store_id=s.id join public.products x on x.id=p.product_id
  where not exists(select from manual m where m.batch_id=p.batch_id and m.key=p.row_key)
  union all
  select m.store_id,m.d,m.updated_at,m.batch_id,m.vendor,m.v->>'product_name',m.v->>'unit',m.v->>'specification',
    private.receipt_account_number(m.v->>'unit_price'),null,true,null,case when jsonb_typeof(m.v->'discount')='object' then private.receipt_account_number(m.v#>>'{discount,base_price}') else private.receipt_account_number(m.v->>'unit_price') end from manual m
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
 select c.code,r.normalized,s.name,r.d,r.price,r.ts,r.rid,l.ingredient,r.live,r.base
 from candidates c join sources r on r.seq=c.seq join stores s on s.id=r.store_id
 left join links l on l.store_id=r.store_id and l.ref_id=r.price_id
$$;
revoke all on function private.cp_evidence(uuid,uuid[]) from public,anon,authenticated;

create or replace function private.cp_purchase_rows(org uuid,ids uuid[])
returns table(cp text,vendor text,shop text,dt date,amount numeric,at_time timestamptz,ref uuid,identity_id uuid,live boolean)
language sql stable set search_path='' as $$
 select cp,vendor,shop,dt,amount,at_time,ref,identity_id,live from private.cp_evidence(org,ids)
$$;

create or replace function private.cp_series(org uuid,ids uuid[]) returns jsonb
language sql stable set search_path='' as $$
 with evidence as materialized (
  select * from private.cp_evidence(org,ids)
 ), links as materialized (
  select i,private.managed_ingredient_code(i) k from (select distinct identity_id i from evidence where identity_id is not null) m
 ), unique_links as (
  select cp,min(k) legacy from evidence e join links l on l.i=e.identity_id group by cp having count(distinct k)=1
 ), receipts as (
  select cp,vendor,shop,dt,live,case when live then ref end batch,max(at_time) ts,min(amount) price,
   case when count(base)=count(*) and min(base)=max(base) then min(base) end base
  from evidence group by cp,vendor,shop,dt,live,case when live then ref end
  having min(amount)=max(amount)
 ), keyed as materialized (
  select *,md5(jsonb_build_array(cp,vendor,shop,dt,batch,trim_scale(price),trim_scale(base))::text) token from receipts
 ), reviews as (
  select latest_key,jsonb_object_agg(opening_key,jsonb_build_object('reason',reason,'note',note,'revision',revision)) entries
  from private.cp_price_reviews r join keyed a on a.token=r.opening_key where r.organization_id=org group by latest_key
 ), timeline as (
  select cp,jsonb_agg(jsonb_strip_nulls(jsonb_build_object('date',dt,'price',price,'store',shop,'supplier',vendor,'live',live,
    'batch',batch,'base',base,'token',token,'reviews',entries))
   order by dt desc,live desc,ts desc nulls last,batch,shop) points
  from keyed left join reviews on token=latest_key group by cp
 )
 select coalesce(jsonb_object_agg(t.cp,jsonb_build_object('points',points,'legacy',u.legacy)),'{}')
 from timeline t left join unique_links u using(cp)
$$;
revoke all on function private.cp_series(uuid,uuid[]) from public,anon,authenticated;

create or replace function public.review_cp_price(p_store_id uuid,p_code text,p_opening text,p_latest text,p_reason text,p_note text,p_revision int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; points jsonb; saved private.cp_price_reviews;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id,true) and private.office_data_access(p_store_id)
  and private.store_access_mode(p_store_id)='EDIT',false) then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 select organization_id into org from public.stores where id=p_store_id and is_active and name in ('BeApe','Gras');
 if org is null then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 if p_reason is null or p_reason not in ('廠商調漲','廠商調降','前次優惠','本次折扣','季節性波動','規格變更','貨單輸入錯誤','其他')
  or p_note is null or length(p_note)>500 or p_revision is null or p_revision<0
 then raise exception 'INVALID_REVIEW' using errcode='22023';end if;
 points:=private.cp_series(org,array(select s.id from public.stores s where s.organization_id=org and s.is_active
   and s.name in ('BeApe','Gras') and private.recipe_allowed(s.id) and private.office_data_access(s.id)))->p_code->'points';
 if not exists(select from jsonb_array_elements(points) with ordinality a(v,i),jsonb_array_elements(points) with ordinality b(v,i)
  where a.v->>'token'=p_opening and b.v->>'token'=p_latest and a.i>b.i and a.v->>'supplier'=b.v->>'supplier')
 then raise exception 'STALE_REVIEW' using errcode='40001';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_opening||p_latest,0));
 select * into saved from private.cp_price_reviews where organization_id=org and opening_key=p_opening and latest_key=p_latest;
 if saved.reason=p_reason and saved.note=trim(p_note) then null;
 elsif coalesce(saved.revision,0)<>p_revision then raise exception 'STALE_REVIEW' using errcode='40001';
 else
  insert into private.cp_price_reviews(organization_id,opening_key,latest_key,reason,note,revision,reviewed_by)
  values(org,p_opening,p_latest,p_reason,trim(p_note),p_revision+1,auth.uid())
  on conflict(organization_id,opening_key,latest_key) do update set reason=excluded.reason,note=excluded.note,
   revision=excluded.revision,reviewed_at=now(),reviewed_by=excluded.reviewed_by returning * into saved;
 end if;
 return jsonb_build_object('reason',saved.reason,'note',saved.note,'revision',saved.revision);
end $$;
revoke all on function public.review_cp_price(uuid,text,text,text,text,text,int) from public,anon,authenticated;
grant execute on function public.review_cp_price(uuid,text,text,text,text,text,int) to authenticated;
