-- Isolated alias matching, permissions, idempotency and history checks.
begin;
do $test$
declare
 owner_id uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();staff_id uuid:=gen_random_uuid();org uuid:=gen_random_uuid();a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();
 batch uuid;
begin
 assert not has_function_privilege('anon','public.begin_baihuayuan_receipt_manual_review(uuid,uuid)','execute');
 assert not has_table_privilege('authenticated','private.receipt_manual_handoffs','select,insert,update,delete');
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) select id,id||'@receipt-review.invalid',now(),now(),now() from unnest(array[owner_id,admin_id,staff_id]) id;
 insert into public.profiles(id,display_name) select id,'隔離核對測試' from unnest(array[owner_id,admin_id,staff_id]) id on conflict(id) do nothing;
 insert into public.organizations(id,name,business_type,store_mode) values(org,'核對隔離測試','SINGLE_RESTAURANT','MULTI');
 insert into public.stores(id,organization_id,name,store_code,created_by) values(a,org,'BeApe','RR'||substr(a::text,1,8),owner_id),(b,org,'Gras','RR'||substr(b::text,1,8),owner_id);
 insert into public.organization_members(organization_id,user_id,role,is_owner,can_manage_business) values(org,owner_id,'OWNER',true,true),(org,admin_id,'LOGISTICS',false,false),(org,staff_id,'STAFF',false,false);
 insert into public.staff_identities(organization_id,user_id,display_name,created_by) select org,id,'隔離核對測試',owner_id from unnest(array[owner_id,admin_id,staff_id]) id;
 insert into public.store_memberships(store_id,organization_id,user_id,login_identifier,role,work_role,assigned_by,can_manage_business) values(a,org,owner_id,'rr-owner','OWNER','OWNER',owner_id,true),(a,org,admin_id,'rr-admin','LOGISTICS','LOGISTICS',owner_id,false),(a,org,staff_id,'rr-staff','STAFF','STAFF',owner_id,false),(b,org,owner_id,'rr-owner-b','OWNER','OWNER',owner_id,true);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 assert not has_function_privilege('anon','private.purchase_unit_key(text)','EXECUTE');
 assert not has_function_privilege('authenticated','private.purchase_unit_key(text)','EXECUTE');
 assert private.recipe_factor('台兩')=37.5 and private.recipe_factor('兩')=37.5 and private.recipe_factor('升')=1000;
 assert private.recipe_factor('斤')=600 and private.recipe_factor('台斤')=600 and private.recipe_factor('臺斤')=600;
 batch:=private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','斤');
 assert batch is not null;
 assert private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','台斤')=batch;
 assert private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','臺斤')=batch;
 assert (select base_unit='斤' from public.products where id=batch);
 assert private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','公斤')<>batch;
 assert private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','公斤')=private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','KG');
 assert private.baihuayuan_resolve_receipt_product(org,a,'隔離單位品項','','包')<>batch;
end $test$;
rollback;
