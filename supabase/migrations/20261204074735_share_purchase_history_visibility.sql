-- History visibility follows verified shared ingredient identities within an organization.
create function private.purchase_history_scope(p_store_id uuid)
returns table(id uuid, organization_id uuid)
language sql stable set search_path='' as $$
 select peer.id,peer.organization_id
 from public.stores local
 join public.stores peer on peer.organization_id=local.organization_id
 where local.id=p_store_id and local.is_active and local.name in ('BeApe','Gras')
  and peer.is_active and peer.name in ('BeApe','Gras')
  and exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=local.organization_id)
$$;
revoke all on function private.purchase_history_scope(uuid) from public,anon,authenticated;

create or replace function public.purchase_history_visibility(p_store_id uuid,p_ingredient_id uuid default null,p_hidden boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; shared_id uuid;
begin
 if auth.uid() is null or not private.recipe_allowed(p_store_id) or not private.office_data_access(p_store_id)
 then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 select s.organization_id into org from private.purchase_history_scope(p_store_id) s where s.id=p_store_id;
 if org is null then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 if p_ingredient_id is not null then
  if not private.recipe_allowed(p_store_id,true) or private.store_access_mode(p_store_id) is distinct from 'EDIT'
   or p_hidden is null or not exists(select 1 from private.ingredient_masters m where m.id=p_ingredient_id and m.store_id=p_store_id)
  then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended('purchase-history:'||org::text,0));
  if p_hidden then
   insert into private.purchase_history_hidden values(p_store_id,p_ingredient_id) on conflict do nothing;
  else
   shared_id:=private.shared_ingredient_id(p_ingredient_id);
   delete from private.purchase_history_hidden h using private.purchase_history_scope(p_store_id) s
   where h.store_id=s.id and private.shared_ingredient_id(h.ingredient_id)=shared_id;
  end if;
 end if;
 return (
  with hidden as materialized (
   select distinct private.shared_ingredient_id(h.ingredient_id) identity
   from private.purchase_history_hidden h join private.purchase_history_scope(p_store_id) s on s.id=h.store_id
  )
  select coalesce(jsonb_agg(m.id order by m.id),'[]'::jsonb)
  from private.ingredient_masters m join hidden h on h.identity=private.shared_ingredient_id(m.id)
  where m.store_id=p_store_id
 );
end $$;

create or replace function public.remove_purchase_history_items(p_store_id uuid,p_ingredient_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 if coalesce(cardinality(p_ingredient_ids),0) not between 1 and 5000 then
  raise exception 'INVALID_HISTORY_SELECTION' using errcode='22023';
 end if;
 if auth.uid() is null or not private.recipe_allowed(p_store_id,true) or not private.office_data_access(p_store_id)
  or private.store_access_mode(p_store_id) is distinct from 'EDIT'
  or exists(select 1 from unnest(p_ingredient_ids) as selected(id) where not exists(
     select 1 from private.ingredient_masters m where m.id=selected.id and m.store_id=p_store_id))
 then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 select s.organization_id into org from private.purchase_history_scope(p_store_id) s where s.id=p_store_id;
 if org is null then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('purchase-history:'||org::text,0));
 insert into private.purchase_history_hidden(store_id,ingredient_id)
 select p_store_id,selected.id from unnest(p_ingredient_ids) as selected(id)
 on conflict do nothing;
 return public.purchase_history_visibility(p_store_id);
end $$;
