-- CP history, cross-store roles, preservation and conversion. Roll back all fixtures.
begin;
do $test$
declare
 owner_id uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();staff_id uuid:=gen_random_uuid();org uuid:=gen_random_uuid();a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();
 batch uuid:=gen_random_uuid(); r jsonb; p jsonb; m uuid; req uuid:=gen_random_uuid(); saved jsonb; before_rows jsonb;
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
 assert not has_function_privilege('authenticated','private.cp_purchase_rows(uuid,uuid[])','execute');
 assert not has_function_privilege('anon','private.cp_series(uuid,uuid[])','execute');

 p:='{"supplier_name":"測試商","item_name":"測試菜","category":"食材","purchase_unit":"台斤","specification":""}';
 insert into private.ingredient_masters(store_id,name,unit,cost_price) values(a,'測試菜','g',2),(b,'測試菜','g',3),(b,'單店菜','g',4);
 select jsonb_agg(to_jsonb(i) order by id) into before_rows from private.ingredient_masters i where store_id in (a,b);
 saved:=public.create_purchase_catalog_item(a,p,req);
 assert saved#>>'{0,item_code}'='CP-0001';
 assert saved=public.create_purchase_catalog_item(a,p,req);
 assert saved=public.create_purchase_catalog_item(a,p,req);
 assert (select jsonb_agg(to_jsonb(i) order by id)=before_rows from private.ingredient_masters i where store_id in (a,b));
 assert (select count(*)=0 from private.ingredient_code_links l join private.ingredient_masters i on i.id=l.ingredient_id where i.store_id in (a,b));
 begin perform public.create_purchase_catalog_item(b,p,gen_random_uuid());raise exception 'duplicate';exception when unique_violation then assert sqlerrm='DUPLICATE_CATALOG_ITEM';end;
 perform public.create_purchase_catalog_item(a,p||'{"item_name":"單店菜"}',gen_random_uuid());
 assert (select count(distinct private.shared_ingredient_id(id))=1 and count(*)=2 from private.ingredient_masters where name='單店菜' and store_id in (a,b));
 perform public.create_purchase_catalog_item(a,p||'{"purchase_unit":"包"}',gen_random_uuid());
 assert (select count(*)=2 from private.ingredient_masters where name='測試菜' and unit='包' and store_id in (a,b));
 assert (select count(*)=3 from private.purchase_catalog_baseline where organization_id=org);
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 begin perform public.create_purchase_catalog_item(a,p,gen_random_uuid());raise exception 'staff';exception when insufficient_privilege then null;end;
end $test$;
rollback;
