-- Keep purchase evidence immutable. Resolve labels on read, scoped to the requested store.
do $migration$
declare f regprocedure; src text;
begin
 f:='private.decorate_purchase_packs(uuid,jsonb)'::regprocedure;
 src:=pg_get_functiondef(f);
 src:=replace(src,'regexp_replace(b.item_name,','regexp_replace(coalesce(nullif(b.display_name,''''),b.item_name),');
 if src not like '%regexp_replace(coalesce(nullif(b.display_name,%' then raise exception 'pack definition changed'; end if;
 execute src;

 f:='public.receipt_catalog_codes(uuid)'::regprocedure;
 src:=pg_get_functiondef(f);
 if position('private.decorate_purchase_packs' in src)=0 then
  src:=replace(src,'return (','return private.decorate_purchase_packs(org,(');
  src:=replace(src,E'\n );\nend',E'\n ));\nend');
  if position('return private.decorate_purchase_packs' in src)=0 then raise exception 'catalog definition changed'; end if;
  execute src;
 end if;

 f:='public.inventory_catalog_links(uuid,jsonb)'::regprocedure;
 src:=pg_get_functiondef(f);
 if position('private.catalog_previous_names' in src)=0 then
  src:=replace(src,$q$'item_name',b.item_name,$q$,$q$'item_name',b.item_name,'display_name',b.display_name,$q$);
  src:=replace(src,$q$'catalog_aliases',coalesce(a.aliases,'[]'::jsonb)$q$,$q$'catalog_aliases',coalesce(a.aliases,'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('name',h.title)) from private.catalog_previous_names h where h.organization_id=b.organization_id and h.source_row=b.source_row),'[]'::jsonb)$q$);
  if position('private.catalog_previous_names' in src)=0 or position('b.display_name' in src)=0 then raise exception 'inventory definition changed'; end if;
  execute src;
 end if;

 f:='public.get_count_ingredient_names(uuid)'::regprocedure;
 src:=pg_get_functiondef(f);
 if position('cp_titles as materialized' in src)=0 then
  src:=replace(src,'), links as materialized (',$q$), cp_matches as materialized (
   select p.product_id,min(b.source_row) source_row
   from products p
   join private.ingredient_aliases a on a.store_id=p.store_id and a.source_key='p:'||p.product_id::text
   join private.ingredient_masters m on m.id=a.ingredient_id and m.store_id=p.store_id
   join private.purchase_catalog_baseline b on b.organization_id=p.organization_id
      and b.catalog_ingredient_id=coalesce(m.canonical_ingredient_id,m.id)
   where not b.archived and b.removed_at is null and b.merged_into is null and b.catalog_code ~ '^CP-[0-9]+$'
   group by p.product_id having count(distinct b.source_row)=1
  ), cp_titles as materialized (
   select p.product_id,coalesce(parent.catalog_code,b.catalog_code) cp,
    coalesce(regexp_replace(coalesce(parent.display_name,parent.item_name),'[[:space:]]*[0-9]+[[:space:]]*'||pack.piece_unit||'[[:space:]]*$','','i'),b.display_name,b.item_name) title,
    coalesce(nullif(trim(b.store_aliases->>p_store_id::text),''),nullif(trim(parent.store_aliases->>p_store_id::text),'')) local_alias,
    b.item_name original_title,
    array(select h.title from private.catalog_previous_names h where h.organization_id=p.organization_id and h.source_row in (b.source_row,parent.source_row)) former
   from products p
   join public.products pr on pr.id=p.product_id
   left join cp_matches cm on cm.product_id=p.product_id
   left join private.inventory_catalog_links ic on ic.store_id=p.store_id and ic.product_id=p.product_id and ic.organization_id=p.organization_id
   join private.purchase_catalog_baseline b on b.organization_id=p.organization_id and
    (b.source_row=ic.source_row or (ic.source_row is null and case when pr.product_code ~ '^CP-[0-9]+$' then pr.product_code=b.catalog_code else b.source_row=cm.source_row end))
   left join private.catalog_packs pack on pack.organization_id=b.organization_id and pack.source_row=b.source_row
   left join private.purchase_catalog_baseline parent on parent.organization_id=b.organization_id and parent.source_row=pack.primary_row
      and not parent.archived and parent.removed_at is null and parent.merged_into is null
   where not b.archived and b.removed_at is null and b.merged_into is null and b.catalog_code ~ '^CP-[0-9]+$'
  ), links as materialized ($q$);
  src:=replace(src,$q$'code',coalesce(s.code,''),$q$,$q$'code',coalesce(cp.cp,s.code,''),'catalog_name',cp.title,$q$);
  src:=replace(src,$q$'count_name',coalesce((select$q$,$q$'count_name',coalesce(cp.local_alias,(select$q$);
  src:=replace(src,$q$l.product_id=s.product_id),''),$q$,$q$l.product_id=s.product_id),cp.title,''),$q$);
  src:=replace(src,$q$'receipt_name',s.receipt_name,$q$,$q$'receipt_name',coalesce(cp.title,s.receipt_name),$q$);
  src:=replace(src,' ) names)))',$q$  union select unnest(cp.former)
  union select cp.original_title where cp.original_title is not null
  union select s.receipt_name where s.receipt_name is not null
 ) names)))$q$);
  src:=replace(src,'from identities i full join','from (select product_id,code,receipt_name from identities union all select product_id,null,null from cp_titles where not exists(select from identities i where i.product_id=cp_titles.product_id)) i full join');
  src:=replace(src,'using(product_id)) s;', 'using(product_id)) s left join cp_titles cp on cp.product_id=s.product_id;');
  if position('cp_titles as materialized' in src)=0 or position('left join cp_titles' in src)=0 or position('cp.local_alias' in src)=0 or position('unnest(cp.former)' in src)=0 then raise exception 'count definition changed'; end if;
  execute src;
 end if;
end $migration$;
