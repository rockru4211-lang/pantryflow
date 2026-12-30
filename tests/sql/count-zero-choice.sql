begin;
do $$
#variable_conflict use_variable
declare actor uuid:=gen_random_uuid();viewer uuid:=gen_random_uuid();staff uuid:=gen_random_uuid();org uuid;store_id uuid;data jsonb;z uuid;p uuid;p2 uuid;cs uuid;oldcs uuid;month date:=date_trunc('month',now() at time zone 'Asia/Taipei')::date;stamp timestamptz;oldstamp timestamptz;payload jsonb;result jsonb;req uuid:=gen_random_uuid();denied boolean;before_snapshot jsonb; removed_at text; other_store uuid; other_zone uuid; rev text;
begin
 insert into auth.users(id,email,email_confirmed_at) select id,id||'@receipt-detail.invalid',now() from unnest(array[actor,viewer,staff])id;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 data:=public.owner_setup();
 data:=public.owner_setup('business',jsonb_build_object('organization_name','進貨隔離測試','business_type','SINGLE_RESTAURANT','store_mode','SINGLE'),0);
 data:=public.owner_setup('store',data->'draft'||jsonb_build_object('store_name','BeApe','store_code','QAREVIEW'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),'staff_login_mode','NAME_OR_NICKNAME'),(data->>'revision')::integer);
 data:=public.owner_setup('identity',data->'draft'||'{"work_role":"OWNER"}',(data->>'revision')::integer);
 data:=public.owner_setup('complete',data->'draft',(data->>'revision')::integer);
 org:=(data->>'organization_id')::uuid;store_id:=(data->>'store_id')::uuid;

 insert into public.count_zones(organization_id,store_id,name) values(org,store_id,'食材') returning id into z;
 insert into public.products(organization_id,name,base_unit,count_unit) values(org,'後腳','公斤','公斤') returning id,updated_at into p,stamp;
 insert into public.products(organization_id,name,base_unit,count_unit) values(org,'未盤品項','包','包') returning id into p2;
 insert into public.zone_products(zone_id,product_id,count_unit) values(z,p,'公斤'),(z,p2,'包');
 before_snapshot:=jsonb_build_object('zones',jsonb_build_array(jsonb_build_object('zone_id',z,'zone_name','食材','product_id',p,'product_name','後腳','unit','公斤'),jsonb_build_object('zone_id',z,'zone_name','食材','product_id',p2,'product_name','未盤品項','unit','包')));
 insert into public.inventory_count_sessions(organization_id,store_id,started_by,status,snapshot,started_at,completed_at) values(org,store_id,actor,'REVIEWING',before_snapshot,now()-interval '2 hours',now()-interval '1 hour') returning id into oldcs;
 insert into public.count_entries(organization_id,session_id,zone_id,product_id,quantity,unit,entered_by,entry_type) values(org,oldcs,z,p,1,'公斤',actor,'INITIAL_COUNT');
 insert into public.inventory_count_sessions(organization_id,store_id,started_by,status,snapshot) values(org,store_id,actor,'IN_PROGRESS',before_snapshot) returning id into cs;
 insert into public.count_zone_progress(organization_id,session_id,zone_id,status) values(org,cs,z,'IN_PROGRESS');
 result:=public.save_pilot_count_drafts_v2(cs,gen_random_uuid(),jsonb_build_array(jsonb_build_object('zone_id',z,'product_id',p,'quantity',0,'note','目前沒在使用','expected_updated_at',null)));
 oldstamp:=(result->0->>'updated_at')::timestamptz;

 insert into public.stores(organization_id,name,created_by,store_code) values(org,'Other store',actor,'QAOTHER'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))) returning id into other_store;
 insert into public.count_zones(organization_id,store_id,name) values(org,other_store,'食材') returning id into other_zone;
 insert into public.zone_products(zone_id,product_id,count_unit) values(other_zone,p,'公斤');
 insert into public.organization_members(organization_id,user_id,role,work_role) values(org,viewer,'STAFF','STAFF');
 insert into public.staff_identities(organization_id,user_id,display_name,created_by) values(org,viewer,'現場員工',actor);
 insert into public.store_memberships(store_id,organization_id,user_id,login_identifier,role,work_role,assigned_by,access_mode) values(store_id,org,viewer,'qa-field-staff','STAFF','STAFF',actor,'EDIT');
 perform set_config('request.jwt.claim.sub',viewer::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',viewer,'role','authenticated')::text,true);
 payload:=jsonb_build_object('session_id',cs,'product_id',p,'versions',jsonb_build_object(z,oldstamp));
 rev:=public.get_count_store_revision(store_id);
 set local role authenticated;

 denied:=false;
 begin perform public.decide_count_zero(other_store,cs,p,'remove','{}'); exception when insufficient_privilege then denied:=true; end;
 assert denied,'other store allowed';
 denied:=false;
 begin perform public.decide_count_zero(store_id,cs,p2,'remove','{}'); exception when raise_exception then denied:=sqlerrm='COUNT_FIELD_ZERO_REQUIRED'; end;
 assert denied,'blank allowed';
 denied:=false;
 begin perform public.decide_count_zero(store_id,cs,p,'remove','{}'); exception when raise_exception then denied:=sqlerrm='COUNT_FIELD_CHANGED'; end;
 assert denied,'stale allowed';
 result:=public.decide_count_zero(store_id,cs,p,'remove',payload->'versions');
 assert result->>'choice'='remove' and result->>'removed_at' is not null;
 assert result=public.decide_count_zero(store_id,cs,p,'keep',payload->'versions'),'retry changed answer';
 reset role;
 assert (select quantity=0 and note='目前沒在使用' from public.count_drafts where session_id=cs and product_id=p);
 assert (select quantity=1 from public.count_entries where session_id=oldcs and product_id=p);
 assert (select is_active from public.products where id=p);
 assert exists(select from public.zone_products where zone_id=other_zone and product_id=p);
 result:=public.save_pilot_count_drafts_v2(cs,gen_random_uuid(),jsonb_build_array(jsonb_build_object('zone_id',z,'product_id',p2,'quantity',0,'expected_updated_at',null)));
 payload:=jsonb_build_object(z,result->0->>'updated_at');
 set local role authenticated;
 assert public.decide_count_zero(store_id,cs,p2,'keep',payload)->>'choice'='keep';
 assert public.decide_count_zero(store_id,cs,p2,'remove',payload)->>'choice'='keep';
 reset role;
 assert (select jsonb_array_length(snapshot->'zones')=1 and jsonb_array_length(snapshot->'removed_zones')=1 from public.inventory_count_sessions where id=cs);
end $$;
rollback;
