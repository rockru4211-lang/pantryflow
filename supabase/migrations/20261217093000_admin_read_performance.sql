-- Look up exact normalized names before checking for an ambiguous or shadowed supplier.
create index if not exists supplier_active_lookup_v2 on public.suppliers(organization_id,private.history_key(name)) where is_active and not is_removed;
create function private.normalized_supplier_aliases(names text[]) returns text[]
language sql immutable parallel safe set search_path='' as $$
 select array(select private.history_key(a) from unnest(names) a)
$$;
revoke all on function private.normalized_supplier_aliases(text[]) from public,anon,authenticated;
create index if not exists supplier_alias_lookup_v2 on private.supplier_details using gin(private.normalized_supplier_aliases(aliases));
create or replace function private.supplier_identity(p_org uuid,p_name text) returns uuid language plpgsql stable set search_path='' as $$
declare k text:=private.history_key(p_name); result uuid;
begin
 if coalesce(k,'') in ('','未提供') then return null;end if;
 select case when s.is_active and not s.is_removed then l.supplier_id end into result
 from private.supplier_name_links l left join public.suppliers s on s.id=l.supplier_id and s.organization_id=l.organization_id
 where l.organization_id=p_org and l.name_key=k;
 if found then return result;end if;
 select case when count(*)=1 then min(m.id::text)::uuid end into result
 from (
  select s.id,s.name from public.suppliers s where s.organization_id=p_org and s.is_active and not s.is_removed and private.history_key(s.name)=k
  union
  select s.id,s.name from private.supplier_details d join public.suppliers s on s.id=d.supplier_id
   where private.normalized_supplier_aliases(d.aliases) @> array[k] and s.organization_id=p_org and s.is_active and not s.is_removed
 ) m where not exists(select from private.supplier_name_links l where l.organization_id=p_org and l.name_key=private.history_key(m.name) and l.supplier_id<>m.id);
 return result;
end $$;

