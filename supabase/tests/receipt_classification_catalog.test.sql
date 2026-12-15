begin;
do $$
declare
 b uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); test_name text:=gen_random_uuid()::text; doc jsonb; acc jsonb; result jsonb; t uuid:=gen_random_uuid();u uuid:=gen_random_uuid();staff uuid:=gen_random_uuid();s uuid:=gen_random_uuid(); w jsonb; v uuid;
begin
 begin
 perform public.receipt_option(t,'nature','測試');
 raise exception 'denial missing';
 exception when insufficient_privilege then null;end;
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) select id,id||'@receipt-store.invalid',now(),now(),now() from unnest(array[u,staff]) id;
 insert into public.profiles(id,display_name) select id,'進貨分類回滾測試' from unnest(array[u,staff]) id on conflict(id) do nothing;
 insert into public.organizations(id,name,business_type) values(org,'進貨分類回滾測試','SINGLE_RESTAURANT');
 insert into public.stores(id,organization_id,name,store_code,created_by) values(s,org,'BeApe','MV'||substr(s::text,1,8),u),(t,org,'Gras','MV'||substr(t::text,1,8),u);
 insert into public.organization_members(organization_id,user_id,role,is_owner,can_manage_business) values(org,u,'OWNER',true,true),(org,staff,'STAFF',false,false);
 insert into public.staff_identities(organization_id,user_id,display_name,created_by) select org,id,'進貨分類測試',u from unnest(array[u,staff]) id;
 insert into public.store_memberships(store_id,organization_id,user_id,login_identifier,role,work_role,assigned_by,can_manage_business) values(s,org,u,'mv-owner','OWNER','OWNER',u,true),(t,org,u,'mv-owner-target','OWNER','OWNER',u,true),(s,org,staff,'mv-staff','STAFF','STAFF',u,false);
 perform set_config('request.jwt.claim.sub',staff::text,true);
 begin
 perform public.receipt_option(s,'nature','測試');
 raise exception 'staff denial missing';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.receipt_option(t,'nature','測試');
 perform public.receipt_option(t,'nature','測試');
 perform public.receipt_option(t,'nature','測試二','測試');
 w:=private.app_workspace(t,'suppliers','{}');
 if jsonb_array_length(w->'receipt_options') is distinct from 1 then raise exception 'read options';end if;
 perform public.receipt_option(t,'nature','','測試二');
 begin
 perform public.receipt_option(t,'category','食材',null,gen_random_uuid());
 raise exception 'scope denial missing';
 exception when insufficient_privilege then null;end;

 select organization_id into org from public.stores where id=t;
 insert into public.suppliers(organization_id,name) values(org,test_name) returning id into v;
 perform public.receipt_option(t,'category','食材',null,v);
 if not exists(select from private.supplier_details where supplier_id=v and supplier_category='食材') then raise exception 'category';end if;
 insert into public.receipt_upload_batches(id,organization_id,store_id,uploaded_by,store_name,work_date) values(b,org,t,u,'BeApe',current_date);
 doc:=jsonb_build_object('supplier_name',test_name,'record_state','LIVE','receipt_date',current_date,'receipt_entry_metadata','{}'::jsonb,
 'lines',jsonb_build_array(jsonb_build_object('row_key','test-1','quantity',2,'unit','包','unit_price',125,'subtotal',250,'product_name',test_name,'category','食材')));
 perform private.sync_receipt_entry_items(b,doc);
 perform private.sync_receipt_entry_items(b,doc);
 if (select count(*) from private.purchase_catalog_baseline where item_name=test_name and catalog_code like 'CP-%')<>1 then raise exception 'auto code'; end if;
 if not exists(select from jsonb_array_elements(public.receipt_catalog_codes(t)) a where a->>'item_name'=test_name and a->>'item_code' like 'CP-%' and a->>'listed_price' is null) then raise exception 'code index';end if;
 if not exists(select from private.receipt_entry_items where batch_id=b) then raise exception 'normal pricing';end if;
 b:=gen_random_uuid();
 insert into public.receipt_upload_batches(id,organization_id,store_id,uploaded_by,store_name,work_date) values(b,org,t,u,'BeApe',current_date);
 perform private.sync_receipt_entry_items(b,doc||'{"receipt_entry_metadata":{"nature":"贊助","skipPrice":true}}'::jsonb);
 if exists(select from private.receipt_entry_items where batch_id=b) then raise exception 'sponsor price';end if;
 b:=gen_random_uuid();
 insert into public.receipt_upload_batches(id,organization_id,store_id,uploaded_by,store_name,work_date) values(b,org,t,u,'BeApe',current_date);
 insert into public.receipt_documents(organization_id,batch_id,storage_path,original_filename,page_order,mime_type,uploaded_by,byte_size) values(org,b,'test/'||b::text,'test.jpeg',1,'image/jpeg',u,123);
 insert into storage.objects(bucket_id,name,metadata) values('receipt-documents','test/'||b::text,'{"size":123,"mimetype":"image/jpeg"}');
 acc:=private.receipt_account_rows(t,null,null,null,b)->0;
 if acc is null then raise exception 'no fixture account';end if;
 doc:=jsonb_build_object('source_fingerprint',acc->>'source_fingerprint','revision',acc->'revision',
 'header',jsonb_build_object('supplier_name',test_name,'receipt_date',current_date,'document_number',''),
 'receipt_entry_metadata',jsonb_build_object('nature','贊助','skipPrice',true),
 'checked',false,'review_completed',true,'entry_completed',true,'removed_row_keys','[]'::jsonb,
 'lines',jsonb_build_array(jsonb_build_object('row_key','local-'||gen_random_uuid(),'product_name',test_name,'unit','包','specification','','handling','NORMAL','quantity',1,'unit_price',0,'subtotal',0,'category','食材','note','')),
 'tax',0,'total',0,'adjustment',0,'adjustment_note','','note','');
 result:=public.save_baihuayuan_receipt_entry(t,b,doc,gen_random_uuid());
 if result#>>'{account,receipt_entry_metadata,nature}' is distinct from '贊助' or exists(select from private.receipt_entry_items where batch_id=b) then raise exception 'sponsor save';end if;
end $$;
select 'ok' result;
rollback;
