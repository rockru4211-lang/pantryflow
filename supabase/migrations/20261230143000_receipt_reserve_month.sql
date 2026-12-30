-- Month is batch-scoped. Original receipt dates and stock records remain untouched.
create table private.receipt_reserve_months (
 batch_id uuid primary key references public.receipt_upload_batches(id) on delete cascade,
 month_start date not null check (extract(day from month_start)=1 and month_start between date '1900-01-01' and date '9999-12-01')
);
alter table private.receipt_reserve_months enable row level security;
revoke all on private.receipt_reserve_months from public,anon,authenticated;

-- Preserve current access checks, duplicate locks, optimistic revisions and request replay.
do $patch$
declare src text; old_src text;
begin
 select pg_get_functiondef('private.begin_baihuayuan_receipt_upload(uuid,text,jsonb,text)'::regprocedure) into src;
 old_src:=src;
 src:=replace(src,$old$original_id uuid;$old$,$new$original_id uuid; manifest jsonb; allocation text:=p_documents#>>'{0,reserve_month}';$new$);
 if src=old_src then raise exception 'Unexpected begin_baihuayuan_receipt_upload definition'; end if;
 old_src:=src;
 src:=replace(src,$old$return public.begin_pilot_receipt_upload(p_store_id,p_fingerprint,p_documents,p_group_mode);$old$,$new$if exists(select from jsonb_array_elements(p_documents) x where x->>'reserve_month' is distinct from allocation)
     or (allocation is not null and allocation<>to_char((now() at time zone 'Asia/Taipei')+interval '1 month','YYYY-MM'))
  then raise exception 'INVALID_RESERVE_MONTH'; end if;
  manifest:=public.begin_pilot_receipt_upload(p_store_id,p_fingerprint,p_documents,p_group_mode);
  if exists(select from public.receipt_upload_batches b where b.id=(manifest->>'batch_id')::uuid
      and b.store_id=p_store_id and b.uploaded_by=auth.uid() and b.upload_completed_at is null for update) then
    if allocation is null then
      delete from private.receipt_reserve_months where batch_id=(manifest->>'batch_id')::uuid;
    else
      insert into private.receipt_reserve_months values ((manifest->>'batch_id')::uuid,(allocation||'-01')::date)
      on conflict(batch_id) do update set month_start=excluded.month_start;
    end if;
  end if;
  return manifest;$new$);
 if src=old_src then raise exception 'Unexpected begin_baihuayuan_receipt_upload definition'; end if;
 execute src;

 select pg_get_functiondef('private.receipt_account_rows(uuid,date,date,text,uuid)'::regprocedure) into src;
 old_src:=src;
 src:=replace(src,$old$select b.*,r.id run_id$old$,$new$select b.*,(select rm.month_start from private.receipt_reserve_months rm where rm.batch_id=b.id) reserve_start,r.id run_id$new$);
 if src=old_src then raise exception 'Unexpected receipt_account_rows definition'; end if;
 old_src:=src;
 src:=replace(src,$old$private.receipt_account_date((h.raw_header||coalesce(h.edit_header,'{}'))->>'receipt_date')$old$,$new$coalesce(case when p_from is not null then h.reserve_start end,private.receipt_account_date((h.raw_header||coalesce(h.edit_header,'{}'))->>'receipt_date'))$new$);
 if src=old_src then raise exception 'Unexpected receipt_account_rows definition'; end if;
 old_src:=src;
 src:=replace(src,$old$'store_name',a.store_name,$old$,$new$'store_name',a.store_name,'reserve_month',to_char(a.reserve_start,'YYYY-MM'),$new$);
 if src=old_src then raise exception 'Unexpected receipt_account_rows definition'; end if;
 execute src;

 select pg_get_functiondef('public.save_baihuayuan_receipt_review(uuid,uuid,jsonb,uuid)'::regprocedure) into src;
 old_src:=src;
 src:=replace(src,$old$update private.receipt_account_edits set entry_metadata=metadata$old$,$new$if p_data ? 'reserve_month' and (p_data->>'reserve_month') is distinct from (current_row->>'reserve_month') then
   if b.status='COMPLETED' or current_row->>'received_at' is not null or current_row->>'finance_sent_at' is not null
     or current_row->>'checked_at' is not null or current_row->>'review_completed'='true'
   then raise exception 'RECEIPT_PERIOD_LOCKED'; end if;
   if p_data->>'reserve_month' is null then
    delete from private.receipt_reserve_months where batch_id=p_batch_id;
   elsif p_data->>'reserve_month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    insert into private.receipt_reserve_months values(p_batch_id,((p_data->>'reserve_month')||'-01')::date)
    on conflict(batch_id) do update set month_start=excluded.month_start;
   else raise exception 'INVALID_RESERVE_MONTH'; end if;
  end if;
  update private.receipt_account_edits set entry_metadata=metadata$new$);
 if src=old_src then raise exception 'Unexpected save_baihuayuan_receipt_review definition'; end if;
 execute src;

 select pg_get_functiondef('public.get_baihuayuan_receipt_inbox(uuid)'::regprocedure) into src;
 old_src:=src;
 src:=replace(src,$old$'batch_id',b.id,$old$,$new$'batch_id',b.id,'reserve_month',(select to_char(month_start,'YYYY-MM') from private.receipt_reserve_months where batch_id=b.id),$new$);
 if src=old_src then raise exception 'Unexpected get_baihuayuan_receipt_inbox definition'; end if;
 execute src;

 select pg_get_functiondef('public.baihuayuan_receipt_gallery(uuid,date,date)'::regprocedure) into src;
 old_src:=src;
 src:=replace(src,$old$jsonb_agg(t order by$old$,$new$jsonb_agg(to_jsonb(t)||jsonb_build_object('reserve_month',to_char(rm.month_start,'YYYY-MM'),
 'supplier',e.header->>'supplier_name','entered',e.entry_completed_source is not null or e.finance_sent_at is not null or b.status='COMPLETED') order by$new$);
 if src=old_src then raise exception 'Unexpected baihuayuan_receipt_gallery definition'; end if;
 old_src:=src;
 src:=replace(src,$old$p_until) t);$old$,$new$p_until) t
 join public.receipt_documents d on d.id=t.id
 join public.receipt_upload_batches b on b.id=d.batch_id and b.store_id=p_store
 left join private.receipt_reserve_months rm on rm.batch_id=b.id
 left join private.receipt_account_edits e on e.batch_id=b.id and e.store_id=p_store);$new$);
 if src=old_src then raise exception 'Unexpected baihuayuan_receipt_gallery definition'; end if;
 execute src;

end $patch$;
