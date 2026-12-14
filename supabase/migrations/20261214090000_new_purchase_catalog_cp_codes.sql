alter table private.purchase_catalog_baseline
 add column catalog_ingredient_id uuid references private.ingredient_masters(id);

-- Keep the ingredient UUID as the historical link. Allocate the public catalog code
-- under the organization lock already held by the catalog create operation.
do $migration$
declare definition text; updated text;
begin
 definition:=pg_get_functiondef('public.create_purchase_catalog_item(uuid,jsonb,uuid)'::regprocedure);
 updated:=replace(definition,
  'code:=private.managed_ingredient_code(master_id);',
  'select coalesce(max(substring(b.catalog_code from 4)::bigint),0)+1 into next_code
   from private.purchase_catalog_baseline b
   where b.organization_id=org and b.catalog_code ~ ''^CP-[0-9]+$'';
   code:=''CP-''||lpad(next_code::text,greatest(4,length(next_code::text)),''0'');');
 updated:=replace(updated,' new_row integer;', ' new_row integer; next_code bigint;');
 updated:=replace(updated,'purchase_unit,catalog_code)', 'purchase_unit,catalog_code,catalog_ingredient_id)');
 updated:=replace(updated,',category,spec,unit,code);',',category,spec,unit,code,root_id);');
 if strpos(updated,'code,root_id);')=0 or strpos(updated,'next_code bigint;')=0 or strpos(updated,'into next_code')=0
 then raise exception 'UNEXPECTED_CATALOG_CREATE_DEFINITION'; end if;
 execute updated;

 definition:=pg_get_functiondef('private.register_receipt_catalog_item(uuid,uuid,text,text,text,text,text)'::regprocedure);
 updated:=replace(definition,' assigned text;', ' assigned text; next_code bigint;');
 updated:=replace(updated,'(b.catalog_code=assigned or (','(b.catalog_ingredient_id=private.shared_ingredient_id(master) or b.catalog_code=assigned or (');
 updated:=replace(updated,' insert into private.purchase_catalog_baseline', ' select coalesce(max(substring(b.catalog_code from 4)::bigint),0)+1 into next_code
 from private.purchase_catalog_baseline b where b.organization_id=org and b.catalog_code ~ ''^CP-[0-9]+$'';
 insert into private.purchase_catalog_baseline');
 updated:=replace(updated,'purchase_unit,catalog_code)', 'purchase_unit,catalog_code,catalog_ingredient_id)');
 updated:=replace(updated,'basis,assigned','basis,''CP-''||lpad(next_code::text,greatest(4,length(next_code::text)),''0''),private.shared_ingredient_id(master)');
 if strpos(updated,'next_code bigint;')=0 or strpos(updated,'into next_code')=0 or strpos(updated,'0''),private.shared_ingredient_id(master)')=0
 then raise exception 'UNEXPECTED_RECEIPT_CATALOG_DEFINITION'; end if;
 execute updated;

 definition:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
 updated:=replace(definition,
  '''legacy_item_code'',private.managed_ingredient_code(m.identity)',
  '''legacy_item_code'',private.managed_ingredient_code(coalesce(b.catalog_ingredient_id,m.identity))');
 if updated=definition then raise exception 'UNEXPECTED_CATALOG_READ_DEFINITION'; end if;
 execute updated;
end
$migration$;
-- Retain older catalog entries, prices and recipe references for later review.
update private.purchase_catalog_baseline b
set archived=true,revision=revision+1
where not b.archived and b.catalog_code ~ '^F[0-9]+$'
 and exists(select 1 from public.stores s where s.organization_id=b.organization_id and s.name='BeApe')
 and exists(select 1 from public.stores s where s.organization_id=b.organization_id and s.name='Gras');

notify pgrst,'reload schema';
