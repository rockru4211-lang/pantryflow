-- Group purchasing alternatives without changing receipt identity, codes or quotes.
create table private.catalog_packs(
 organization_id uuid not null, source_row int not null, primary_row int not null,
 pieces int not null check(pieces between 1 and 100000), piece_unit text not null check(piece_unit in ('瓶','罐','包','塊','盒','袋','支','顆','個','桶')),
 actor uuid, created_at timestamptz not null default now(),
 primary key(organization_id,source_row),
 foreign key (organization_id,source_row) references private.purchase_catalog_baseline(organization_id,source_row),
 foreign key (organization_id,primary_row) references private.purchase_catalog_baseline(organization_id,source_row)
);
alter table private.catalog_packs enable row level security;
revoke all on private.catalog_packs from public,anon,authenticated;

create function private.decorate_purchase_packs(org uuid,items jsonb) returns jsonb
language sql stable set search_path='' as $$
 with packs as materialized (
  select p.source_row,jsonb_build_object('pack_code',b.catalog_code,'pack_count',p.pieces,
   'pack_unit',p.piece_unit,'pack_parent',p.primary_row,'pack_name',
   regexp_replace(b.item_name,'[[:space:]]*[0-9]+[[:space:]]*'||p.piece_unit||'[[:space:]]*$','','i')) info
  from private.catalog_packs p join private.purchase_catalog_baseline b
   on b.organization_id=p.organization_id and b.source_row=p.primary_row
  where p.organization_id=org and not b.archived and b.removed_at is null and b.merged_into is null
 )
 select case when not exists(select from packs) then items else coalesce((
  select jsonb_agg(x||coalesce(info,'{}') order by n) from jsonb_array_elements(items) with ordinality t(x,n)
   left join packs on packs.source_row=(x->>'source_row')::int),items) end
$$;
revoke all on function private.decorate_purchase_packs(uuid,jsonb) from public,anon,authenticated;

do $patch$
declare d text:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
begin
 if strpos(d,'return ('||chr(10)||'  with entries')=0 or strpos(d,' );'||chr(10)||'end $function$')=0 then raise exception 'unexpected catalog';end if;
 d:=replace(d,'return ('||chr(10)||'  with entries','return private.decorate_purchase_packs(org,('||chr(10)||'  with entries');
 execute replace(d,' );'||chr(10)||'end $function$',' ));'||chr(10)||'end $function$');
 d:=pg_get_functiondef('public.inventory_catalog_links(uuid,jsonb)'::regprocedure);
 if strpos(d,'return jsonb_build_object(''editable''')=0 then raise exception 'unexpected index';end if;
 execute replace(d,'return jsonb_build_object(''editable''','items:=private.decorate_purchase_packs(org,items); return jsonb_build_object(''editable''');
end $patch$;

create function public.link_catalog_pack(p_store_id uuid,p_pack jsonb) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='30s' as $$
declare org uuid; a private.purchase_catalog_baseline; b private.purchase_catalog_baseline;
 u text:=p_pack->>'unit'; n int:=(p_pack->>'pieces')::int; k int:=(p_pack->>'mainPieces')::int;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id,true) and private.office_data_access(p_store_id)
  and private.store_access_mode(p_store_id)='EDIT',false) then raise insufficient_privilege;end if;
 select organization_id into org from public.stores where id=p_store_id and is_active and name in ('BeApe','Gras');
 if org is null then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('purchase-catalog:'||org::text,0));
 select * into a from private.purchase_catalog_baseline where organization_id=org and source_row=(p_pack->>'source')::int for update;
 select * into b from private.purchase_catalog_baseline where organization_id=org and source_row=(p_pack->>'main')::int for update;
 if a.source_row is null or b.source_row is null or a.source_row=b.source_row or
    a.revision is distinct from (p_pack->>'revision')::int or b.revision is distinct from (p_pack->>'mainRevision')::int
 then raise exception 'REVISION_CONFLICT';end if;
 if coalesce(p_pack->>'action','') not in ('link','unlink') then raise exception 'INVALID_ACTION';end if;
 if p_pack->>'action'='unlink' then
  delete from private.catalog_packs where organization_id=org and source_row=a.source_row and primary_row=b.source_row;
  if not found then raise exception 'REVISION_CONFLICT';end if;
  if not exists(select from private.catalog_packs where organization_id=org and primary_row=b.source_row and source_row<>primary_row) then
   delete from private.catalog_packs where organization_id=org and source_row=b.source_row;
  end if;
 else
  if a.archived or b.archived or a.removed_at is not null or b.removed_at is not null or a.merged_into is not null or b.merged_into is not null
   or coalesce(a.catalog_code,'')!~'^CP-[0-9]+$' or coalesce(b.catalog_code,'')!~'^CP-[0-9]+$'
   or coalesce(a.display_category,a.category)<>coalesce(b.display_category,b.category)
   or private.cp_spec(coalesce(a.display_specification,a.specification)) is distinct from private.cp_spec(coalesce(b.display_specification,b.specification))
   or n is null or k is null or u is null or n<1 or k<1
   or exists(select from private.catalog_packs p where p.organization_id=org and
     ((p.source_row=b.source_row and (p.primary_row<>b.source_row or p.pieces<>k or p.piece_unit<>u))
      or (p.source_row=a.source_row and (p.primary_row<>b.source_row or p.pieces<>n or p.piece_unit<>u))))
  then raise exception 'CATALOG_INCOMPATIBLE';end if;
  insert into private.catalog_packs(organization_id,source_row,primary_row,pieces,piece_unit,actor)
  values(org,b.source_row,b.source_row,k,u,auth.uid()),(org,a.source_row,b.source_row,n,u,auth.uid())
  on conflict(organization_id,source_row) do nothing;
 end if;
 return public.get_purchase_catalog_baseline(p_store_id);
