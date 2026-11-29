begin;
select '1..1';
do $test$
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
  snapshot := jsonb_build_object('zones',jsonb_build_array(jsonb_build_object('zone_id',zone,'product_id',product,'unit','瓶')));
  insert into public.inventory_count_sessions(id,organization_id,store_id,started_by,status,snapshot)
    values(sid,org,store,manager,'IN_PROGRESS',snapshot);
  insert into public.count_zone_progress(organization_id,session_id,zone_id,status)
    values(org,sid,zone,'IN_PROGRESS');
  insert into private.stock_initialized(store_id,product_id,unit) values(store,product,'瓶');
  insert into private.stock_positions(store_id,product_id,zone_id,unit,quantity,state)
    values(store,product,zone,'瓶',8,'READY');
  insert into public.count_drafts(organization_id,session_id,zone_id,product_id,quantity,unit,entered_by,note)
    values(org,sid,zone,product,4,'瓶',manager,'Closing count');
  result := public.get_count_finish_preview(sid);
  perform public.finish_pilot_count(sid,result->>'revision');
  select completed_at into completion from public.inventory_count_sessions where id=sid;
  assert (select sum(quantity)=4 from private.stock_positions where store_id=store and product_id=product);

  perform set_config('request.jwt.claim.sub',employee::text,true);
  begin
    perform public.reopen_pilot_count_session(sid,completion);
    raise exception 'Employee could reopen count';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.confirm_pilot_count_session(sid);
  result := public.reopen_pilot_count_session(sid,completion);
  assert result->>'status'='IN_PROGRESS';
  assert (select sum(quantity)=8 from private.stock_positions where store_id=store and product_id=product);
  assert (select quantity=4 and note='Closing count' from public.count_drafts where session_id=sid and product_id=product);
  assert (select count(*)=1 from public.count_entries where session_id=sid);
  assert not exists(select 1 from private.current_count_entries where session_id=sid);
  assert public.reopen_pilot_count_session(sid,completion)->>'replayed'='true';

  update public.count_drafts set quantity=5 where session_id=sid;
  result := public.get_count_finish_preview(sid);
  perform public.finish_pilot_count(sid,result->>'revision');
  assert (select sum(quantity)=5 from private.stock_positions where store_id=store and product_id=product);
  assert (select quantity=5 from private.current_count_entries where session_id=sid);
  assert (select count(*)=2 from public.count_entries where session_id=sid);
  select completed_at into completion from public.inventory_count_sessions where id=sid;
  begin
    update private.stock_positions set quantity=6, revision=revision+1
      where store_id=store and product_id=product and quantity=5;
    begin
      perform public.reopen_pilot_count_session(sid,completion);
      raise exception 'Count reopened after stock changed';
    exception when sqlstate '22023' then assert sqlerrm='COUNT_STOCK_CHANGED';
    end;
    raise exception 'Rollback stock change fixture' using errcode='P0099';
  exception when sqlstate 'P0099' then null;
  end;
  insert into public.inventory_count_sessions(id,organization_id,store_id,started_by,status,snapshot,started_at)
    values(later,org,store,manager,'IN_PROGRESS',snapshot,clock_timestamp());
  begin
    perform public.reopen_pilot_count_session(sid,completion);
    raise exception 'Count reopened after another count began';
  exception when sqlstate '22023' then assert sqlerrm='COUNT_LATER_SESSION_EXISTS';
  end;
end;
$test$;
select 'ok 1 - reopen retains evidence, restores the previous stock and guards the next count';
rollback;
