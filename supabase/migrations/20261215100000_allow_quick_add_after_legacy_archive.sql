-- Archived or legacy rows do not prevent creating a current CP item.
do $migration$
declare definition text; updated text;
begin
 definition:=pg_get_functiondef('public.create_purchase_catalog_item(uuid,jsonb,uuid)'::regprocedure);
 updated:=replace(definition,
  'and item_key in (private.history_key(b.item_name)',
  'and not b.archived and b.catalog_code ~ ''^CP-[0-9]+$''
   and item_key in (private.history_key(b.item_name)');
 if updated=definition then raise exception 'UNEXPECTED_CATALOG_DUPLICATE_GUARD'; end if;
 execute updated;

 definition:=pg_get_functiondef('private.register_receipt_catalog_item(uuid,uuid,text,text,text,text,text)'::regprocedure);
 updated:=replace(definition,
  '(b.catalog_ingredient_id=private.shared_ingredient_id(master) or b.catalog_code=assigned or (',
  'not b.archived and b.catalog_code ~ ''^CP-[0-9]+$'' and
  (b.catalog_ingredient_id=private.shared_ingredient_id(master) or (');
 if updated=definition then raise exception 'UNEXPECTED_RECEIPT_CATALOG_DUPLICATE_GUARD'; end if;
 execute updated;
end
$migration$;
notify pgrst,'reload schema';
