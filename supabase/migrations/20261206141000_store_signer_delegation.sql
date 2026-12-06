create table private.store_signers(
 store_id uuid references public.stores(id) on delete cascade,
 user_id uuid references auth.users(id) on delete cascade,
 granted_by uuid not null, granted_at timestamptz not null default now(),
 primary key(store_id,user_id)
);
alter table private.store_signers enable row level security;
revoke all on private.store_signers from public,anon,authenticated;
lock table private.beape_signers in share row exclusive mode;
insert into private.store_signers
select s.id,g.user_id,g.granted_by,g.granted_at
from private.beape_signers g cross join private.beape_onboarding_stores() s
where private.member_active(s.id,g.user_id) and private.can_edit_store(s.id,g.user_id)
and private.beape_onboarding_enabled(g.user_id);
revoke execute on function public.save_beape_signer(uuid,boolean,boolean,boolean,boolean,jsonb),public.beape_signer_setting(uuid) from public,anon,authenticated;

create function private.can_delegate_signer(sid uuid,target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.beape_onboarding_stores() s
 join public.stores st on st.id=s.id join public.organizations o on o.id=st.organization_id
 where s.id=sid and auth.uid() is not null and (
 (o.owner_user_id=auth.uid() and exists(select 1 from private.beape_onboarding_stores() a where private.member_active(a.id,auth.uid())))
 or (target<>auth.uid() and private.member_active(s.id,auth.uid()) and private.can_manage_business(s.id,auth.uid()))
 ))
$$;
revoke all on function private.can_delegate_signer(uuid,uuid) from public,anon,authenticated;

create function public.store_signer_settings(p_user_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'enabled',g.user_id is not null) order by s.name),'[]'::jsonb)
 from private.beape_onboarding_stores() s
 left join private.store_signers g on g.store_id=s.id and g.user_id=p_user_id
 where private.can_delegate_signer(s.id,p_user_id)
$$;

create function public.save_store_signers(p_user_id uuid,p_changes jsonb,p_open boolean,p_old_open boolean,p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c record; prev boolean; result jsonb:='{"saved":true}';
begin
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 2 then raise exception 'INVALID_ACCESS'; end if;
 perform pg_advisory_xact_lock(hashtextextended('signer'||p_user_id::text,0));
 if p_settings is not null or p_open is distinct from p_old_open then
 result:=public.save_beape_onboarding_grant(p_user_id,p_open,p_old_open,p_settings);
 end if;
 for c in select * from jsonb_to_recordset(p_changes) as x(id uuid,prior boolean,enabled boolean) loop
 if not private.can_delegate_signer(c.id,p_user_id) or c.enabled is null or c.prior is null then raise exception 'APP_FORBIDDEN' using errcode='42501'; end if;
 prev:=exists(select 1 from private.store_signers where store_id=c.id and user_id=p_user_id);
 if prev=c.enabled then continue; end if;
 if prev<>c.prior then raise exception 'REVISION_CONFLICT'; end if;
 if c.enabled then
 if not coalesce(private.member_active(c.id,p_user_id) and private.can_edit_store(c.id,p_user_id) and private.beape_onboarding_enabled(p_user_id),false) then raise exception 'ONBOARDING_EDIT_REQUIRED'; end if;
 insert into private.store_signers(store_id,user_id,granted_by) values(c.id,p_user_id,auth.uid());
 else delete from private.store_signers where store_id=c.id and user_id=p_user_id;
 end if;
 insert into public.audit_logs(organization_id,store_id,user_id,entity_type,entity_id,action,old_value,new_value)
 select organization_id,id,auth.uid(),'partner',p_user_id::text,'EMPLOYER_SIGNING_UPDATED',jsonb_build_object('enabled',prev),jsonb_build_object('enabled',c.enabled) from public.stores where id=c.id;
 end loop;
 return result;
end $$;
revoke all on function public.store_signer_settings(uuid),public.save_store_signers(uuid,jsonb,boolean,boolean,jsonb) from public,anon;
grant execute on function public.store_signer_settings(uuid),public.save_store_signers(uuid,jsonb,boolean,boolean,jsonb) to authenticated;
create or replace function public.get_beape_onboarding_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  with active_memberships as (
    select s.name, coalesce(a.can_receive, false) as can_receive, o.owner_user_id
    from private.beape_onboarding_stores() s
    join public.store_memberships m on m.store_id = s.id and m.user_id = auth.uid()
    join public.organizations o on o.id = m.organization_id
    left join private.beape_onboarding_access a on a.store_id = s.id and a.user_id = auth.uid()
    where private.member_active(s.id, auth.uid())
  )
  select jsonb_build_object(
    'signers', coalesce((select jsonb_agg(jsonb_build_object('store',s.name,'user',m.user_id,'name',m.display_name,'login',m.login_identifier,'grantedAt',g.granted_at) order by m.display_name)
      from private.store_signers g join public.store_memberships m on m.user_id=g.user_id and m.store_id=g.store_id
      join private.beape_onboarding_stores() s on s.id=m.store_id
      where private.member_active(s.id,m.user_id) and private.can_edit_store(s.id,m.user_id) and private.beape_onboarding_enabled(m.user_id)
      and nullif(btrim(m.display_name),'') is not null
      and (m.user_id=auth.uid() or (exists(select 1 from active_memberships) and private.beape_onboarding_enabled(auth.uid())))), '[]'::jsonb),
    'open_stores', case when exists (select 1 from active_memberships)
      and private.beape_onboarding_enabled(auth.uid()) then (
        select coalesce(jsonb_agg(s.name order by s.name), '[]'::jsonb) from private.beape_onboarding_stores() s
      ) else '[]'::jsonb end,
    'receive_stores', coalesce(jsonb_agg(name order by name) filter (where can_receive), '[]'::jsonb),
    'is_owner', coalesce(bool_or(owner_user_id = auth.uid()), false)
  ) from active_memberships
$$;