-- Reuse the existing store-level authorization inside a single statement. Keep staff limited to their own uploads.
do $patch$
declare d text; anchor text:='and private.can_read_receipt(b.id)';
begin
 d:=pg_get_functiondef('public.get_baihuayuan_receipt_inbox(uuid)'::regprocedure);
 if strpos(d,anchor)=0 or strpos(d,$a$array['ADMIN','SUPERVISOR','LOGISTICS','OWNER']::public.app_role[]$a$)=0 then raise exception 'inbox changed';end if;
 execute replace(d,anchor,'and (select private.has_active_store_role(p_store_id,null))');
 d:=pg_get_functiondef('public.get_pilot_receipts(uuid)'::regprocedure);
 if strpos(d,anchor)=0 or strpos(d,'private.has_active_store_role(p_store_id,null)')=0 then raise exception 'receipt scope changed';end if;
 -- Review permission depends only on the store and the batch organization type.
 if strpos(pg_get_functiondef('private.can_review_receipt(uuid)'::regprocedure),'o.business_type=')=0 or
    strpos(d,'private.can_review_receipt(b.id)')=0 then raise exception 'review scope changed';end if;
 d:=replace(d,'return coalesce((select jsonb_agg(row_data',$q$return coalesce((with review as materialized (
    select o.id,private.has_active_store_role(p_store_id,case when o.business_type='CHAIN_RESTAURANT'
      then array['ADMIN','SUPERVISOR']::public.app_role[] else array['ADMIN','LOGISTICS']::public.app_role[] end) allowed
    from public.organizations o where o.id in (select rb.organization_id from public.receipt_upload_batches rb where rb.store_id=p_store_id)
   ) select jsonb_agg(row_data$q$);
 d:=replace(d,'private.can_review_receipt(b.id)','coalesce((select allowed from review where id=b.organization_id),false)');
 execute replace(d,anchor,$q$and (b.uploaded_by=(select auth.uid()) or (select private.has_active_store_role(p_store_id,array['ADMIN','SUPERVISOR','LOGISTICS','OWNER']::public.app_role[])))$q$);
end $patch$;
-- Only the identifiers, suppliers and stop history used by the shared CP view.
create function public.catalog_supply_index(p_store_id uuid,p_action text default 'read') returns jsonb
language plpgsql stable security definer set search_path='' set jit='off' as $fn$
declare can_edit boolean;
begin
 if auth.uid() is null or p_action is distinct from 'read' or not coalesce(private.recipe_allowed(p_store_id),false)
 or not exists(select 1 from public.stores where id=p_store_id and name in ('BeApe','Gras')) then raise insufficient_privilege;end if;
 can_edit:=private.recipe_allowed(p_store_id,true) and private.store_access_mode(p_store_id)='EDIT';
 return (
 with profile_input as materialized (select id s,organization_id org from public.stores where id=p_store_id),
 organization_suppliers as materialized (
   select sp.id,sp.name,sp.is_active,sp.is_removed,private.history_key(sp.name) name_key
   from public.suppliers sp where sp.organization_id=(select org from profile_input)
 ), supplier_links as materialized (
   select l.name_key,l.supplier_id from private.supplier_name_links l where l.organization_id=(select org from profile_input)
 ), supplier_aliases as materialized (
   select sp.id,sp.name_key from organization_suppliers sp
   union
   select sp.id,private.history_key(a.name)
   from organization_suppliers sp
   join private.supplier_details d on d.supplier_id=sp.id
   cross join unnest(d.aliases) a(name)
 ), unique_supplier_matches as (
   select a.name_key,min(a.id::text)::uuid supplier_id
   from supplier_aliases a
   join organization_suppliers sp on sp.id=a.id
   left join supplier_links l on l.name_key=sp.name_key
   where sp.is_active and not sp.is_removed and (l.name_key is null or l.supplier_id=sp.id)
   group by a.name_key
   having count(*)=1
 ), resolved_supplier_keys as materialized (
   select k.name_key,l.supplier_id linked_id,
    case
     when k.name_key in ('','未提供') then null
     when l.name_key is null then m.supplier_id
     when target.is_active and not target.is_removed then target.id
    end identity_id
   from (
    select a.name_key from supplier_aliases a
    union
    select l.name_key from supplier_links l
   ) k
   left join supplier_links l on l.name_key=k.name_key
   left join organization_suppliers target on target.id=l.supplier_id
   left join unique_supplier_matches m on m.name_key=k.name_key
 ), supplier_names as materialized (
   select k.name_key,identity.identity_id supplier_id,display.name display_name,history.name history_display_name
   from resolved_supplier_keys k
   -- The sheet previously passed its normalized names into supplier_identity;
   -- history resolved the original name. Keep both lookup paths equivalent.
   left join resolved_supplier_keys identity on identity.name_key=private.history_key(k.name_key)
   left join organization_suppliers display on display.id=coalesce(k.linked_id,identity.identity_id)
   left join organization_suppliers history on history.id=coalesce(k.linked_id,k.identity_id)
 ), local_receipt_prices as materialized (select * from private.ingredient_receipt_price_evidence((select s from profile_input))), refs as materialized (
 select a.ingredient_id,r.id,r.name,r.effective_date,r.created_at,
 r.source_ref->'specification' as specification,live.unit as receipt_unit,coalesce(receipt_name.display_name,live.supplier) as receipt_supplier,
 coalesce('id:'||coalesce(receipt_name.supplier_id,rn.supplier_id),private.ingredient_supplier_key(r.source_ref)) supplier_key,
 coalesce(rn.display_name,rsupplier.name,r.source_ref->>'supplier_name','') supplier_name
 from private.ingredient_aliases a cross join lateral unnest(a.reference_ids) as ref(id) join private.recipe_price_entries r on r.id=ref.id
 join public.stores rs on rs.id=r.store_id join public.stores ts on ts.id=a.store_id and ts.organization_id=rs.organization_id
 left join public.suppliers rsupplier on rsupplier.organization_id=(select org from profile_input) and rsupplier.id=
  case when pg_input_is_valid(r.source_ref->>'supplier_id','uuid') then (r.source_ref->>'supplier_id')::uuid end
 left join supplier_names rn on rn.name_key=private.history_key(coalesce(rsupplier.name,r.source_ref->>'supplier_name'))
 left join local_receipt_prices live on live.id=r.id
 left join supplier_names receipt_name on receipt_name.name_key=private.history_key(live.supplier)
 where a.store_id=(select s from profile_input)
 union
 select a.ingredient_id,l.id,l.product_name,l.effective_date,l.created_at,
  to_jsonb(l.specification),l.unit,coalesce(receipt_name.display_name,l.supplier),
  coalesce('id:'||receipt_name.supplier_id,''),coalesce(receipt_name.display_name,l.supplier)
 from local_receipt_prices l
 left join supplier_names receipt_name on receipt_name.name_key=private.history_key(l.supplier)
 join lateral (
  select l.ingredient_id where l.ingredient_id is not null
  union
  select a.ingredient_id from private.ingredient_aliases a
   where l.ingredient_id is null and a.store_id=l.store_id and a.source_key='p:'||l.product_id
    and a.source_unit=private.recipe_unit(l.unit) and a.specification=l.specification
 ) a on true
 where l.store_id=(select s from profile_input) and not exists(select 1 from private.recipe_price_entries r where r.id=l.id)
 ), grouped_refs as (
 select r.ingredient_id,jsonb_agg(jsonb_build_object('name',r.name,'supplier_key',r.supplier_key,'supplier_name',r.supplier_name,
 'receipt_unit',r.receipt_unit,'receipt_supplier',r.receipt_supplier,'source_ref',jsonb_build_object('specification',r.specification)) order by r.effective_date desc nulls last,r.created_at desc) sources
 from refs r group by r.ingredient_id
 ),
 enriched as (
 select jsonb_build_object('id',m.id,'name',m.name,'revision',m.revision,'ingredient_code',m.ingredient_code,
 'canonical_ingredient_id',m.canonical_ingredient_id,'original_display_code',own_display.code,
 'canonical_code',coalesce(display.code,linked.ingredient_code,canonical.ingredient_code,m.ingredient_code),
 'supplier_name',coalesce(sn.display_name,sp.name,selected_supplier.name,selected.source_ref->>'supplier_name',''),
 'supplier_key',coalesce('id:'||coalesce(sn.supplier_id,c.supplier_id),private.ingredient_supplier_key(selected.source_ref),''),
 'sources',coalesce(gr.sources,'[]'::jsonb)) value,m.name,m.unit
 from private.ingredient_masters m
 left join private.ingredient_masters canonical on canonical.id=m.canonical_ingredient_id
 left join private.ingredient_code_links code_link on code_link.ingredient_id=coalesce(canonical.id,m.id)
 left join private.ingredient_masters linked on linked.id=code_link.target_id
 left join private.ingredient_display_codes display on display.ingredient_id=coalesce(linked.id,canonical.id,m.id)
 left join private.ingredient_display_codes own_display on own_display.ingredient_id=m.id and m.canonical_ingredient_id is not null
 left join grouped_refs gr on gr.ingredient_id=m.id
 left join private.ingredient_price_choices c on c.store_id=p_store_id and c.ingredient_id=m.id
 left join public.suppliers sp on sp.id=c.supplier_id
 left join private.recipe_price_entries selected on selected.id=m.selected_reference
 left join public.suppliers selected_supplier on selected_supplier.organization_id=(select org from profile_input) and selected_supplier.id=
  case when pg_input_is_valid(selected.source_ref->>'supplier_id','uuid') then (selected.source_ref->>'supplier_id')::uuid end
 left join supplier_names sn on sn.name_key=private.history_key(coalesce(sp.name,selected_supplier.name,selected.source_ref->>'supplier_name'))

 where m.store_id=p_store_id and (m.manual or exists(select from private.ingredient_aliases a where a.ingredient_id=m.id and a.store_id=p_store_id))
 )
 select jsonb_build_object('can_price',can_edit,'ingredients',(select coalesce(jsonb_agg(value order by name,unit),'[]') from enriched),
 'supply_states',(
   select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('supplier_name',coalesce(h.history_display_name,t.supplier_name))),'[]')
   from private.ingredient_supply_state t
   left join supplier_names h on h.name_key=private.history_key(t.supplier_name)
   where t.store_id=(select s from profile_input)
  ),
  'supply_events',(
   select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object(
    'supplier_name',coalesce(h.history_display_name,t.supplier_name),'actor_name',coalesce(p.display_name,'使用者')
   ) order by t.created_at desc),'[]')
   from private.ingredient_supply_events t
   left join supplier_names h on h.name_key=private.history_key(t.supplier_name)
   left join public.profiles p on p.id=t.actor_id
   where t.store_id=(select s from profile_input)
  ),
  'suppliers',(
   select coalesce(jsonb_agg(jsonb_build_object('id',sp.id,'name',sp.name,'active',sp.is_active) order by sp.name),'[]')
   from organization_suppliers sp
   where not exists (
    select 1 from supplier_links l where l.name_key=sp.name_key and l.supplier_id<>sp.id
   )
  )
 )

 );
end $fn$;
revoke all on function public.catalog_supply_index(uuid,text) from public,anon;
grant execute on function public.catalog_supply_index(uuid,text) to authenticated;
notify pgrst,'reload schema';
