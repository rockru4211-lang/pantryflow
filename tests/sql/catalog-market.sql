-- CP history, cross-store roles, preservation and conversion. Roll back all fixtures.
begin;
do $test$
declare
 owner_id uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();staff_id uuid:=gen_random_uuid();org uuid:=gen_random_uuid();a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();
 batch uuid:=gen_random_uuid(); r jsonb; p jsonb; m uuid; other uuid:=gen_random_uuid(); o text; n text;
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
 p:='{"supplier_name":"測試商","item_name":"測試原料 18L","category":"食材","purchase_unit":"桶","specification":"18L"}';
 perform public.create_purchase_catalog_item(a,p,gen_random_uuid());
 select catalog_ingredient_id into m from private.purchase_catalog_baseline where organization_id=org and catalog_code='CP-0001';
 insert into public.receipt_upload_batches(id,organization_id,store_id,store_name,work_date,uploaded_by,batch_number,status,group_mode)
 values(batch,org,a,'BeApe',current_date,owner_id,'QA-'||batch,'READY_FOR_REVIEW','SAME_RECEIPT');
 insert into private.receipt_account_edits(batch_id,store_id,header,line_values,source_fingerprint,updated_by)
 values(batch,a,jsonb_build_object('supplier_name','測試商','receipt_date',current_date-1),
 '{"a":{"unit_price":720,"unit":"桶","specification":"18公升","product_name":"測試原料18L","quantity":1},"b":{"unit_price":990,"unit":"桶","specification":"9L","product_name":"測試原料18L","quantity":1}}','test',owner_id);
 assert public.get_purchase_catalog_baseline(a)#>>'{0,listed_price}' is null;
 update private.receipt_account_edits set review_completed_source='done' where batch_id=batch;
 r:=public.get_purchase_catalog_baseline(b);
 assert (r#>>'{0,listed_price}')::numeric=720 and jsonb_array_length(r#>'{0,purchase_history}')=1,r::text;
 assert (r#>>'{0,unit_cost}')::numeric=0.04;
 assert r=public.get_purchase_catalog_baseline(b);
 assert (select listed_price is null from private.purchase_catalog_baseline where organization_id=org and catalog_code='CP-0001');
 assert not has_function_privilege('anon','public.review_cp_price(uuid,text,text,text,text,text,int)','execute');
 assert not has_table_privilege('authenticated','private.cp_price_reviews','select,insert,update,delete');
 update private.receipt_account_edits set line_values=jsonb_set(line_values,'{a,discount}','{"base_price":900,"kind":"PERCENT","value":20}') where batch_id=batch;
 insert into public.receipt_upload_batches(id,organization_id,store_id,store_name,work_date,uploaded_by,batch_number,status,group_mode)
 values(other,org,a,'BeApe',current_date,owner_id,'QA-'||other,'READY_FOR_REVIEW','SAME_RECEIPT');
 insert into private.receipt_account_edits(batch_id,store_id,header,line_values,source_fingerprint,updated_by,review_completed_source)
 select other,a,header||jsonb_build_object('receipt_date',private.receipt_account_date(header->>'receipt_date')+1),
 jsonb_set(line_values#-'{a,discount}','{a,unit_price}','900'),'next',owner_id,'done' from private.receipt_account_edits where batch_id=batch;
 r:=public.get_purchase_catalog_baseline(a)#>'{0,purchase_history}';
 assert (r#>>'{1,base}')::numeric=900 and (r#>>'{1,price}')::numeric=720 and (r#>>'{1,batch}')::uuid=batch,r::text;
 assert r#>>'{0,quantity}'='1' and r#>>'{1,amount}'='720';
 assert not has_function_privilege('anon','public.catalog_price_modes(uuid,text,text,text,int)','execute');
 assert not has_function_privilege('authenticated','private.cp_market_evidence(uuid,uuid[])','execute');
 assert not has_table_privilege('authenticated','private.catalog_price_modes','select,insert,update,delete');
 p:=public.catalog_price_modes(a,'suppliers','測試商','蔬果時價',0);
 assert p=public.catalog_price_modes(b,'suppliers','測試商','蔬果時價',0);
 assert p#>>'{suppliers,測試商,mode}'='蔬果時價';
 p:=public.catalog_price_modes(a,'items','CP-0001','一般食材',0);
 assert p=public.catalog_price_modes(b);
 begin perform public.catalog_price_modes(a,'items','CP-0001','酒水',0);raise exception 'stale';exception when serialization_failure then null;end;
 p:=public.catalog_price_modes(a,'items','CP-0001',null,1);
 assert p#>>'{items,CP-0001,mode}' is null;
 assert public.get_purchase_catalog_baseline(a)#>'{0,purchase_history}'=r;
 o:=r#>>'{1,token}';n:=r#>>'{0,token}';
 p:=public.review_cp_price(a,'CP-0001',o,n,'前次優惠','test',0);
 assert p=public.review_cp_price(a,'CP-0001',o,n,'前次優惠','test',0);
 assert public.get_purchase_catalog_baseline(b)#>'{0,purchase_history,0,reviews}'->o=p;
 begin perform public.review_cp_price(a,'CP-0001',o,n,'其他','',0);raise exception 'stale';exception when serialization_failure then null;end;
 begin perform public.review_cp_price(a,'CP-0001',n,o,'其他','',0);raise exception 'reverse';exception when serialization_failure then null;end;
 assert (select line_values#>>'{a,unit_price}'='720' from private.receipt_account_edits where batch_id=batch);
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 begin perform public.catalog_price_modes(a,'items','CP-0001','酒水',2);raise exception 'staff';exception when insufficient_privilege then null;end;
 begin perform public.review_cp_price(a,'CP-0001',o,n,'其他','',1);raise exception 'staff';exception when insufficient_privilege then null;end;
end $test$;
rollback;
