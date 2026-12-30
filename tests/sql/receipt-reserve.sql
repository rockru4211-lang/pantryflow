begin;
do $test$
declare a record; reviewer uuid; h text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex'); f text; docs jsonb; id1 uuid; period date:=(date_trunc('month',now() at time zone 'Asia/Taipei')+interval '1 month')::date; checked int:=0;
begin
 f:=encode(extensions.digest('SEPARATE_RECEIPTS:'||h,'sha256'),'hex');
 docs:=jsonb_build_array(jsonb_build_object('name','fixture.jpg','mime_type','image/jpeg','sha256',h,'byte_size',100,'reserve_month',to_char(period,'YYYY-MM')));
 for a in select distinct on(s.name) s.id,m.user_id from public.stores s join public.store_memberships m on s.id=m.store_id where s.is_active and s.name in ('BeApe','Gras') and m.is_active and m.role='STAFF' and s.organization_id='7e6693e0-8530-4903-9b3d-0c1c47730d9f' loop
  perform set_config('request.jwt.claim.sub',a.user_id::text,true);
  id1:=(public.begin_baihuayuan_receipt_upload(a.id,f,docs,'SEPARATE_RECEIPTS')->>'batch_id')::uuid;
  if id1 is null or (public.begin_baihuayuan_receipt_upload(a.id,f,docs,'SEPARATE_RECEIPTS')->>'batch_id')::uuid is distinct from id1 then raise exception 'retry'; end if;
  begin perform private.receipt_account_rows(a.id,null,null,null,id1); raise exception 'staff access'; exception when insufficient_privilege then null; end;
  perform public.baihuayuan_receipt_gallery(a.id,period-10,period);
  select user_id into strict reviewer from public.store_memberships where store_id=a.id and role in ('LOGISTICS','OWNER') and is_active limit 1;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  if public.get_baihuayuan_receipt_accounts(a.id,period-10,period-1,null,id1)<>'[]'::jsonb then raise exception 'prior';end if;
  if public.get_baihuayuan_receipt_accounts(a.id,period,period+27,null,id1)#>>'{0,reserve_month}' is distinct from to_char(period,'YYYY-MM') then raise exception 'allocation';end if;
  perform public.get_baihuayuan_receipt_inbox(a.id);
  checked:=checked+1;
 end loop;
 if checked<>2 then raise exception 'stores';end if;
end $test$;
rollback;
