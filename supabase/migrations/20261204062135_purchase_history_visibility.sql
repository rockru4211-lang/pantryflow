create table private.purchase_history_hidden (
 store_id uuid not null references public.stores(id),
 ingredient_id uuid not null references private.ingredient_masters(id) on delete cascade,
 primary key (store_id,ingredient_id)
);
alter table private.purchase_history_hidden enable row level security;
revoke all on private.purchase_history_hidden from public,anon,authenticated;

create function public.purchase_history_visibility(p_store_id uuid,p_ingredient_id uuid default null,p_hidden boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.recipe_allowed(p_store_id) or not private.office_data_access(p_store_id)
  or not exists(select 1 from public.stores s where s.id=p_store_id and s.is_active and s.name in ('BeApe','Gras')
     and exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=s.organization_id))
 then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 if p_ingredient_id is not null then
  if not private.recipe_allowed(p_store_id,true) or private.store_access_mode(p_store_id) is distinct from 'EDIT'
   or p_hidden is null or not exists(select 1 from private.ingredient_masters m where m.id=p_ingredient_id and m.store_id=p_store_id)
  then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
  if p_hidden then
   insert into private.purchase_history_hidden values(p_store_id,p_ingredient_id) on conflict do nothing;
  else
   delete from private.purchase_history_hidden where store_id=p_store_id and ingredient_id=p_ingredient_id;
  end if;
 end if;
 return (select coalesce(jsonb_agg(ingredient_id order by ingredient_id),'[]'::jsonb)
   from private.purchase_history_hidden where store_id=p_store_id);
end $$;
revoke all on function public.purchase_history_visibility(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.purchase_history_visibility(uuid,uuid,boolean) to authenticated;
