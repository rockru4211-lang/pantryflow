-- A CP purchase pack and a recipe master have different uniqueness rules.
-- Reuse exact store/name/base-unit identities. Never redirect an existing master.
do $patch$
declare d text:=pg_get_functiondef('public.create_purchase_catalog_item(uuid,jsonb,uuid)'::regprocedure);
begin
 if strpos(d,'-- reuse_cp_master_v1')>0 then return;end if;
 d:=replace(d,' master_id uuid;', ' master_id uuid; local_new boolean; peer_new boolean;');
 d:=replace(d,$old$ master_id:=(private.ingredient_operation(p_store_id,'ingredient.save',create_data,gen_random_uuid())->>'id')::uuid;$old$,
 $new$ -- reuse_cp_master_v1
 perform pg_advisory_xact_lock(hashtextextended('ingredient:'||p_store_id::text,0));
 select m.id into master_id from private.ingredient_masters m
 where m.store_id=p_store_id and lower(btrim(m.name))=lower(btrim(create_data->>'name'))
 and m.unit=private.recipe_unit(create_data->>'unit') for update;
 local_new:=master_id is null;
 if local_new then
  master_id:=(private.ingredient_operation(p_store_id,'ingredient.save',create_data,gen_random_uuid())->>'id')::uuid;
 end if;$new$);
 d:=replace(d,$old$  peer_master:=(private.ingredient_operation(peer_id,'ingredient.save',create_data,gen_random_uuid())->>'id')::uuid;
  peer_master:=private.shared_ingredient_id(peer_master);
  if peer_master<>root_id then$old$,
 $new$  perform pg_advisory_xact_lock(hashtextextended('ingredient:'||peer_id::text,0));
  select m.id into peer_master from private.ingredient_masters m
  where m.store_id=peer_id and lower(btrim(m.name))=lower(btrim(create_data->>'name'))
  and m.unit=private.recipe_unit(create_data->>'unit') for update;
  peer_new:=peer_master is null;
  if peer_new then
   peer_master:=(private.ingredient_operation(peer_id,'ingredient.save',create_data,gen_random_uuid())->>'id')::uuid;
  end if;
  peer_master:=private.shared_ingredient_id(peer_master);
  if local_new and not peer_new and peer_master<>root_id then
   insert into private.ingredient_code_links(ingredient_id,target_id,actor_id) values(root_id,peer_master,actor);
   root_id:=peer_master;
  elsif peer_new and peer_master<>root_id then$new$);
 if strpos(d,'local_new boolean')=0 or strpos(d,'local_new:=')=0 or strpos(d,'peer_new:=')=0
 then raise exception 'UNEXPECTED_CP_MASTER_DEFINITION';end if;
 execute d;
end $patch$;
