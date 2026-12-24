-- Resolve the latest eligible receipt against active CP identities in this store only.
-- Both the list and the existing write guard call this function. No product or count edits.
do $migration$
declare
 f regprocedure:='private.receipt_count_candidates(uuid,date)'::regprocedure;
 d text:=pg_get_functiondef(f);
 head text:=$anchor$
 )
 select coalesce(jsonb_agg(to_jsonb(q) order by q.receipt_date desc,q.name,q.id),'[]'::jsonb) from (
  select distinct on(p.id) p.id,$anchor$;
 tail text:=$anchor$ ) q
$function$$anchor$;
begin
 if position('cp_index as materialized' in d)>0 then return; end if;
 if position(head in d)=0 or position(tail in d)=0 then raise exception 'Unexpected candidate definition'; end if;
 d:=replace(d,head,$sql$
 ), cp_index as materialized (
  select b.source_row,b.catalog_code,b.catalog_ingredient_id,
    private.history_key(b.supplier_name) vendor, private.history_key(b.item_name) title,
    private.history_key(b.display_name) display_title,
    private.purchase_unit_key(coalesce(b.display_unit,b.purchase_unit)) unit_key,
    private.cp_spec(coalesce(b.display_specification,b.specification)) spec_key
  from private.purchase_catalog_baseline b join public.stores st on st.organization_id=b.organization_id
  where st.id=p_store and b.removed_at is null and not b.archived and b.merged_into is null
    and b.catalog_code ~ '^CP-[0-9]+$'
 ), store_codes as materialized (
  select distinct c.catalog_code from assigned a
  join public.products pr on pr.id=a.product_id
  left join private.inventory_catalog_links l on l.store_id=p_store and l.product_id=a.product_id and l.organization_id=pr.organization_id
  join cp_index c on case when l.source_row is not null then c.source_row=l.source_row else c.catalog_code=pr.product_code end
  union
  select min(c.catalog_code) from ingredient_assignments ia join cp_index c on c.catalog_ingredient_id=ia.id
  group by ia.id having count(distinct c.catalog_code)=1
 ), latest as materialized (
  select distinct on(p.id) p.ingredient_id,p.id,$sql$);
 d:=replace(d,tail,$sql$ ), keys as materialized (
  select l.id,private.history_key(l.supplier) vendor,private.purchase_unit_key(l.purchase_unit) unit_key,
    private.cp_spec(l.specification) spec_key,private.history_key(l.receipt_name) title,
    private.history_key(l.receipt_name||l.specification) full_title from latest l
 ), resolved as (
  select q.*,hit.cp from latest q join keys k on k.id=q.id
  cross join lateral (
   select case when count(distinct x.catalog_code)=1 then min(x.catalog_code) end cp
   from (
    select c.catalog_code from cp_index c
    where c.catalog_ingredient_id::text=q.ingredient_id or (
      c.vendor<>'' and c.vendor=k.vendor
      and c.unit_key=k.unit_key
      and coalesce(c.spec_key,'')=coalesce(k.spec_key,'')
      and (k.title in (c.title,c.display_title)
        or (nullif(trim(q.specification),'') is not null and
            k.full_title in (c.title,c.display_title)))
    )
    order by case when c.catalog_ingredient_id::text=q.ingredient_id then 0 else 1 end
    fetch first 1 row with ties
   ) x
  ) hit
 )
 select coalesce(jsonb_agg(to_jsonb(r)-'cp'-'ingredient_id' order by r.receipt_date desc,r.name,r.id),'[]'::jsonb)
 from resolved r where not exists(select from store_codes sc where sc.catalog_code=r.cp)
$function$$sql$);
 execute d;
end
$migration$;
