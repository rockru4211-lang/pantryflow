-- Preserve receipt spelling and identifiers. Only future selections use the shared title.
create table if not exists private.catalog_previous_names (
 organization_id uuid not null, source_row integer not null, title text not null,
 primary key(organization_id,source_row,title)
);
alter table private.catalog_previous_names enable row level security;
revoke all on private.catalog_previous_names from public, anon, authenticated;

-- Patch in place to retain current grants, tenant checks, locks and revision checks.
do $migration$
declare f regprocedure; src text; needle text; change text;
begin
 f:='public.manage_purchase_catalog_item(uuid,integer,integer,text,jsonb)'::regprocedure;
 src:=pg_get_functiondef(f);
 needle:=$q$set display_name=case when new_category='酒水' then null else new_name end,display_category=new_category,$q$;
 change:=$q$set display_name=nullif(new_name,item_name),display_category=new_category,$q$;
 if strpos(src,needle)>0 then
  src:=replace(src,needle,change);
  -- An older wine alias form sends the original spelling back. Keep its shared title.
  src:=replace(src,$q$new_name:=btrim(p_values->>'display_name');$q$,
   $q$new_name:=btrim(p_values->>'display_name');
   if p_values->>'category'='酒水' and not(p_values?'shared_title') then
    select coalesce(display_name,item_name) into new_name from private.purchase_catalog_baseline where organization_id=org and source_row=p_row;
   end if;
   insert into private.catalog_previous_names(organization_id,source_row,title)
    select org,p_row,display_name from private.purchase_catalog_baseline
    where organization_id=org and source_row=p_row and display_name<>item_name and display_name<>new_name
    on conflict do nothing;$q$);
  execute src;
 elsif strpos(src,change)=0 then raise exception 'Unexpected catalog editor version';end if;

 foreach f in array array['public.get_purchase_catalog_baseline(uuid)'::regprocedure,'public.receipt_catalog_codes(uuid)'::regprocedure] loop
  src:=pg_get_functiondef(f);
  needle:=$q$'catalog_aliases',coalesce(f.aliases,'[]'::jsonb)$q$;
  change:=$q$'catalog_aliases',coalesce(f.aliases,'[]'::jsonb)||coalesce((select a.names from former_titles a where a.rid=p.rid),'[]'::jsonb)$q$;
  if strpos(src,change)=0 then
   if strpos(src,needle)=0 then raise exception 'Unexpected catalog reader version';end if;
   src:=replace(src,$q$), families as ($q$,$q$), former_titles as materialized (
    select coalesce(e.merged_into,e.source_row) rid,jsonb_agg(distinct jsonb_build_object('name',h.title)) names
    from entries e join private.catalog_previous_names h using(organization_id,source_row) where e.removed_at is null group by 1
   ), families as ($q$);
   if strpos(src,'former_titles as materialized')=0 then raise exception 'Unexpected alias source';end if;
   execute replace(src,needle,change);
  end if;
 end loop;

 foreach f in array array['private.cp_evidence(uuid,uuid[])'::regprocedure,'private.cp_market_evidence(uuid,uuid[])'::regprocedure] loop
  src:=pg_get_functiondef(f);
  needle:='(values(b.item_name),(b.display_name)) n(label)';
  change:='(select b.item_name union all select b.display_name union all select h.title from private.catalog_previous_names h where h.organization_id=b.organization_id and h.source_row=b.source_row) n(label)';
  if strpos(src,change)=0 then
   if strpos(src,needle)=0 then raise exception 'Unexpected price evidence version';end if;
   execute replace(src,needle,change);
  end if;
 end loop;
end
$migration$;
