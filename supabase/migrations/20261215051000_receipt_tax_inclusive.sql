-- Allow the included-price snapshot without changing existing defaults or receipt amounts.
alter table public.suppliers drop constraint if exists suppliers_receipt_tax_policy_check,
 add constraint suppliers_receipt_tax_policy_check
 check (receipt_tax_policy in ('ADD5','INCLUDED5','EXEMPT','MONTHLY','MANUAL'));

do $patch$
declare
 target regprocedure;
 definition text;
 prior text:=$old$'ADD5','EXEMPT','MONTHLY','MANUAL'$old$;
 updated text:=$new$'ADD5','INCLUDED5','EXEMPT','MONTHLY','MANUAL'$new$;
begin
 foreach target in array array['public.set_supplier_receipt_tax(uuid,uuid,text)'::regprocedure,
                               'public.save_baihuayuan_receipt_review(uuid,uuid,jsonb,uuid)'::regprocedure] loop
  definition:=pg_get_functiondef(target);
  if strpos(definition,updated)>0 then continue; end if;
  if strpos(definition,prior)=0 then raise exception 'Unexpected receipt tax validation in %',target; end if;
  execute replace(definition,prior,updated);
 end loop;
end $patch$;
