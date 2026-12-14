do $migration$
declare
 src text:=pg_get_functiondef('public.set_baihuayuan_record_state(uuid,text,uuid,text,text)'::regprocedure);
 marker text:='if p_state=''REMOVE_PENDING_TRANSFER'' and p_entity_type=''TRANSFER'' then';
begin
 if position(marker in src)=0 then raise exception 'missing transfer guard'; end if;
 if position('REMOVE_PENDING_WASTE' in src)=0 then
 execute replace(src,marker,$add$if p_state='REMOVE_PENDING_WASTE' and p_entity_type='WASTE' then
    perform 1 from private.waste_records w
    where w.id=p_entity_id and w.store_id=p_store_id and w.organization_id=v_org and w.requires_review
      and (private.baihuayuan_can_confirm_backoffice(p_store_id)
        or (w.created_by=auth.uid() and private.has_active_store_role(p_store_id)))
    for update;
    if not found or exists(select from private.waste_reviews where waste_id=p_entity_id) then
      raise exception 'WASTE_NOT_REMOVABLE' using errcode='42501';
    end if;
    if exists(select from private.baihuayuan_record_flags where entity_type='WASTE' and entity_id=p_entity_id and state='REMOVED') then
      return jsonb_build_object('entity_id',p_entity_id,'state','REMOVED');
    end if;
    if exists(select from private.baihuayuan_record_flags where entity_type='WASTE' and entity_id=p_entity_id and state<>'LIVE') then
      raise exception 'WASTE_NOT_REMOVABLE' using errcode='42501';
    end if;
    p_state:='REMOVED';
  els$add$||marker);
 end if;
 src:=pg_get_functiondef('private.expiry_waste_workspace(uuid,date,date)'::regprocedure);
 marker:='''review_status'',case when w.requires_review';
 if position(marker in src)=0 then raise exception 'unexpected waste workspace'; end if;
 if position('can_remove_pending_waste' in src)=0 then
 execute replace(src,marker,$add$
   'record_state',coalesce((select f.state from private.baihuayuan_record_flags f where f.entity_type='WASTE' and f.entity_id=w.id and f.organization_id=w.organization_id),'LIVE'),
   'can_remove_pending_waste',s.name in ('BeApe','Gras') and (w.created_by=auth.uid() or private.baihuayuan_can_confirm_backoffice(p_store_id))
      and not exists(select from public.store_memberships sm where sm.store_id=p_store_id and sm.user_id=auth.uid() and sm.is_active and sm.access_mode='VIEW'),
   $add$||marker);
 end if;
end $migration$;

create or replace function private.guard_removed_waste_review() returns trigger
language plpgsql security definer set search_path='' as $fn$
begin
 perform 1 from private.waste_records where id=new.waste_id for update;
 if exists(select from private.baihuayuan_record_flags where entity_type='WASTE' and entity_id=new.waste_id and state='REMOVED') then
   raise exception 'WASTE_ALREADY_REMOVED';
 end if;
 return new;
end $fn$;
revoke all on function private.guard_removed_waste_review() from public,anon,authenticated;
drop trigger if exists guard_removed_waste_review on private.waste_reviews;
create trigger guard_removed_waste_review before insert on private.waste_reviews for each row execute function private.guard_removed_waste_review();