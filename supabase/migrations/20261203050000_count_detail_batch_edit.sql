-- Corrections belong to a submitted count report. Preserve original evidence and
-- do not replay this count's stock movements against a later inventory period.
create table private.count_detail_edits (
 entry_id uuid primary key references public.count_entries(id),
 quantity numeric not null check(quantity >= 0),
 unit text not null check(length(trim(unit)) > 0),
 revision bigint not null default 1
);
alter table private.count_detail_edits enable row level security;
revoke all on private.count_detail_edits from public,anon,authenticated;

create view private.count_result_entries with (security_invoker=true) as
 select e.id,e.session_id,e.product_id,e.zone_id,e.entered_by,e.entered_at,e.entry_type,e.note,
 coalesce(d.quantity,e.quantity) as quantity,coalesce(d.unit,e.unit) as unit,coalesce(d.revision,0) as revision
 from private.current_count_entries e left join private.count_detail_edits d on d.entry_id=e.id;
revoke all on private.count_result_entries from public,anon,authenticated;

do $$
declare src text;
begin
 src:=pg_get_functiondef('public.get_pilot_count_results(uuid)'::regprocedure);
 if strpos(src,'from private.current_count_entries e')=0 or strpos(src,'''id'',e.id')=0 then raise exception 'Unexpected count report definition';end if;
 execute replace(replace(src,'from private.current_count_entries e','from private.count_result_entries e'),'''id'',e.id','''id'',e.id,''edit_revision'',e.revision');
 src:=pg_get_functiondef('public.beape_count_result(uuid,text,uuid,uuid)'::regprocedure);
 if strpos(src,'private.current_count_entries e where e.session_id=s.id')=0 then raise exception 'Unexpected count action definition';end if;
 execute replace(src,'private.current_count_entries e where e.session_id=s.id','private.count_result_entries e where e.session_id=s.id');
end $$;

create function public.edit_beape_count_details(p_session uuid,p_changes jsonb)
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
 if exists(select 1 from jsonb_array_elements(p_changes) c group by c->>'id' having count(*)>1) then raise exception 'INVALID_COUNT_EDIT';end if;
 for change in select value from jsonb_array_elements(p_changes) loop
  select * into row_before from private.count_result_entries where id=(change->>'id')::uuid and session_id=s.id and entry_type='INITIAL_COUNT';
  if not found or row_before.revision is distinct from (change->>'revision')::bigint or row_before.quantity<=0 then raise exception 'COUNT_EDIT_CHANGED';end if;
  if jsonb_typeof(change->'quantity') is distinct from 'number' or jsonb_typeof(change->'unit') is distinct from 'string' then raise exception 'INVALID_COUNT_EDIT';end if;
  qty:=(change->>'quantity')::numeric; new_unit:=trim(change->>'unit');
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
