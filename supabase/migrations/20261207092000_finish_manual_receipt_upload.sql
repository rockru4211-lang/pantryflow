-- Complete BeApe/Gras photo uploads without creating an OCR job.
create function public.finish_baihuayuan_manual_receipt_upload(p_store_id uuid,p_batch_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare b public.receipt_upload_batches; run_id uuid; doc_id uuid;
begin
 perform private.assert_store_editable(p_store_id);
 if auth.uid() is null or not private.has_active_store_role(p_store_id,array['ADMIN','SUPERVISOR','STAFF']::public.app_role[])
 then raise exception 'STORE_UPLOADER_REQUIRED' using errcode='42501'; end if;

 perform pg_advisory_xact_lock(hashtextextended(p_batch_id::text,0));
 select * into b from public.receipt_upload_batches
 where id=p_batch_id and store_id=p_store_id and store_name in ('BeApe','Gras') and uploaded_by=auth.uid()
 for update;
 if not found then raise exception 'RECEIPT_ACCESS_DENIED' using errcode='42501'; end if;
 if exists(select 1 from private.baihuayuan_record_flags where store_id=p_store_id and entity_type='RECEIPT_BATCH' and entity_id=b.id and state<>'LIVE')
 then raise exception 'RECEIPT_ACCOUNT_NOT_LIVE' using errcode='42501'; end if;
 select h.run_id into run_id from private.receipt_manual_handoffs h where h.batch_id=b.id;
 if found then return b.id; end if;
 if b.upload_completed_at is not null or exists(select 1 from public.receipt_ocr_jobs where batch_id=b.id)
 then raise exception 'RECEIPT_ALREADY_PROCESSING'; end if;

 select id into doc_id from public.receipt_documents where batch_id=b.id order by page_order limit 1;
 if doc_id is null or exists(
  select 1 from public.receipt_documents d where d.batch_id=b.id and not exists(
   select 1 from storage.objects o where o.bucket_id='receipt-documents' and o.name=d.storage_path and o.metadata->>'size'=d.byte_size::text
  )
 ) then raise exception 'ORIGINAL_UPLOAD_INCOMPLETE'; end if;

 insert into public.receipt_ocr_runs(organization_id,batch_id,version,provider,model,prompt_version,status,started_by,completed_at)
 values(b.organization_id,b.id,1,'manual','manual-entry','manual-v1','SUCCEEDED',auth.uid(),now()) returning id into run_id;
 insert into public.receipt_ocr_fields(organization_id,batch_id,document_id,ocr_run_id,row_key,field_name,raw_value,normalized_value,confidence,review_status,validation_notes)
 select b.organization_id,b.id,doc_id,run_id,'document',name,'null'::jsonb,'null'::jsonb,0,'UNREADABLE','["MANUAL_ENTRY"]'::jsonb
 from unnest(array['supplier_name','document_number','receipt_date','subtotal_ex_tax','tax','total_inc_tax']) name;

 insert into private.receipt_manual_handoffs(batch_id,run_id,actor_id) values(b.id,run_id,auth.uid());
 update public.receipt_upload_batches set status='READY_FOR_REVIEW',upload_completed_at=now() where id=b.id;
 insert into public.audit_logs(organization_id,store_id,entity_type,entity_id,action,new_value,user_id)
 values(b.organization_id,p_store_id,'receipt_upload_batch',b.id::text,'RECEIPT_MANUAL_UPLOAD',jsonb_build_object('run_id',run_id),auth.uid());
 return b.id;
end $$;
revoke all on function public.finish_baihuayuan_manual_receipt_upload(uuid,uuid) from public,anon;
grant execute on function public.finish_baihuayuan_manual_receipt_upload(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
