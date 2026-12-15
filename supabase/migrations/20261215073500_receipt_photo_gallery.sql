-- Share only the current photo within a store. Do not broaden can_read_receipt
-- (which also protects accounting records and workflow actions).
create function private.receipt_gallery_rows(p_store uuid,p_path text,p_from date,p_until date)
returns table(id uuid,path text,mime text,uploaded timestamptz,uploader text,retake boolean)
language sql stable security definer set search_path='' as $$
 select d.id, coalesce(r.replacement_path,d.storage_path), coalesce(r.replacement_mime,d.mime_type),
        coalesce(r.completed_at,b.upload_completed_at),
        coalesce(nullif(trim(m.display_name),''),nullif(trim(p.display_name),''),'門市人員'),
        exists(select 1 from private.receipt_photo_requests x where x.document_id=d.id and x.completed_at is null)
 from public.receipt_upload_batches b
 join public.stores s on s.id=b.store_id and s.is_active and s.organization_id='7e6693e0-8530-4903-9b3d-0c1c47730d9f' and s.name in ('BeApe','Gras')
 join public.receipt_documents d on d.batch_id=b.id
 left join lateral (
   select q.* from private.receipt_photo_requests q
   where q.document_id=d.id and q.completed_at is not null
   order by q.completed_at desc,q.id desc limit 1
 ) r on true
 left join public.profiles p on p.id=coalesce(r.prepared_by,b.uploaded_by)
 left join public.store_memberships m on m.user_id=p.id and m.store_id=b.store_id
 where auth.uid() is not null and (p_store is null or b.store_id=p_store)
 and private.has_active_store_role(b.store_id,null)
 and b.upload_completed_at is not null
 and coalesce(r.replacement_mime,d.mime_type) like 'image/%'
 and (p_path is null or coalesce(r.replacement_path,d.storage_path)=p_path)
 and (p_from is null or coalesce(r.completed_at,b.upload_completed_at)>=p_from::timestamp at time zone 'Asia/Taipei')
 and (p_until is null or coalesce(r.completed_at,b.upload_completed_at)<p_until::timestamp at time zone 'Asia/Taipei')
 and not exists(select 1 from private.baihuayuan_record_flags f where f.entity_type='RECEIPT_BATCH' and f.entity_id=b.id and f.state<>'LIVE')
 and not exists(select 1 from private.receipt_same_photo_entries a where a.batch_id=b.id)
 and not exists(select 1 from private.receipt_duplicate_links l where l.batch_id=b.id)
$$;
revoke all on function private.receipt_gallery_rows(uuid,text,date,date) from public,anon,authenticated;

create function private.may_view_receipt_photo(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_path is not null and exists(select from private.receipt_gallery_rows(null,p_path,null,null))
$$;
revoke all on function private.may_view_receipt_photo(text) from public,anon;
grant execute on function private.may_view_receipt_photo(text) to authenticated;
create policy receipt_gallery_photo_read on storage.objects for select to authenticated
 using (bucket_id='receipt-documents' and private.may_view_receipt_photo(name));

create function public.baihuayuan_receipt_gallery(p_store uuid,p_from date,p_until date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_store is null or auth.uid() is null or not private.has_active_store_role(p_store,null)
 or not exists(select from public.stores where id=p_store and is_active and organization_id='7e6693e0-8530-4903-9b3d-0c1c47730d9f' and name in ('BeApe','Gras'))
 then raise exception 'RECEIPT_ACCESS_DENIED' using errcode='42501'; end if;
 if p_until is null or p_from is null or p_until-p_from not between 1 and 31
 then raise exception 'INVALID_DATE_RANGE'; end if;
 return (select coalesce(jsonb_agg(t order by t.uploaded desc,t.id),'[]'::jsonb)
 from private.receipt_gallery_rows(p_store,null,p_from,p_until) t);
end $$;
revoke all on function public.baihuayuan_receipt_gallery(uuid,date,date) from public,anon;
grant execute on function public.baihuayuan_receipt_gallery(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
