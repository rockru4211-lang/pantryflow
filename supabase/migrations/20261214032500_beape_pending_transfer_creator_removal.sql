CREATE OR REPLACE FUNCTION public.set_baihuayuan_record_state(p_store_id uuid, p_entity_type text, p_entity_id uuid, p_state text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_valid boolean:=false;
begin

 -- Store access is checked before cached results or business writes.
 if true then perform private.assert_store_editable(p_store_id);end if;

  if auth.uid() is null then raise exception 'APP_FORBIDDEN' using errcode='42501'; end if;

  select organization_id into v_org
  from public.stores
  where id=p_store_id and is_active and name in ('BeApe','Gras');

  if v_org is null then raise exception 'BAIHUAYUAN_STORE_REQUIRED' using errcode='42501'; end if;
  if p_state='REMOVE_PENDING_TRANSFER' and p_entity_type='TRANSFER' then
    perform 1 from private.store_movements m
    where m.id=p_entity_id and m.organization_id=v_org and m.kind='TRANSFER'
      and p_store_id in (m.from_store_id,m.to_store_id)
      and (private.baihuayuan_can_confirm_backoffice(p_store_id)
        or (m.created_by=auth.uid() and private.app_role(p_store_id) in ('STAFF','SUPERVISOR','LOGISTICS','OWNER')))
      and m.review_status='PENDING'
    for update;
    if not found then raise exception 'TRANSFER_NOT_REMOVABLE' using errcode='42501'; end if;
    if exists(select 1 from private.baihuayuan_record_flags where entity_type='TRANSFER'
      and entity_id=p_entity_id and state='REMOVED') then
      return jsonb_build_object('entity_id',p_entity_id,'state','REMOVED');
    end if;
    if exists(select 1 from private.baihuayuan_record_flags where entity_type='TRANSFER'
      and entity_id=p_entity_id and state<>'LIVE') then
      raise exception 'TRANSFER_NOT_REMOVABLE' using errcode='42501';
    end if;
    p_state:='REMOVED';
  elsif private.baihuayuan_can_confirm_backoffice(p_store_id) is not true then
    raise exception 'APP_FORBIDDEN' using errcode='42501';
  end if;
  if p_entity_type not in ('RECEIPT_BATCH','TRANSFER','WASTE') then raise exception 'INVALID_ENTITY_TYPE' using errcode='22023'; end if;
  if p_state not in ('LIVE','TEST','REMOVED') then raise exception 'INVALID_RECORD_STATE' using errcode='22023'; end if;
  if p_state='REMOVED' and btrim(coalesce(p_reason,''))='' then raise exception 'REMOVE_REASON_REQUIRED' using errcode='22023'; end if;

  if p_entity_type='RECEIPT_BATCH' then
    select exists(
      select 1 from public.receipt_upload_batches b
      where b.id=p_entity_id and b.store_id=p_store_id and b.organization_id=v_org
    ) into v_valid;
  elsif p_entity_type='TRANSFER' then
    select exists(
      select 1 from private.store_movements m
      where m.id=p_entity_id and m.organization_id=v_org
        and m.kind='TRANSFER' and p_store_id in (m.from_store_id,m.to_store_id)
    ) into v_valid;
  else
    select exists(
      select 1 from private.waste_records w
      where w.id=p_entity_id and w.organization_id=v_org and w.store_id=p_store_id
    ) into v_valid;
  end if;

  if not v_valid then raise exception 'RECORD_NOT_FOUND' using errcode='P0002'; end if;

  insert into private.baihuayuan_record_flags(
    organization_id,store_id,entity_type,entity_id,state,reason,updated_by,updated_at
  )
  values(v_org,p_store_id,p_entity_type,p_entity_id,p_state,nullif(btrim(coalesce(p_reason,'')),''),auth.uid(),now())
  on conflict(entity_type,entity_id) do update set
    state=excluded.state,
    reason=excluded.reason,
    updated_by=excluded.updated_by,
    updated_at=now();

  insert into public.audit_logs(
    organization_id,entity_type,entity_id,action,new_value,user_id,store_id
  )
  values(
    v_org,'baihuayuan_record_flag',p_entity_id::text,'BAIHUAYUAN_RECORD_STATE_CHANGED',
    jsonb_build_object('record_type',p_entity_type,'state',p_state,'reason',nullif(btrim(coalesce(p_reason,'')),'')),
    auth.uid(),p_store_id
  );

  return jsonb_build_object('entity_type',p_entity_type,'entity_id',p_entity_id,'state',p_state,'reason',nullif(btrim(coalesce(p_reason,'')),''));
end;
$function$
;
-- Recheck after the row lock so a stale review cannot confirm a removed transfer.
do $patch$
declare
  src text := pg_get_functiondef('private.confirm_store_transfer(uuid,jsonb)'::regprocedure);
  marker text := 'if v_move.review_status=''CONFIRMED'' then';
begin
  if position('TRANSFER_ALREADY_REMOVED' in src)=0 then
    if position(marker in src)=0 then raise exception 'unexpected transfer confirmation definition'; end if;
    execute replace(src,marker,$guard$if exists(select 1 from private.baihuayuan_record_flags f
      where f.entity_type='TRANSFER' and f.entity_id=v_move.id and f.state='REMOVED') then
      raise exception 'TRANSFER_ALREADY_REMOVED';
    end if;
    $guard$||marker);
  end if;
end $patch$;