-- Share the guarded reversal implementation privately with the atomic amendment below.
-- The existing public reopen RPC keeps its original manager-only contract.
do $do$
declare src text:=pg_get_functiondef('public.reopen_pilot_count_session(uuid,timestamptz)'::regprocedure);
begin
 if strpos(src,'coalesce(private.app_role(s.store_id), '''') not in (''SUPERVISOR'', ''OWNER'')')=0 then raise exception 'Unexpected reopen contract';end if;
 execute replace(replace(src,'public.reopen_pilot_count_session(', 'private.reopen_for_result_amendment('),
  'coalesce(private.app_role(s.store_id), '''') not in (''SUPERVISOR'', ''OWNER'')','not private.can_count_inline(s.store_id)');
end $do$;
revoke all on function private.reopen_for_result_amendment(uuid,timestamptz) from public,anon,authenticated;

create function public.beape_count_result(p_session uuid,p_action text default 'read',p_product uuid default null,p_zone uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.inventory_count_sessions; raw jsonb; missing jsonb; notes jsonb; removed jsonb; fresh jsonb;
 item jsonb; prior timestamptz; can_edit boolean; missing_target boolean;
begin
 select * into s from public.inventory_count_sessions where id=p_session;
 if auth.uid() is null or s.id is null or not private.has_active_store_role(s.store_id,null) or not private.feature_scope(s.store_id)
 then raise exception 'STORE_MEMBERSHIP_REQUIRED' using errcode='42501';end if;
 if p_action<>'read' then
  perform private.assert_store_editable(s.store_id);
  perform 1 from public.stores where id=s.store_id for update;
  select * into strict s from public.inventory_count_sessions where id=p_session for update;
 end if;
 can_edit:=s.status='REVIEWING' and private.can_count_inline(s.store_id) and private.can_edit_store(s.store_id,auth.uid())
  and not exists(select 1 from public.inventory_count_sessions n where n.store_id=s.store_id and n.id<>s.id and n.started_at>=s.started_at);
 if p_action<>'read' then
  if not can_edit then raise exception 'COUNT_RESULT_LOCKED';end if;
  select x into item from jsonb_array_elements(s.snapshot->'zones')x where x->>'product_id'=p_product::text and x->>'zone_id'=p_zone::text limit 1;
  if item is null or p_action not in ('remove','waiting') then raise exception 'INVALID_COUNT_ITEM';end if;
  select exists(select 1 from private.count_unobserved u where u.session_id=s.id and u.product_id=p_product and u.zone_id=p_zone) into missing_target;
  if not missing_target and not exists(select 1 from private.current_count_entries e where e.session_id=s.id and e.product_id=p_product and e.zone_id=p_zone and e.quantity=0) then raise exception 'COUNT_CHANGED';end if;
  if p_action='remove' then
   if exists(select 1 from private.current_count_entries e where e.session_id=s.id and e.product_id=p_product and e.quantity<>0) then raise exception 'COUNT_HAS_STOCK';end if;
   insert into private.count_field_removed(store_id,product_id,removed_by) values(s.store_id,p_product,auth.uid()) on conflict do nothing;
  elsif missing_target then
   perform pg_advisory_xact_lock(hashtextextended('stock:'||s.store_id::text||p_product::text,0));
   if exists(select 1 from private.stock_positions where store_id=s.store_id and product_id=p_product and updated_at>s.completed_at) then raise exception 'COUNT_STOCK_CHANGED';end if;
   perform private.reopen_for_result_amendment(s.id,s.completed_at);
   insert into public.count_drafts(organization_id,session_id,zone_id,product_id,quantity,unit,entered_by,note)
   values(s.organization_id,s.id,p_zone,p_product,0,item->>'unit',auth.uid(),'待進貨')
   on conflict(session_id,zone_id,product_id) do update set quantity=0,observation_state='COUNTED',note=concat_ws(' · ',nullif(count_drafts.note,''),'待進貨'),entered_by=auth.uid(),updated_at=clock_timestamp();
   perform private.finish_count(s.id,private.count_store_revision(s.store_id),true);
  end if;
  if not exists(select 1 from public.audit_logs a where a.entity_type='count_result' and a.entity_id=s.id::text and a.action=p_action and a.new_value->>'product'=p_product::text and a.new_value->>'zone'=p_zone::text) then
   insert into public.audit_logs(organization_id,store_id,user_id,entity_type,entity_id,action,new_value)
   values(s.organization_id,s.store_id,auth.uid(),'count_result',s.id::text,p_action,jsonb_build_object('product',p_product,'zone',p_zone));
  end if;
 end if;
 raw:=public.get_pilot_count_results(s.id);
 missing:=private.count_finish_preview(s.id)->'missing';
 select max(completed_at) into prior from public.inventory_count_sessions where store_id=s.store_id and id<>s.id and completed_at<=s.started_at;
 select coalesce(jsonb_agg(distinct ids.id),'[]') into fresh from public.audit_logs a
 cross join lateral jsonb_array_elements_text(a.new_value->'ids')ids(id)
 where a.store_id=s.store_id and a.action='receipt.count-add' and a.created_at>coalesce(prior,'-infinity') and a.created_at<=s.completed_at
 and exists(select 1 from jsonb_array_elements(s.snapshot->'zones')x where x->>'product_id'=ids.id);
 -- Include received items newly present in this count compared with the prior submitted form.
 if prior is not null then
  select coalesce(jsonb_agg(distinct id),'[]') into fresh from (
   select jsonb_array_elements_text(fresh) id
   union
   select x->>'product_id' from jsonb_array_elements(s.snapshot->'zones')x
   where not exists(select 1 from public.inventory_count_sessions older
    cross join lateral jsonb_array_elements(coalesce(older.snapshot->'zones','[]')||coalesce(older.snapshot->'removed_zones','[]')) y
    where older.store_id=s.store_id and older.completed_at=prior and y->>'product_id'=x->>'product_id')
   and exists(select 1 from public.goods_receipts g join public.receipt_lines l on l.receipt_id=g.id
    join public.receipt_upload_batches b on b.id=g.source_batch_id
    where g.store_id=s.store_id and b.store_id=s.store_id and b.status='COMPLETED' and l.quantity>0
    and l.product_id=(x->>'product_id')::uuid and g.receipt_date<=(s.completed_at at time zone 'Asia/Taipei')::date
    and coalesce(l.human_correction->>'handling','NORMAL')='NORMAL'
    and not exists(select 1 from private.receipt_duplicate_links d where d.batch_id=b.id)
    and not exists(select 1 from private.baihuayuan_record_flags f where f.store_id=s.store_id and f.entity_type='RECEIPT_BATCH' and f.entity_id=b.id and f.state<>'LIVE'))
  ) classified;
 end if;
 select coalesce(jsonb_agg(new_value),'[]') into notes from public.audit_logs where entity_type='count_result' and entity_id=s.id::text and action='waiting';
 select coalesce(jsonb_agg(distinct new_value->>'product'),'[]') into removed from public.audit_logs where entity_type='count_result' and entity_id=s.id::text and action='remove';
 return jsonb_build_object('rows',raw,'missing',missing,'fresh',fresh,'waiting',notes,'removed',removed,'editable',can_edit);
end $$;
revoke all on function public.beape_count_result(uuid,text,uuid,uuid) from public,anon;
grant execute on function public.beape_count_result(uuid,text,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
