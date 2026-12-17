-- Existing count exceptions remain the organization defaults. Local overrides are store-scoped.
create table private.catalog_count_local(
 store_id uuid references public.stores(id) not null,
 code text not null, included boolean, revision int not null default 1,
 updated_by uuid not null, updated_at timestamptz not null default now(),
 primary key(store_id,code)
);
alter table private.catalog_count_local enable row level security;
revoke all on private.catalog_count_local from public,anon,authenticated;

create function private.count_category_default(category text) returns boolean
language sql immutable set search_path='' as $$
 select trim(coalesce(category,'')) not in ('蔬果','蔬果類','水果','水果類','蔬菜','蔬菜類','設備維修','設備維修／保養','設備維修 / 保養','雜購')
$$;

create function private.catalog_count_policy(s uuid) returns table(
 src int,code text,shared boolean,local_value boolean,shared_rev int,local_rev int,by_category boolean,included boolean
) language sql stable set search_path='' as $$
 with suppliers as materialized (
  select sp.name,bool_and(private.count_category_default(d.supplier_category)) as eligible
  from public.suppliers sp join private.supplier_details d on d.supplier_id=sp.id
  join public.stores st on st.organization_id=sp.organization_id and st.id=s
  where sp.is_active group by sp.name
 ), rules as (
  select b.source_row::int src,h.catalog_code code,m.mode='納入盤點' shared,l.included local_value,
   coalesce(m.revision,0) shared_rev,coalesce(l.revision,0) local_rev,
   private.count_category_default(coalesce(h.display_category,h.category)) and coalesce(v.eligible,true) by_category
  from public.stores st join private.purchase_catalog_baseline b on b.organization_id=st.organization_id
  left join private.catalog_packs p on p.organization_id=b.organization_id and p.source_row=b.source_row
  join private.purchase_catalog_baseline h on h.organization_id=b.organization_id and h.source_row=coalesce(p.primary_row,b.source_row)
  left join suppliers v on v.name=h.supplier_name
  left join private.catalog_price_modes m on m.org_id=b.organization_id and m.scope='counts' and m.label=h.catalog_code
  left join private.catalog_count_local l on l.store_id=s and l.code=h.catalog_code
  where st.id=s and st.name in ('BeApe','Gras') and b.removed_at is null and b.merged_into is null
   and not b.archived and h.catalog_code ~ '^CP-[0-9]+$'
 )
 select *,coalesce(local_value,shared,by_category) from rules
$$;

create function private.decorate_count_policy(s uuid,items jsonb) returns jsonb
language sql stable set search_path='' as $$
 with rules as materialized(select * from private.catalog_count_policy(s))
 select coalesce(jsonb_agg(case when r.src is null then x else x||jsonb_build_object('count_rule',to_jsonb(r)) end order by n),items)
 from jsonb_array_elements(items) with ordinality a(x,n) left join rules r on r.src=(x->>'source_row')::int
$$;

-- Zone assignments, active products, previous snapshots and receipt records are never deleted.
create function private.count_exclusions(s uuid) returns table(product_id uuid)
language sql stable set search_path='' as $$
 with rules as materialized(select * from private.catalog_count_policy(s)),
 products as materialized (
  select distinct p.id,p.product_code,p.category,p.current_supplier_id,p.organization_id
  from public.count_zones z join public.zone_products zp on zp.zone_id=z.id join public.products p on p.id=zp.product_id
  join public.stores st on st.id=z.store_id and st.organization_id=p.organization_id
  where z.store_id=s and st.name in ('BeApe','Gras') and z.is_active and p.is_active
 ), fallback as (
  select p.id,min(r.src) src from products p
  left join private.ingredient_aliases a on a.store_id=s and a.source_key='p:'||p.id::text
  join private.purchase_catalog_baseline b on b.organization_id=p.organization_id
    and (b.catalog_code=p.product_code or b.catalog_ingredient_id=a.ingredient_id)
  join rules r on r.src=b.source_row group by p.id having count(distinct r.code)=1
 )
 select p.id from products p left join private.inventory_catalog_links l on l.store_id=s and l.product_id=p.id
 left join fallback f on f.id=p.id
 left join rules r on r.src=coalesce(l.source_row,f.src)
 left join private.supplier_details d on d.supplier_id=p.current_supplier_id
 where not coalesce(r.local_value,r.shared,coalesce(r.by_category,true) and private.count_category_default(p.category) and private.count_category_default(d.supplier_category))
$$;
revoke all on function private.count_category_default(text),private.catalog_count_policy(uuid),private.decorate_count_policy(uuid,jsonb),private.count_exclusions(uuid) from public,anon,authenticated;

