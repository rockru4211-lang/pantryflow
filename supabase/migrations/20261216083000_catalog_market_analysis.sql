-- Preserve the CP evidence resolver and its original return contract. The analysis
-- variant adds quantities only from receipt lines, never from unit-cost quotes.
do $patch$
declare d text:=pg_get_functiondef('private.cp_evidence(uuid,uuid[])'::regprocedure);
begin
 d:=replace(d,'private.cp_evidence(','private.cp_market_evidence(');
 d:=replace(d,'base numeric)', 'base numeric, qty numeric, net numeric)');
 d:=replace(d,'null::numeric base','null::numeric base,null::numeric qty,null::numeric net');
 d:=replace(d,'p.price,null,true,null,null','p.price,null,true,null,null,q.qty,q.net');
 d:=replace(d,'where not exists(select from manual m', $rows$
 left join lateral (
  select min(private.receipt_account_number(l->>'quantity')) qty,
         min(private.receipt_account_number(l->>'subtotal')) net
  from private.receipt_account_edits edit
  join private.app_requests a on a.store_id=edit.store_id and a.created_at=edit.updated_at
   and a.action='receipt.review-correct' and a.result#>>'{account,batch_id}'=edit.batch_id::text
   and a.result#>>'{account,edit_revision}'=edit.revision::text and a.result->>'saved'='true'
  cross join lateral jsonb_array_elements(a.result#>'{account,lines}') l
  where edit.batch_id=p.batch_id and edit.store_id=p.store_id and l->>'row_key'=p.row_key
    and private.receipt_account_number(l->>'unit_price')=p.price
    and private.purchase_unit_key(l->>'unit')=private.purchase_unit_key(p.unit)
  having count(*)=1
 ) q on true
 where not exists(select from manual m$rows$);
 d:=replace(d,'end from manual m', $rows$end,
   private.receipt_account_number(m.v->>'quantity'),private.receipt_account_number(m.v->>'subtotal') from manual m$rows$);
 d:=replace(d,'r.live,r.base','r.live,r.base,r.qty,r.net');
 if strpos(d,'r.qty,r.net')=0 or strpos(d,'qty numeric')=0 or strpos(d,'q.qty,q.net')=0 then raise exception 'Unexpected evidence schema'; end if;
 execute d;
end $patch$;
revoke all on function private.cp_market_evidence(uuid,uuid[]) from public,anon,authenticated;

do $patch$
declare d text:=pg_get_functiondef('private.cp_series(uuid,uuid[])'::regprocedure);
begin
 if strpos(d,'private.cp_market_evidence(')>0 then return;end if;
 d:=replace(d,'private.cp_evidence(','private.cp_market_evidence(');
 d:=replace(d,'min(amount) price,',$rows$min(amount) price,
   case when count(*)=count(*) filter(where qty>0) then sum(qty) end quantity,
   case when count(*)=count(*) filter(where qty>0) then sum(coalesce(net,qty*amount)) end paid,$rows$);
 d:=replace(d,'''token'',token,','''token'',token,''quantity'',quantity,''amount'',paid,');
 if strpos(d,'end paid')=0 or strpos(d,'''amount'',paid')=0 then raise exception 'Unexpected CP series';end if;
 execute d;
end $patch$;

create table if not exists private.catalog_price_modes(
 org_id uuid not null references public.organizations(id) on delete cascade,
 scope text not null check(scope in ('items','suppliers')), label text not null,
 mode text check(mode in ('一般食材','蔬果時價','酒水')),revision integer not null default 1,
 updated_by uuid,updated_at timestamptz not null default now(),primary key(org_id,scope,label)
);
alter table private.catalog_price_modes enable row level security;
revoke all on private.catalog_price_modes from public,anon,authenticated;

create or replace function public.catalog_price_modes(p_store_id uuid,p_scope text default null,p_label text default null,p_mode text default null,p_revision int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; prev private.catalog_price_modes;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id) and private.office_data_access(p_store_id),false)
 then raise insufficient_privilege;end if;
 select organization_id into org from public.stores where id=p_store_id and name in ('BeApe','Gras') and is_active;
 if org is null then raise insufficient_privilege;end if;
 if p_scope is not null then
  if not coalesce(private.recipe_allowed(p_store_id,true) and private.store_access_mode(p_store_id)='EDIT',false)
  then raise insufficient_privilege;end if;
  if p_scope not in ('items','suppliers') or p_mode not in ('一般食材','蔬果時價','酒水')
   or not exists(select from private.purchase_catalog_baseline b where b.organization_id=org and b.removed_at is null and not b.archived
    and b.catalog_code ~ '^CP-[0-9]+$' and (case when p_scope='items' then b.catalog_code else b.supplier_name end)=p_label)
  then raise exception 'INVALID_MODE' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text||p_scope||p_label,0));
  select * into prev from private.catalog_price_modes where org_id=org and scope=p_scope and label=p_label;
  if prev.mode is distinct from p_mode then
   if coalesce(prev.revision,0) is distinct from p_revision then raise exception 'STALE_MODE' using errcode='40001';end if;
   insert into private.catalog_price_modes(org_id,scope,label,mode,updated_by) values(org,p_scope,p_label,p_mode,auth.uid())
   on conflict(org_id,scope,label) do update set mode=excluded.mode,revision=prev.revision+1,updated_by=auth.uid(),updated_at=now();
  end if;
 end if;
 return (select jsonb_build_object('items',coalesce(jsonb_object_agg(label,v) filter(where scope='items'),'{}'),
   'suppliers',coalesce(jsonb_object_agg(label,v) filter(where scope='suppliers'),'{}'),
   'wine',coalesce((select jsonb_agg(distinct s.name) from public.suppliers s join private.supplier_details d on d.supplier_id=s.id
    where s.organization_id=org and d.supplier_category='酒水' and s.is_active),'[]'))
  from (select label,scope,jsonb_build_object('mode',mode,'revision',revision) v from private.catalog_price_modes where org_id=org) prefs);
end $$;
revoke all on function public.catalog_price_modes(uuid,text,text,text,int) from public,anon,authenticated;
grant execute on function public.catalog_price_modes(uuid,text,text,text,int) to authenticated;
notify pgrst,'reload schema';
