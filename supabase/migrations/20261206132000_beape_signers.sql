create table private.beape_signers(
 user_id uuid primary key references auth.users(id) on delete cascade,
 granted_at timestamptz not null default now(), granted_by uuid not null
);
alter table private.beape_signers enable row level security;
revoke all on private.beape_signers from public,anon,authenticated;

create function public.beape_signer_setting(p_user_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.beape_signers where user_id=p_user_id)
 where exists(select 1 from private.beape_onboarding_stores() s
 join public.stores st on st.id=s.id join public.organizations o on o.id=st.organization_id
 where o.owner_user_id=auth.uid() and private.member_active(s.id,auth.uid())
 and (private.member_active(s.id,p_user_id) or exists(select 1 from private.beape_signers where user_id=p_user_id)))
$$;
create function public.save_beape_signer(p_user_id uuid,p_sign boolean,p_prior boolean,p_open boolean,p_old_open boolean,p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prev boolean; result jsonb:='{"saved":true}'; sid uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('signer'||p_user_id::text,0));
 prev:=public.beape_signer_setting(p_user_id);
 if prev is null or p_sign is null then raise exception 'APP_FORBIDDEN' using errcode='42501'; end if;
 if prev is distinct from p_prior and prev is distinct from p_sign then raise exception 'REVISION_CONFLICT'; end if;
 if p_settings is not null or p_open is distinct from p_old_open then
 result:=public.save_beape_onboarding_grant(p_user_id,p_open,p_old_open,p_settings);
 end if;
 if p_sign then
 if not exists(select 1 from private.beape_onboarding_stores() s where private.member_active(s.id,p_user_id) and private.can_manage_business(s.id,p_user_id)) then raise exception 'MANAGER_REQUIRED'; end if;
 insert into private.beape_signers(user_id,granted_by) values(p_user_id,auth.uid()) on conflict do nothing;
 else delete from private.beape_signers where user_id=p_user_id;
 end if;
 select id into sid from private.beape_onboarding_stores() where private.member_active(id,auth.uid()) order by id limit 1;
 if prev is distinct from p_sign then
 insert into public.audit_logs(organization_id,store_id,user_id,entity_type,entity_id,action,old_value,new_value)
 select organization_id,id,auth.uid(),'partner',p_user_id::text,'EMPLOYER_SIGNING_UPDATED',jsonb_build_object('enabled',prev),jsonb_build_object('enabled',p_sign) from public.stores where id=sid;
 end if;
 return result;
end $$;
revoke all on function public.beape_signer_setting(uuid),public.save_beape_signer(uuid,boolean,boolean,boolean,boolean,jsonb) from public,anon;
grant execute on function public.beape_signer_setting(uuid),public.save_beape_signer(uuid,boolean,boolean,boolean,boolean,jsonb) to authenticated;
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
      from private.beape_signers g join public.store_memberships m on m.user_id=g.user_id
      join private.beape_onboarding_stores() s on s.id=m.store_id
      where private.member_active(s.id,m.user_id) and private.can_manage_business(s.id,m.user_id)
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

