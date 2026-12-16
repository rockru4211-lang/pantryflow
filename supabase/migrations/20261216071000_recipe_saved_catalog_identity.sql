-- Return exact catalog identities with saved recipes, independently of price loading.
do $patch$
declare
 definition text := pg_get_functiondef('private.recipe_workspace_saved(uuid)'::regprocedure);
 anchor text := $sql$return jsonb_build_object('recipes',cards,$sql$;
begin
 if strpos(definition, 'recipeCatalogById')>0 then return; end if;
 if strpos(definition,anchor)=0 then raise exception 'unexpected saved recipe reader'; end if;
 definition:=replace(definition,anchor,anchor||$sql$
 'recipeCatalogById',coalesce((
  with used as materialized (
   select distinct line->>'ingredient_id' as id
   from private.recipe_cards c
   cross join lateral jsonb_array_elements(c.document->'lines') line
   where c.store_id=s and line->>'ingredient_id' is not null
  ), linked as materialized (
   select u.id, private.shared_ingredient_id(m.id) as shared_id, st.organization_id
   from used u join private.ingredient_masters m on m.id::text=u.id and m.store_id=s
   join public.stores st on st.id=m.store_id
  ), matches as (
   select l.id,min(b.catalog_code) as code
   from linked l join private.purchase_catalog_baseline b
    on b.organization_id=l.organization_id and b.catalog_ingredient_id=l.shared_id
   where not b.archived and b.catalog_code ~ '^CP-[0-9]+$'
   group by l.id having count(distinct b.catalog_code)=1
  )
  select jsonb_object_agg(id,code) from matches
 ),'{}'::jsonb),$sql$);
 execute definition;
end $patch$;
