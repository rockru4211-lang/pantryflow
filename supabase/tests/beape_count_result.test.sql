begin;
select '1..1';
create function pg_temp.check_result_fixture(historical boolean) returns void language plpgsql as $test$
declare
  manager uuid := gen_random_uuid();
  employee uuid := gen_random_uuid();
  org uuid;
  store uuid;
  zone uuid := gen_random_uuid();
  product uuid := gen_random_uuid();
  sid uuid := gen_random_uuid();
  later uuid := gen_random_uuid();
  result jsonb;
  completion timestamptz;
  snapshot jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at,created_at,updated_at)
    select id,id||'@count-reopen.invalid',now(),now(),now() from unnest(array[manager,employee]) id;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.owner_setup();
  result := public.owner_setup('business','{"organization_name":"Count reopen fixture","business_type":"SINGLE_RESTAURANT","store_mode":"MULTI"}',0);
  result := public.owner_setup('store',result->'draft'||jsonb_build_object('store_name','BeApe','store_code','RS'||substr(manager::text,1,8)),(result->>'revision')::int);
  result := public.owner_setup('identity',result->'draft'||'{"work_role":"OWNER"}',(result->>'revision')::int);
  result := public.owner_setup('complete',result->'draft',(result->>'revision')::int);
  org := (result->>'organization_id')::uuid;
  store := (result->>'store_id')::uuid;
  insert into public.organization_members(organization_id,user_id,role) values(org,employee,'STAFF');
  insert into public.staff_identities(organization_id,user_id,display_name,created_by) values(org,employee,'Count clerk',manager);
  insert into public.store_memberships(store_id,organization_id,user_id,login_identifier,role,work_role,assigned_by)
    values(store,org,employee,'fixture-staff','STAFF','STAFF',manager);
  insert into public.products(id,organization_id,product_code,name,category,base_unit,count_unit)
    values(product,org,'REOPEN-FIXTURE','Fixture milk','乳製品','瓶','瓶');
  insert into public.count_zones(id,organization_id,store_id,name) values(zone,org,store,'Fixture fridge');
  insert into public.zone_products(zone_id,product_id,count_unit) values(zone,product,'瓶');
  sid := public.start_pilot_count(store,null);
  result := public.get_count_finish_preview(sid);
  perform public.finish_pilot_count(sid,result->>'revision',true);
  perform set_config('request.jwt.claim.sub',employee::text,true);
  result:=public.beape_count_result(sid,'read');
  assert jsonb_array_length(result->'missing')=1;
  if historical then
  -- An older pending count can record a reason without rewriting either count.
  insert into public.inventory_count_sessions(id,organization_id,store_id,started_by,status,snapshot,started_at)
    select later,org,store,manager,'IN_PROGRESS',s.snapshot,clock_timestamp() from public.inventory_count_sessions s where id=sid;
  result:=public.beape_count_result(sid,'waiting',product,zone);
  assert (result->>'editable')::boolean;
  assert jsonb_array_length(result->'waiting')=1 and jsonb_array_length(result->'missing')=1;
  assert exists(select 1 from public.inventory_count_sessions where id=later and status='IN_PROGRESS');
  result:=public.beape_count_result(sid,'remove',product,zone);
  assert jsonb_array_length(result->'removed')=1;
  else
  result:=public.beape_count_result(sid,'waiting',product,zone);
  assert jsonb_array_length(result->'missing')=0 and (result->'rows'->0->>'quantity')::numeric=0;
  result:=public.beape_count_result(sid,'waiting',product,zone);
  assert jsonb_array_length(result->'waiting')=1;
  result:=public.beape_count_result(sid,'remove',product,zone);
  assert jsonb_array_length(result->'rows')=1 and jsonb_array_length(result->'removed')=1;
  end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.beape_count_result(sid,'remove',product,zone);
    raise exception 'cross-store edit accepted';
  exception when insufficient_privilege then null; end;
end $test$;
select pg_temp.check_result_fixture(false);
select pg_temp.check_result_fixture(true);
rollback;
