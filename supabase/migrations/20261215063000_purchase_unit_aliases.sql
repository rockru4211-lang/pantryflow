-- Match equal-size units only. Keep source rows, package text and binding keys intact.
create or replace function private.purchase_unit_key(u text) returns text
language sql immutable set search_path='' as $$
 select case k when '斤' then '台斤' when '臺斤' then '台斤'
  when '臺兩' then '台兩' when '兩' then '台兩'
  when '公斤' then 'kg' when '克' then 'g' when '公克' then 'g'
  when '公升' then 'l' when '升' then 'l' when '毫升' then 'ml' else k end
 from (select private.ingredient_match_text(u) k) t
$$;
revoke all on function private.purchase_unit_key(text) from public,anon,authenticated;

-- Extend existing conversion functions without changing any unrelated unit.
do $units$
declare r record; src text;
begin
 for r in select * from (values
 ('private.recipe_unit(text)', $a$when '斤' then 'g'$a$,
  $b$when '斤' then 'g' when '台兩' then 'g' when '臺兩' then 'g' when '兩' then 'g' when '升' then 'ml'$b$),
 ('private.recipe_factor(text)', $a$when '斤' then 600$a$,
  $b$when '斤' then 600 when '台兩' then 37.5 when '臺兩' then 37.5 when '兩' then 37.5 when '升' then 1000$b$),
 ('private.baihuayuan_resolve_receipt_product(uuid,uuid,text,text,text)',
  $a$lower(btrim(coalesce(p.base_unit,'')))=lower(v_unit)$a$,
  $b$private.purchase_unit_key(p.base_unit)=private.purchase_unit_key(v_unit)$b$),
 ('private.baihuayuan_resolve_receipt_product(uuid,uuid,text,text,text)',
  'lower(v_spec)||lower(v_unit)','lower(v_spec)||private.purchase_unit_key(v_unit)'),
 ('private.sync_receipt_entry_custody(uuid,uuid,text,jsonb,jsonb,boolean)',
  $a$private.ingredient_match_text(reminder.unit) is distinct from private.ingredient_match_text(l->>'unit')$a$,
  $b$private.purchase_unit_key(reminder.unit) is distinct from private.purchase_unit_key(l->>'unit')$b$),
 ('private.sync_receipt_reminder(uuid,uuid,text,jsonb,jsonb)',
  $a$private.ingredient_match_text(r.unit)<>private.ingredient_match_text(l->>'unit')$a$,
  $b$private.purchase_unit_key(r.unit)<>private.purchase_unit_key(l->>'unit')$b$),
 ('private.receipt_entry_ingredient(uuid,uuid,uuid,jsonb,text,uuid,text)',
  $a$b.unit=private.ingredient_match_text(coalesce(line->>'supplier_item_unit',line->>'unit'))$a$,
  $b$private.purchase_unit_key(b.unit)=private.purchase_unit_key(coalesce(line->>'supplier_item_unit',line->>'unit'))$b$),
 ('private.scoped_receipt_ingredient_matches(uuid,uuid,uuid,text,text,text)',
  'b.unit=n.unit','private.purchase_unit_key(b.unit)=private.purchase_unit_key(n.unit)'),
 ('private.scoped_receipt_ingredient_matches(uuid,uuid,uuid,text,text,text)',
  'a.source_unit=n.unit','private.purchase_unit_key(a.source_unit)=private.purchase_unit_key(n.unit)'),
 ('private.save_receipt_ingredient_match(uuid,uuid,text,jsonb,jsonb,text)',
  $a$select * into prior from private.receipt_ingredient_bindings where store_id=s and supplier=supplier_key and name=source_name and unit=source_unit and specification=source_spec;$a$,
  $b$select * into prior from private.receipt_ingredient_bindings where store_id=s and supplier=supplier_key and name=source_name and unit=source_unit and specification=source_spec;
 if not found then
  begin
   select * into strict prior from private.receipt_ingredient_bindings
    where store_id=s and supplier=supplier_key and name=source_name and specification=source_spec
     and private.purchase_unit_key(unit)=private.purchase_unit_key(source_unit);
   source_unit:=prior.unit;
  exception when no_data_found then null;
   when too_many_rows then raise exception 'INGREDIENT_MATCH_INVALID' using errcode='22023';
  end;
 end if;$b$)
 ) as v(target,anchor,replacement) loop
  src:=pg_get_functiondef(r.target::regprocedure);
  if strpos(src,r.replacement)>0 then continue;end if;
  if strpos(src,r.anchor)=0 then raise exception 'Unexpected unit definition: %',r.target;end if;
  execute replace(src,r.anchor,r.replacement);
 end loop;
 assert private.purchase_unit_key('斤')=private.purchase_unit_key('臺斤');
 assert private.purchase_unit_key('台斤')<>private.purchase_unit_key('公斤');
 assert private.recipe_factor('台兩')*16=private.recipe_factor('斤');
 assert private.recipe_factor('升')=1000 and private.recipe_unit('升')='ml';
end $units$;
