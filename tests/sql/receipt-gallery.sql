begin;
do $test$
declare a record; photos jsonb; denied boolean:=false; n int; checked int:=0; sid uuid;
begin
 select count(*) into n from public.receipt_documents;
 for a in select distinct on (s.name) s.id,s.name,m.user_id from public.store_memberships m join public.stores s on s.id=m.store_id
 where m.is_active and s.organization_id='7e6693e0-8530-4903-9b3d-0c1c47730d9f' and s.name in ('Gras','BeApe') and m.role='STAFF' order by s.name,m.user_id loop
 perform set_config('request.jwt.claim.sub',a.user_id::text,true);
 photos:=public.baihuayuan_receipt_gallery(a.id,'2026-12-01','2027-01-01');
 if jsonb_array_length(photos)=0 or photos<>public.baihuayuan_receipt_gallery(a.id,'2026-12-01','2027-01-01') then raise exception 'empty or unstable';end if;
 if exists(select from jsonb_array_elements(photos) x join public.receipt_documents d on d.id=(x->>'id')::uuid join public.receipt_upload_batches b on b.id=d.batch_id where b.store_id<>a.id or b.upload_completed_at is null) then raise exception 'wrong store';end if;
 if not exists(select from jsonb_array_elements(photos) x join public.receipt_documents d on d.id=(x->>'id')::uuid where d.uploaded_by<>a.user_id and private.may_view_receipt_photo(x->>'path')) then raise exception 'no shared photos';end if;
 sid:=a.id;checked:=checked+1;
 end loop;
 if checked<>2 then raise exception 'missing store'; end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin perform public.baihuayuan_receipt_gallery(sid,'2026-12-01','2027-01-01'); exception when insufficient_privilege then denied:=true; end;
 if not denied or private.may_view_receipt_photo(photos->0->>'path') or has_function_privilege('anon','public.baihuayuan_receipt_gallery(uuid,date,date)','execute') then raise exception 'access';end if;
 if n<>(select count(*) from public.receipt_documents) then raise exception 'data changed';end if;
end $test$;
do $$ declare a record; x jsonb; begin
select m.user_id,s.id into strict a from public.store_memberships m join public.stores s on m.store_id=s.id where s.organization_id='7e6693e0-8530-4903-9b3d-0c1c47730d9f' and m.role='STAFF' and m.is_active and s.is_active and s.name='BeApe' limit 1;
perform set_config('request.jwt.claim.sub',a.user_id::text,true);
select t into strict x from jsonb_array_elements(public.baihuayuan_receipt_gallery(a.id,'2026-12-01','2027-01-01')) t where not private.can_read_receipt((select batch_id from public.receipt_documents where id=(t->>'id')::uuid)) limit 1;
set local role authenticated;
if not exists(select from storage.objects where bucket_id='receipt-documents' and name=x->>'path') or exists(select from public.receipt_documents where id=(x->>'id')::uuid) then raise exception 'storage or details';end if;
reset role;
end$$;
rollback;