create function public.save_catalog_count_rules(p_store_id uuid,p_local boolean,p_included boolean,p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; entry record; prev int; target text; current_mode text; local_old boolean;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id,true) and private.office_data_access(p_store_id)
  and private.store_access_mode(p_store_id)='EDIT',false) then raise insufficient_privilege;end if;
 select organization_id into org from public.stores where id=p_store_id and is_active and name in ('BeApe','Gras');
 if org is null then raise insufficient_privilege;end if;
 if p_local is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 3000
 then raise exception 'INVALID_RULES';end if;
 perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
 target:=case when p_included then '納入盤點' when not p_included then '排除盤點' end;
 for entry in select i.*,r.code valid from jsonb_to_recordset(p_items) i(code text,src int,revision int)
  left join private.catalog_count_policy(p_store_id) r on r.src=i.src and r.code=i.code order by i.code
 loop
  if entry.valid is null or entry.revision is null then raise exception 'INVALID_ITEM';end if;
  if p_local then
   select included,revision into local_old,prev from private.catalog_count_local where store_id=p_store_id and code=entry.code for update;
   if local_old is not distinct from p_included then continue;end if;
   if coalesce(prev,0)<>entry.revision then raise exception 'STALE_RULE' using errcode='40001';end if;
   insert into private.catalog_count_local(store_id,code,included,updated_by) values(p_store_id,entry.code,p_included,auth.uid())
   on conflict(store_id,code) do update set included=p_included,revision=prev+1,updated_by=auth.uid(),updated_at=now();
  else
   perform pg_advisory_xact_lock(hashtextextended(org::text||'counts'||entry.code,0));
   select mode,revision into current_mode,prev from private.catalog_price_modes where org_id=org and scope='counts' and label=entry.code for update;
   if current_mode is not distinct from target then continue;end if;
   if coalesce(prev,0)<>entry.revision then raise exception 'STALE_RULE' using errcode='40001';end if;
   insert into private.catalog_price_modes(org_id,scope,label,mode,updated_by) values(org,'counts',entry.code,target,auth.uid())
   on conflict(org_id,scope,label) do update set mode=target,revision=prev+1,updated_by=auth.uid(),updated_at=now();
  end if;
 end loop;
 return (select jsonb_agg(to_jsonb(r)) from private.catalog_count_policy(p_store_id) r);
end $$;
revoke all on function public.save_catalog_count_rules(uuid,boolean,boolean,jsonb) from public,anon;
grant execute on function public.save_catalog_count_rules(uuid,boolean,boolean,jsonb) to authenticated;

do $patch$
declare d text; anchor text; fn regprocedure;
begin
 d:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
 if strpos(d,'return private.decorate_purchase_packs(org,(')=0 or strpos(d,' ));'||chr(10)||'end $function$')=0 then raise exception 'catalog changed';end if;
 d:=replace(d,'return private.decorate_purchase_packs(org,(','return private.decorate_count_policy(p_store_id,private.decorate_purchase_packs(org,(');
 execute replace(d,' ));'||chr(10)||'end $function$',' )));'||chr(10)||'end $function$');
 d:=pg_get_functiondef('public.inventory_catalog_links(uuid,jsonb)'::regprocedure);
 anchor:='items:=private.decorate_purchase_packs(org,items); return jsonb_build_object(';
 if strpos(d,anchor)=0 then raise exception 'index changed';end if;
 execute replace(d,anchor,$q$items:=private.decorate_count_policy(p_store_id,private.decorate_purchase_packs(org,items));
 return jsonb_build_object('excluded',coalesce((select jsonb_agg(product_id) from private.count_exclusions(p_store_id)),'[]'::jsonb),$q$);

 d:=pg_get_functiondef('public.get_count_ingredient_names(uuid)'::regprocedure);
 if strpos(d,'from identities s;')=0 then raise exception 'count names changed';end if;
 d:=replace(d,'from identities s;','from (select product_id,i.code,i.receipt_name,e.product_id is not null as excluded from identities i full join private.count_exclusions(p_store_id) e using(product_id)) s;');
 execute replace(d,'''product_id'',s.product_id,','''product_id'',s.product_id,''excluded'',s.excluded,');
 foreach fn in array array['public.start_pilot_count(uuid,jsonb)'::regprocedure,'private.refresh_unstarted_count(uuid)'::regprocedure,'public.sync_active_count_after_import(uuid)'::regprocedure] loop
  d:=pg_get_functiondef(fn);
  anchor:='where z.store_id=p_store_id and z.is_active and not exists(select 1 from private.count_catalog_removed';
  if strpos(d,anchor)=0 then raise exception 'scope changed %',fn;end if;
  execute replace(d,anchor,'where p.id not in (select product_id from private.count_exclusions(p_store_id)) and z.store_id=p_store_id and z.is_active and not exists(select 1 from private.count_catalog_removed');
 end loop;

 d:=pg_get_functiondef('private.receipt_count_candidates(uuid,date)'::regprocedure);
 anchor:=$q$case when exists(select from private.catalog_price_modes cm where cm.org_id=st.organization_id and cm.scope='counts' and cm.mode is not null) then ($q$;
 if strpos(d,anchor)=0 or strpos(d,'min(m.mode)')=0 then raise exception 'candidate changed';end if;
 d:=replace(d,'with sources as (','with rules as materialized(select * from private.catalog_count_policy(p_store)), sources as (');
 d:=replace(d,anchor,$q$case when exists(select from rules where shared is not null or local_value is not null or not by_category) then ($q$);
 d:=replace(d,$q$select case when count(*)=1 then min(m.mode)='納入盤點' end$q$,$q$select case when count(distinct m.code)=1 then bool_and(coalesce(m.local_value,m.shared,case when not m.by_category then false end)) end$q$);
 d:=replace(d,'select b.catalog_code,','select b.source_row,b.catalog_code,');
 d:=replace(d,$q$cp left join private.catalog_price_modes m on m.org_id=st.organization_id and m.scope='counts' and m.label=cp.catalog_code$q$,'cp join rules m on m.src=cp.source_row');
 d:=replace(d,$q$) end, not ($q$,$q$) end, private.count_category_default(p.category) and private.count_category_default(s.line->>'category') and not ($q$);
 if strpos(d,'min(m.mode)')>0 or strpos(d,'join rules m')=0 then raise exception 'mode changed';end if;
 execute d;
end $patch$;
notify pgrst,'reload schema';
