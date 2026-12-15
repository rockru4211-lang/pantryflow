-- Shared by canonical supplier id. Null leaves every existing supplier unchanged.
alter table public.suppliers add column if not exists receipt_tax_policy text
 check (receipt_tax_policy in ('ADD5','EXEMPT','MONTHLY','MANUAL'));

create or replace function public.set_supplier_receipt_tax(p_store uuid,p_supplier uuid,p_policy text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or private.store_access_mode(p_store) is distinct from 'EDIT'
    or (private.app_workspace(p_store,'suppliers','{}')->>'editable') is distinct from 'true' then
  raise exception 'APP_FORBIDDEN' using errcode='42501';
 end if;
 if p_policy is null or p_policy not in ('ADD5','EXEMPT','MONTHLY','MANUAL') then
  raise exception 'INVALID_APP_INPUT' using errcode='22023';
 end if;
 update public.suppliers s set receipt_tax_policy=p_policy
 from public.stores t where t.id=p_store and t.is_active and s.organization_id=t.organization_id
 and s.id=p_supplier and s.is_active and not s.is_removed;
 if not found then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 return p_policy;
end $$;
revoke all on function public.set_supplier_receipt_tax(uuid,uuid,text) from public,anon;
grant execute on function public.set_supplier_receipt_tax(uuid,uuid,text) to authenticated;

-- Snapshot the choice on new edits only. Preserve all receipt validation and access checks.
do $$
declare
 definition text:=pg_get_functiondef('public.save_baihuayuan_receipt_review(uuid,uuid,jsonb,uuid)'::regprocedure);
 anchor text:=$a$metadata-'equipment'-'discount'<>'{}'::jsonb$a$;
 replacement text:=$a$metadata-'equipment'-'discount'-'taxPolicy'<>'{}'::jsonb
   or (metadata ? 'taxPolicy' and (metadata ? 'equipment' or coalesce(metadata->>'taxPolicy','') not in ('ADD5','EXEMPT','MONTHLY','MANUAL')))$a$;
begin
 if strpos(definition,replacement)>0 then return;end if;
 if strpos(definition,anchor)=0 then raise exception 'RECEIPT_POLICY_VALIDATION_MISSING';end if;
 execute replace(definition,anchor,replacement);
end $$;
