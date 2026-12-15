-- A save only needs the current line. Keep name matching, access checks,
-- supply stops and local overrides identical to shared_receipt_bindings.
create or replace function private.receipt_bindings_by_name(s uuid,wanted text)
returns table(store_id uuid,supplier text,name text,unit text,specification text,ingredient_id uuid,stopped boolean)
language plpgsql stable set search_path='' as $$
begin
 if not exists(select from private.receipt_ingredient_bindings b
    join public.stores ps on ps.id=b.store_id
    join public.stores ss on ss.id=s and ss.organization_id=ps.organization_id
    where b.name=wanted and b.store_id<>s and ps.name in ('BeApe','Gras') and ss.name in ('BeApe','Gras'))
 then return;end if;
 return query
 with local_keys as (
  -- Same identity as shared_ingredient_id for non-canonical local rows,
  -- without a separate privileged lookup per ingredient on every line.
  select m.id,coalesce(case when a.name in ('BeApe','Gras') and z.name in ('BeApe','Gras')
   and a.organization_id=z.organization_id then x.target_id end,m.id) shared_id
  from private.ingredient_masters m
  join public.stores a on a.id=m.store_id
  left join private.ingredient_code_links x on x.ingredient_id=m.id
  left join private.ingredient_masters dest on dest.id=x.target_id
  left join public.stores z on z.id=dest.store_id
  where m.store_id=s and m.canonical_ingredient_id is null
 ), locals as materialized (
  select shared_id,min(id::text)::uuid local_id from local_keys group by shared_id having count(*)=1
 ), candidates as (
 select s store_id,b.supplier,b.name,b.unit,b.specification,l.local_id ingredient_id,
 exists(select 1 from private.ingredient_supply_state st
   where st.store_id=s and st.ingredient_id=l.local_id
   and st.stopped and st.supplier_key in ('*','id:'||private.supplier_identity(ss.organization_id,b.supplier)::text,'name:'||private.ingredient_match_text(b.supplier))) stopped
 from private.receipt_ingredient_bindings b
 join private.ingredient_masters peer on peer.id=b.ingredient_id and peer.store_id=b.store_id
 join public.stores ps on ps.id=b.store_id
 join public.stores ss on ss.id=s and ss.organization_id=ps.organization_id
 join locals l on l.shared_id=private.shared_ingredient_id(peer.id)
 where b.name=wanted and b.store_id<>s and ps.name in ('BeApe','Gras') and ss.name in ('BeApe','Gras')
 and private.recipe_allowed(ps.id) and private.office_data_access(ps.id)
 and not exists(select 1 from private.ingredient_supply_state st where st.store_id=b.store_id
   and st.ingredient_id in(b.ingredient_id,peer.canonical_ingredient_id) and st.stopped
   and st.supplier_key in ('*','id:'||private.supplier_identity(ss.organization_id,b.supplier)::text,'name:'||private.ingredient_match_text(b.supplier)))
 and not exists(select 1 from private.receipt_ingredient_bindings own
   where own.store_id=s and own.name=b.name and own.unit=b.unit and own.specification=b.specification
   and (own.supplier=b.supplier or private.supplier_identity(ss.organization_id,own.supplier)=private.supplier_identity(ss.organization_id,b.supplier)))
 ) select distinct * from candidates;
end $$;
revoke all on function private.receipt_bindings_by_name(uuid,text) from public,anon,authenticated;

do $patch$
declare d text:=pg_get_functiondef('private.receipt_entry_ingredient(uuid,uuid,uuid,jsonb,text,uuid,text)'::regprocedure);
begin
 if strpos(d,'private.receipt_bindings_by_name(s,receipt_name)')>0 then return;end if;
 if strpos(d,'private.shared_receipt_bindings(s) b where b.stopped and b.name=receipt_name')=0
 or strpos(d,'private.shared_receipt_bindings(s) where not stopped')=0
 then raise exception 'UNEXPECTED_SHARED_LOOKUP';end if;
 execute replace(d,'private.shared_receipt_bindings(s)','private.receipt_bindings_by_name(s,receipt_name)');
end $patch$;
