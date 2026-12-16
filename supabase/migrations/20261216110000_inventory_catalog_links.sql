-- Explicit store-local choices. No updates to count sessions, product names or recipe aliases.
create table private.inventory_catalog_links (
 store_id uuid not null references public.stores(id),
 product_id uuid not null references public.products(id),
 organization_id uuid not null,
 source_row integer not null,
 revision integer not null default 1,
 actor_id uuid not null,
 updated_at timestamptz not null default now(),
 primary key(store_id,product_id),
 foreign key(organization_id,source_row) references private.purchase_catalog_baseline(organization_id,source_row)
);
alter table private.inventory_catalog_links enable row level security;
revoke all on private.inventory_catalog_links from public,anon,authenticated;

create function public.inventory_catalog_links(p_store_id uuid,p_change jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 org uuid; actor uuid:=auth.uid(); editable boolean; product uuid; target integer; req uuid;
 prior private.inventory_catalog_links; items jsonb;
begin
 select organization_id into org from public.stores where id=p_store_id and is_active;
 if org is null or actor is null or not coalesce(private.office_data_access(p_store_id)
  and private.store_access_mode(p_store_id) in ('VIEW','EDIT'),false) then raise insufficient_privilege; end if;
 editable:=coalesce(private.store_access_mode(p_store_id)='EDIT' and private.recipe_allowed(p_store_id,true),false);
 if p_change is not null then
  if not editable then raise insufficient_privilege; end if;
  product:=(p_change->>'product')::uuid;
  if not exists(select 1 from public.products p join public.zone_products zp on zp.product_id=p.id
   join public.count_zones z on z.id=zp.zone_id where z.store_id=p_store_id and z.is_active
   and p.id=product and p.is_active and p.organization_id=org) then raise exception 'PRODUCT_NOT_IN_STORE'; end if;
  perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
  select * into prior from private.inventory_catalog_links where store_id=p_store_id and product_id=product for update;
  if p_change ? 'item' then
   req:=(p_change->>'request')::uuid;
   perform public.create_purchase_catalog_item(p_store_id,p_change->'item',req);
   select (result->>'source_row')::integer into target from private.app_requests
    where store_id=p_store_id and request_id=req and actor_id=actor and action='purchase_catalog.create';
  else
   target:=(p_change->>'source')::integer;
  end if;
  if not exists(select 1 from private.purchase_catalog_baseline b where b.organization_id=org and b.source_row=target
    and not b.archived and b.removed_at is null and b.merged_into is null and b.catalog_code ~ '^CP-[0-9]+$'
    and (p_change ? 'item' or b.catalog_code=p_change->>'code')) then raise exception 'INVALID_CATALOG_LINK'; end if;
  if prior.source_row is distinct from target then
   if coalesce(prior.revision,0) is distinct from (p_change->>'revision')::integer then raise exception 'STALE_INVENTORY_LINK'; end if;
   insert into private.inventory_catalog_links(store_id,product_id,organization_id,source_row,actor_id)
   values(p_store_id,product,org,target,actor)
   on conflict(store_id,product_id) do update set source_row=excluded.source_row,actor_id=actor,
    revision=prior.revision+1,updated_at=now();
  end if;
 end if;
 items:=public.get_purchase_catalog_baseline(p_store_id);
 return jsonb_build_object('editable',editable,'items',coalesce(items,'[]'::jsonb),
  'links',coalesce((select jsonb_object_agg(product_id,jsonb_build_object('source',source_row,'revision',revision))
    from private.inventory_catalog_links where store_id=p_store_id),'{}'::jsonb),
  'peers',coalesce((select jsonb_agg(jsonb_build_object('name',p.name,'spec',p.specification,'source',l.source_row))
    from private.inventory_catalog_links l join public.products p on p.id=l.product_id
    where l.organization_id=org and l.store_id<>p_store_id and p.is_active and private.office_data_access(l.store_id)
     and private.store_access_mode(l.store_id) in ('VIEW','EDIT')),'[]'::jsonb));
end $$;
revoke all on function public.inventory_catalog_links(uuid,jsonb) from public,anon;
grant execute on function public.inventory_catalog_links(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
