create or replace function public.edit_beape_count_details(p_session uuid,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.inventory_count_sessions; change jsonb; row_before private.count_result_entries;
 qty numeric; new_unit text;
begin
 select * into s from public.inventory_count_sessions where id=p_session;
 if auth.uid() is null or s.id is null or not coalesce(private.has_active_store_role(s.store_id,null)
   and private.can_count_inline(s.store_id) and private.can_edit_store(s.store_id,auth.uid()) and private.feature_scope(s.store_id),false)
 then raise exception 'STORE_MEMBERSHIP_REQUIRED' using errcode='42501';end if;
 perform private.assert_store_editable(s.store_id);
 perform 1 from public.stores where id=s.store_id for update;
 select * into strict s from public.inventory_count_sessions where id=p_session for update;
 if s.status<>'REVIEWING' then raise exception 'COUNT_RESULT_LOCKED';end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)=0 then raise exception 'INVALID_COUNT_EDIT';end if;
 if exists(select 1 from jsonb_array_elements(p_changes) c group by coalesce(c->>'id',(c->>'zone')||':'||(c->>'product')) having count(*)>1) then raise exception 'INVALID_COUNT_EDIT';end if;
 for change in select value from jsonb_array_elements(p_changes) loop
  if jsonb_typeof(change->'quantity') is distinct from 'number' or jsonb_typeof(change->'unit') is distinct from 'string' then raise exception 'INVALID_COUNT_EDIT';end if;
  qty:=(change->>'quantity')::numeric; new_unit:=trim(change->>'unit');
  if change->>'id' is null then
   if qty<0 or length(new_unit) not between 1 and 64 then raise exception 'INVALID_COUNT_EDIT';end if;
   delete from private.count_unobserved u
   where u.session_id=s.id and u.product_id=(change->>'product')::uuid and u.zone_id=(change->>'zone')::uuid
   and not exists(select 1 from private.current_count_entries e where e.session_id=s.id and e.product_id=u.product_id and e.zone_id=u.zone_id and e.entry_type='INITIAL_COUNT');
   if not found then raise exception 'COUNT_EDIT_CHANGED';end if;
   insert into public.count_entries(organization_id,session_id,zone_id,product_id,quantity,unit,entered_by,entry_type,note)
   values(s.organization_id,s.id,(change->>'zone')::uuid,(change->>'product')::uuid,qty,new_unit,auth.uid(),'INITIAL_COUNT','補盤');
   insert into public.audit_logs(organization_id,store_id,user_id,entity_type,entity_id,action,old_value,new_value)
   values(s.organization_id,s.store_id,auth.uid(),'count_result',s.id::text,'edit_detail','{"missing":true}'::jsonb,change);
   continue;
  end if;
  select * into row_before from private.count_result_entries where id=(change->>'id')::uuid and session_id=s.id and entry_type='INITIAL_COUNT';
  if not found or row_before.revision is distinct from (change->>'revision')::bigint then raise exception 'COUNT_EDIT_CHANGED';end if;
  if qty<0 or length(new_unit)=0 or (length(new_unit)>64 and new_unit<>row_before.unit) then raise exception 'INVALID_COUNT_EDIT';end if;
  if (qty,new_unit)=(row_before.quantity,row_before.unit) then continue;end if;
  insert into private.count_detail_edits(entry_id,quantity,unit,revision) values(row_before.id,qty,new_unit,row_before.revision+1)
   on conflict(entry_id) do update set quantity=excluded.quantity,unit=excluded.unit,revision=excluded.revision;
  insert into public.audit_logs(organization_id,store_id,user_id,entity_type,entity_id,action,old_value,new_value)
   values(s.organization_id,s.store_id,auth.uid(),'count_result',s.id::text,'edit_detail',jsonb_build_object('entry',row_before.id,'quantity',row_before.quantity,'unit',row_before.unit),change);
 end loop;
 return public.beape_count_result(s.id,'read');
end $$;
revoke all on function public.edit_beape_count_details(uuid,jsonb) from public,anon;
grant execute on function public.edit_beape_count_details(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
