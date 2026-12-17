-- Resolve each saved receipt revision once, preserving the unique-match rule.
do $patch$
declare d text:=pg_get_functiondef('private.cp_market_evidence(uuid,uuid[])'::regprocedure);
 old_join text:=$old$ left join lateral (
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
$old$;
begin
 if strpos(d,'receipt_facts as materialized')>0 then return; end if;
 if strpos(d,old_join)=0 or strpos(d,' ), raw as materialized (')=0 then raise exception 'Unexpected market evidence definition'; end if;
 d:=replace(d,old_join,$new$ left join receipt_facts q on q.store_id=p.store_id and q.batch_id=p.batch_id and q.row_key=p.row_key
  and q.price=p.price and q.unit_key=private.purchase_unit_key(p.unit)
$new$);
 execute replace(d,' ), raw as materialized (',$cte$ ), receipt_facts as materialized (
  select edit.store_id,edit.batch_id,l->>'row_key' row_key,
   private.receipt_account_number(l->>'unit_price') price,private.purchase_unit_key(l->>'unit') unit_key,
   min(private.receipt_account_number(l->>'quantity')) qty,
   min(private.receipt_account_number(l->>'subtotal')) net
  from stores st join private.receipt_account_edits edit on edit.store_id=st.id
  join private.app_requests a on a.store_id=edit.store_id and a.created_at=edit.updated_at
   and a.action='receipt.review-correct' and a.result#>>'{account,batch_id}'=edit.batch_id::text
   and a.result#>>'{account,edit_revision}'=edit.revision::text and a.result->>'saved'='true'
  cross join lateral jsonb_array_elements(a.result#>'{account,lines}') l
  group by 1,2,3,4,5 having count(*)=1
 ), raw as materialized ($cte$);
end $patch$;

