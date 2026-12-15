-- Shared definitions, snapshots on each receipt. Never rewrite old receipts.
create table if not exists private.receipt_options(
 organization_id uuid not null references public.organizations(id),
 kind text not null check(kind in ('nature','category')),
 label text not null check(length(label) between 1 and 30),
 active boolean not null default true, primary key(organization_id,kind,label)
);
alter table private.receipt_options enable row level security;
revoke all on private.receipt_options from public,anon,authenticated;

alter table private.supplier_details drop constraint if exists supplier_details_supplier_category_check;
alter table private.supplier_details add constraint supplier_details_supplier_category_check
 check(length(supplier_category)<=30 and supplier_category !~ '[[:cntrl:]]');

create or replace function public.receipt_option(p_store uuid,p_kind text,p_label text,p_previous text default null,p_supplier uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare org uuid; label_in text:=btrim(p_label);
begin
 if auth.uid() is null or private.store_access_mode(p_store) is distinct from 'EDIT'
    or (private.app_workspace(p_store,'suppliers','{}')->>'editable') is distinct from 'true'
 then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
 select organization_id into strict org from public.stores where id=p_store and is_active;
 if label_in is null or length(label_in)>30 or label_in ~ '[[:cntrl:]]' or p_kind not in ('nature','category')
   or label_in in ('一般進貨','設備採購','設備維修／保養','贊助','雜購','待分類','調料','酒類')
 then raise exception 'INVALID_APP_INPUT' using errcode='22023';end if;
 if p_supplier is not null then
  if p_kind<>'category' or (label_in not in ('食材','酒水','耗材','設備','其他') and not exists(
   select from private.receipt_options where organization_id=org and kind='category' and label=label_in and active))
   then raise exception 'INVALID_APP_INPUT' using errcode='22023';end if;
  update public.suppliers set updated_at=now() where id=p_supplier and organization_id=org and is_active and not is_removed;
  if not found then raise exception 'APP_FORBIDDEN' using errcode='42501';end if;
  insert into private.supplier_details(supplier_id,supplier_category,updated_by) values(p_supplier,label_in,auth.uid())
   on conflict(supplier_id) do update set supplier_category=excluded.supplier_category,updated_at=now(),updated_by=auth.uid();
  return label_in;
 end if;
 if p_previous is not null then
  update private.receipt_options set active=false where organization_id=org and kind=p_kind and label=p_previous;
  if not found then raise exception 'INVALID_APP_INPUT' using errcode='22023';end if;
 elsif label_in='' then raise exception 'INVALID_APP_INPUT' using errcode='22023';end if;
 if label_in<>'' then
  insert into private.receipt_options values(org,p_kind,label_in,true) on conflict(organization_id,kind,label) do update set active=true;
 end if;
 return label_in;
end $$;
revoke all on function public.receipt_option(uuid,text,text,text,uuid) from public,anon;
grant execute on function public.receipt_option(uuid,text,text,text,uuid) to authenticated;

do $$
declare d text; a text; z text;
begin
 d:=pg_get_functiondef('private.app_workspace(uuid,text,jsonb)'::regprocedure);
 a:=$a$'suppliers',(select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('supplier_category'$a$;
 if strpos(d,'''receipt_options''')=0 then
  if strpos(d,a)=0 then raise exception 'workspace anchor';end if;
  execute replace(d,a,$x$'receipt_options',(select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'label',label) order by label),'[]') from private.receipt_options where organization_id=v_org and active),$x$||a);
 end if;
 d:=pg_get_functiondef('private.app_management(uuid,text,jsonb)'::regprocedure);
 a:=$a$p_data->>'supplier_category' not in ('食材','酒水','耗材','')$a$;
 if strpos(d,a)>0 then
  execute replace(d,a,$x$(length(p_data->>'supplier_category')>30 or p_data->>'supplier_category' ~ '[[:cntrl:]]')$x$);
 elsif strpos(d,'length(p_data->>''supplier_category'')')=0 then raise exception 'supplier anchor';end if;

 d:=pg_get_functiondef('public.save_baihuayuan_receipt_review(uuid,uuid,jsonb,uuid)'::regprocedure);
 a:=$a$metadata-'equipment'-'discount'-'taxPolicy'<>'{}'::jsonb$a$;
 if strpos(d,a)>0 then
  execute replace(d,a,$x$metadata-'equipment'-'discount'-'taxPolicy'-'nature'-'skipPrice'<>'{}'::jsonb
   or (metadata ? 'nature' and (metadata ? 'equipment' or jsonb_typeof(metadata->'nature')<>'string'
      or length(btrim(metadata->>'nature')) not between 1 and 30 or metadata->>'nature' ~ '[[:cntrl:]]'))
   or (metadata ? 'skipPrice' and (not metadata ? 'nature' or jsonb_typeof(metadata->'skipPrice')<>'boolean'))
   or (metadata->>'nature'='贊助' and metadata->'skipPrice' is distinct from 'true'::jsonb)
   or ((b.status='COMPLETED' or current_row->>'received_at' is not null or current_row->>'finance_sent_at' is not null
      or current_row->>'checked_at' is not null or current_row->>'review_completed'='true')
      and (metadata->'nature' is distinct from current_row#>'{receipt_entry_metadata,nature}'
       or metadata->'skipPrice' is distinct from current_row#>'{receipt_entry_metadata,skipPrice}'))$x$);
 elsif strpos(d,'skipPrice')=0 then raise exception 'metadata anchor';end if;

 -- Share the existing permission checks, aliases and merge handling, without price aggregation.
 d:=pg_get_functiondef('public.get_purchase_catalog_baseline(uuid)'::regprocedure);
 a:='evidence as materialized ('; z:=', priced as materialized (';
 if strpos(d,z)<=strpos(d,a) or strpos(d,a)=0 then raise exception 'code list anchor';end if;
 d:=left(d,strpos(d,a)-1)||'matches as (select null::integer source_row,null::uuid identity,null::numeric latest_price,null::date latest_date where false) '||substr(d,strpos(d,z));
 d:=replace(d,'get_purchase_catalog_baseline(','receipt_catalog_codes(');
 d:=replace(d,'then m.latest_price else b.listed_price','then m.latest_price else null::numeric');
 d:=replace(d,'then m.latest_date else b.listed_purchase_date','then m.latest_date else null::date');
 execute d;
 revoke all on function public.receipt_catalog_codes(uuid) from public,anon;
 grant execute on function public.receipt_catalog_codes(uuid) to authenticated;

 -- Some invoice names omit the package suffix already present in the specification.
 d:=pg_get_functiondef('private.register_receipt_catalog_item(uuid,uuid,text,text,text,text,text)'::regprocedure);
 a:='(private.history_key(label) in';
 if strpos(d,'label||pack')=0 then
  if strpos(d,a)=0 then raise exception 'package anchor';end if;
  execute replace(d,'(private.history_key(b.item_name),private.history_key(coalesce(b.display_name,b.item_name)))',
   $x$(private.history_key(b.item_name),private.history_key(coalesce(b.display_name,b.item_name)),
     case when nullif(pack,'') is not null and private.history_key(label||pack)=private.history_key(b.item_name)
     then private.history_key(label) end)$x$);
 end if;
 -- Existing resolver rejects ambiguous, stopped, pending and incompatible items before registration.
 d:=pg_get_functiondef('private.sync_receipt_entry_items(uuid,jsonb)'::regprocedure);
 a:=$a$if line->'create_ingredient'='true'::jsonb then$a$;
 if strpos(d,a)>0 then
  d:=replace(d,a,$x$if line->'create_ingredient'='true'::jsonb or
      (coalesce(p_account#>>'{receipt_entry_metadata,skipPrice}','false')<>'true'
       and not (p_account->'receipt_entry_metadata' ? 'equipment')) then$x$);
  d:=replace(d,'    insert into private.receipt_entry_items',$x$    if p_account#>>'{receipt_entry_metadata,skipPrice}'='true' then
      if coalesce((line->>'create_ingredient')::boolean,false) then
       perform private.register_receipt_catalog_item(batch.store_id,ingredient,p_account->>'supplier_name',item_name,product_spec,unit_name,line->>'category');
      end if;
      continue;
    end if;
    insert into private.receipt_entry_items$x$);
  execute d;
 elsif strpos(d,'skipPrice')=0 then raise exception 'register anchor';end if;
 d:=pg_get_functiondef('private.sync_ingredient_prices(uuid,uuid)'::regprocedure);
 a:='(p_batch is null or b.id=p_batch)';
 if strpos(d,'skipPrice')=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>3 then raise exception 'price anchors';end if;
  execute replace(d,a,a||$x$ and not exists(select from private.receipt_account_edits opt where opt.batch_id=b.id and opt.entry_metadata->>'skipPrice'='true')$x$);
 end if;
 d:=pg_get_viewdef('private.live_ingredient_receipt_prices'::regclass,true);
 if strpos(d,'skipPrice')=0 then
  -- Apply the same exclusion to both sides of UNION.
  a:='WHERE d.batch_id = b.id';
  if (length(d)-length(replace(d,a,'')))/length(a)<>2 then raise exception 'live view anchors';end if;
  d:=replace(d,'FROM private.receipt_duplicate_links d',$x$FROM (select batch_id from private.receipt_duplicate_links union all select batch_id from private.receipt_account_edits where entry_metadata->>'skipPrice'='true') d$x$);
  if strpos(d,'skipPrice')=0 then raise exception 'live price exclusion';end if;
  execute 'create or replace view private.live_ingredient_receipt_prices as '||d;
 end if;
end $$;
