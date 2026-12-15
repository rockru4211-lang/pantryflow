-- Exercise the normal receipt save and count assignment in an isolated tenant.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid();
  staff_id uuid:=gen_random_uuid();
  org uuid:=gen_random_uuid();
  beape uuid:=gen_random_uuid();
  gras uuid:=gen_random_uuid();
  vendor uuid:=gen_random_uuid();
  zone uuid:=gen_random_uuid();
  beape_batch uuid:=gen_random_uuid();
  gras_batch uuid:=gen_random_uuid();
  beape_run uuid:=gen_random_uuid();
  gras_run uuid:=gen_random_uuid();
  known_product uuid:=gen_random_uuid();
  known_ingredient uuid:=gen_random_uuid();
  request_id uuid:=gen_random_uuid();
  item record;
  entry jsonb;
  data jsonb;
  saved jsonb;
  pending jsonb;
  new_id uuid;
  new_product uuid;
  new_code text;
begin
  assert not has_function_privilege('authenticated','private.receipt_entry_ingredient(uuid,uuid,uuid,jsonb,text,uuid,text)','execute');
  insert into auth.users(id,email,email_confirmed_at,created_at,updated_at)
  select id,id||'@receipt-new-ingredient.invalid',now(),now(),now() from unnest(array[owner_id,staff_id]) id;
  insert into public.profiles(id,display_name)
  select id,'新品隔離測試' from unnest(array[owner_id,staff_id]) id on conflict(id) do nothing;
  insert into public.organizations(id,name,business_type,store_mode)
  values(org,'新品隔離測試','SINGLE_RESTAURANT','MULTI');
  insert into public.stores(id,organization_id,name,store_code,created_by) values
  (beape,org,'BeApe','RI'||substr(beape::text,1,8),owner_id),
  (gras,org,'Gras','RI'||substr(gras::text,1,8),owner_id);
  insert into public.organization_members(organization_id,user_id,role,is_owner,can_manage_business)
  values(org,owner_id,'OWNER',true,true),(org,staff_id,'STAFF',false,false);
  insert into public.staff_identities(organization_id,user_id,display_name,created_by)
  select org,id,'新品隔離測試',owner_id from unnest(array[owner_id,staff_id]) id;
  insert into public.store_memberships(store_id,organization_id,user_id,login_identifier,role,work_role,assigned_by,can_manage_business)
  values(beape,org,owner_id,'ri-owner','OWNER','OWNER',owner_id,true),
        (gras,org,owner_id,'ri-owner-g','OWNER','OWNER',owner_id,true),
        (beape,org,staff_id,'ri-staff','STAFF','STAFF',owner_id,false);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  assert not has_function_privilege('authenticated','private.receipt_bindings_by_name(uuid,text)','execute');
  assert not has_function_privilege('anon','private.receipt_bindings_by_name(uuid,text)','execute');
  insert into private.ingredient_masters(id,store_id,name,unit) values(known_ingredient,beape,'限定測試','g');
  insert into private.ingredient_masters(store_id,name,unit) values(gras,'限定測試','g') returning id into new_id;
  insert into private.ingredient_code_links(ingredient_id,target_id,actor_id) values(new_id,known_ingredient,owner_id);
  insert into private.receipt_ingredient_bindings(store_id,supplier,name,unit,specification,ingredient_id,updated_by)
  values(gras,'測試商','測試甲','克','',new_id,owner_id),(gras,'測試商','測試乙','克','',new_id,owner_id);
  assert (select count(*)=1 and bool_and(ingredient_id=known_ingredient) from private.receipt_bindings_by_name(beape,'測試甲'));
  assert not exists(select * from private.shared_receipt_bindings(beape) where name='測試甲'
    except select * from private.receipt_bindings_by_name(beape,'測試甲'));
  assert not exists(select * from private.receipt_bindings_by_name(beape,'測試乙')
    except select * from private.shared_receipt_bindings(beape) where name='測試乙');
  insert into private.receipt_ingredient_bindings(store_id,supplier,name,unit,specification,ingredient_id,updated_by)
  values(beape,'測試商','測試甲','克','',known_ingredient,owner_id);
  assert not exists(select from private.receipt_bindings_by_name(beape,'測試甲'));
  perform set_config('request.jwt.claim.sub',staff_id::text,true);
  assert not exists(select from private.receipt_bindings_by_name(beape,'測試乙'));
end $test$;
rollback;