end $$;
revoke all on function public.link_catalog_pack(uuid,jsonb) from public,anon;
grant execute on function public.link_catalog_pack(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';

-- Keep an existing pack relationship coherent when catalog actions are performed elsewhere.
create function private.guard_catalog_pack() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.archived,new.removed_at,new.merged_into,new.display_unit,new.display_specification,new.display_category)
  is distinct from (old.archived,old.removed_at,old.merged_into,old.display_unit,old.display_specification,old.display_category)
  and exists(select from private.catalog_packs p where p.organization_id=old.organization_id and p.source_row=old.source_row)
 then raise exception '請先解除包裝合併';end if;
 return new;
end $$;
revoke all on function private.guard_catalog_pack() from public,anon,authenticated;
create trigger guard_catalog_pack before update on private.purchase_catalog_baseline
 for each row execute function private.guard_catalog_pack();

create function private.pack_movement_quote(s uuid,prod uuid,u text,cutoff date) returns jsonb
language plpgsql stable set search_path='' as $$
declare grp private.catalog_packs; result jsonb;
begin
 select p.* into grp from private.inventory_catalog_links l join private.catalog_packs p using(organization_id,source_row)
 where l.store_id=s and l.product_id=prod and p.piece_unit=u;
 if not found then return null;end if;
 with packs as materialized (
  select b.catalog_code,b.listed_price,b.listed_purchase_date,p.pieces
  from private.purchase_catalog_baseline b join private.catalog_packs p using(organization_id,source_row)
  where p.organization_id=grp.organization_id and p.primary_row=grp.primary_row
 ), quotes as (
  select b.catalog_code,b.pieces,q.amount,q.dt,q.live,q.at_time
  from private.cp_purchase_rows(grp.organization_id,array[s]) q join packs b on b.catalog_code=q.cp
  union all select catalog_code,pieces,listed_price,listed_purchase_date,false,null from packs
 )
 select jsonb_build_object('price',round(amount/pieces,6),'unit',u,'basis','standard','date',dt,
   'source','食材價格表 · '||catalog_code,'purchase',jsonb_build_object('amount',amount,'quantity',pieces,'unit',u))
 into result from quotes where dt<=cutoff and amount>0 order by dt desc,live desc nulls last,at_time desc nulls last,catalog_code limit 1;
 return result;
end $$;
revoke all on function private.pack_movement_quote(uuid,uuid,text,date) from public,anon,authenticated;
do $patch$
declare d text:=pg_get_functiondef('private.automatic_cost_quote(uuid,uuid,text,text,date,uuid)'::regprocedure);
 anchor text:=' if ingredient is not null then';
begin
 if array_length(string_to_array(d,anchor),1)<>2 then raise exception 'unexpected quote function';end if;
 execute replace(d,anchor,' if product is not null and ingredient is null then
  baseline:=private.pack_movement_quote(s,product,u,cutoff);
  if baseline is not null then return baseline;end if;
 end if;'||chr(10)||anchor);
end $patch$;
