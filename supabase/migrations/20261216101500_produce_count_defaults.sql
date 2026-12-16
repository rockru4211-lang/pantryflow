-- Keep eligibility independent of price analysis and existing store zone assignments.
alter table private.catalog_price_modes
 drop constraint catalog_price_modes_scope_check,
 drop constraint catalog_price_modes_mode_check,
 add constraint catalog_price_modes_scope_check check(scope in ('items','suppliers','counts')),
 add constraint catalog_price_modes_mode_check check(case when scope='counts'
  then mode in ('納入盤點','排除盤點') else mode in ('一般食材','蔬果時價','酒水') end);

do $$
declare src text:=pg_get_functiondef('public.receipt_option(uuid,text,text,text,uuid)'::regprocedure);
begin
 if strpos(src,$a$'食材','酒水','耗材','設備','其他'$a$)=0 then raise exception 'Missing supplier categories';end if;
 execute replace(src,$a$'食材','酒水','耗材','設備','其他'$a$,$a$'食材','蔬果類','酒水','耗材','設備','其他'$a$);
end $$;

create or replace function public.catalog_price_modes(p_store_id uuid,p_scope text default null,p_label text default null,p_mode text default null,p_revision int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; prev private.catalog_price_modes;
begin
 if auth.uid() is null or not coalesce(private.recipe_allowed(p_store_id) and private.office_data_access(p_store_id),false)
 then raise insufficient_privilege;end if;
 select organization_id into org from public.stores where id=p_store_id and name in ('BeApe','Gras') and is_active;
 if org is null then raise insufficient_privilege;end if;
 if p_scope is not null then
  if not coalesce(private.recipe_allowed(p_store_id,true) and private.store_access_mode(p_store_id)='EDIT',false)
  then raise insufficient_privilege;end if;
  if p_scope not in ('items','suppliers','counts') or
     (case when p_scope='counts' then p_mode not in ('納入盤點','排除盤點')
       else p_mode not in ('一般食材','蔬果時價','酒水') end)
   or not exists(select from private.purchase_catalog_baseline b where b.organization_id=org and b.removed_at is null and not b.archived
    and b.catalog_code ~ '^CP-[0-9]+$' and (case when p_scope in ('items','counts') then b.catalog_code else b.supplier_name end)=p_label)
  then raise exception 'INVALID_MODE' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text||p_scope||p_label,0));
  select * into prev from private.catalog_price_modes where org_id=org and scope=p_scope and label=p_label;
  if prev.mode is distinct from p_mode then
   if coalesce(prev.revision,0) is distinct from p_revision then raise exception 'STALE_MODE' using errcode='40001';end if;
   insert into private.catalog_price_modes(org_id,scope,label,mode,updated_by) values(org,p_scope,p_label,p_mode,auth.uid())
   on conflict(org_id,scope,label) do update set mode=excluded.mode,revision=prev.revision+1,updated_by=auth.uid(),updated_at=now();
  end if;
 end if;
 return (select jsonb_build_object('items',coalesce(jsonb_object_agg(label,v) filter(where scope='items'),'{}'),
   'suppliers',coalesce(jsonb_object_agg(label,v) filter(where scope='suppliers'),'{}'),
   'counts',coalesce(jsonb_object_agg(label,v) filter(where scope='counts'),'{}'),
   'produce',coalesce((select jsonb_agg(distinct s.name) from public.suppliers s join private.supplier_details d on d.supplier_id=s.id
    where s.organization_id=org and d.supplier_category='蔬果類' and s.is_active),'[]'),
   'wine',coalesce((select jsonb_agg(distinct s.name) from public.suppliers s join private.supplier_details d on d.supplier_id=s.id
    where s.organization_id=org and d.supplier_category='酒水' and s.is_active),'[]'))
  from (select label,scope,jsonb_build_object('mode',mode,'revision',revision) v from private.catalog_price_modes where org_id=org) prefs);
end $$;
revoke all on function public.catalog_price_modes(uuid,text,text,text,int) from public,anon,authenticated;
grant execute on function public.catalog_price_modes(uuid,text,text,text,int) to authenticated;
notify pgrst,'reload schema';

-- Patch only the produce condition. Both list and add recheck this same monthly query.
do $$
declare src text:=pg_get_functiondef('private.receipt_count_candidates(uuid,date)'::regprocedure);
 first_pos int:=strpos(src,'    and not (coalesce(trim(p.category)');
 last_pos int:=strpos(src,'    and not exists(select 1 from private.receipt_duplicate_links');
begin
 if first_pos=0 or last_pos<=first_pos then raise exception 'Missing monthly count filter';end if;
 execute overlay(src placing $filter$
    and coalesce(case when exists(select from private.catalog_price_modes cm where cm.org_id=st.organization_id and cm.scope='counts' and cm.mode is not null) then (
      -- Prefer a bound CP identity. For older receipts accept only one unambiguous vendor/name/pack.
      select case when count(*)=1 then min(m.mode)='納入盤點' end
      from (
        select b.catalog_code,
         case when b.catalog_ingredient_id::text=s.line->>'ingredient_id' then 1 else 2 end priority
        from private.purchase_catalog_baseline b
        where b.organization_id=st.organization_id and b.removed_at is null and not b.archived
         and b.merged_into is null and b.catalog_code like 'CP-%'
         and (b.catalog_ingredient_id::text=s.line->>'ingredient_id' or (
          private.history_key(b.supplier_name)=private.history_key(s.supplier)
          and private.history_key(coalesce(nullif(s.line->>'supplier_item_name',''),nullif(s.line->>'product_name',''),p.name))
              in (private.history_key(b.item_name),private.history_key(b.display_name))
          and (nullif(s.purchase_unit,'') is null or private.purchase_unit_key(coalesce(b.display_unit,b.purchase_unit))=private.purchase_unit_key(s.purchase_unit))
          and (nullif(coalesce(s.line->>'supplier_item_specification',s.line->>'specification',s.specification),'') is null
           or private.cp_spec(coalesce(b.display_specification,b.specification))=private.cp_spec(coalesce(s.line->>'supplier_item_specification',s.line->>'specification',s.specification)))
         ))
        order by priority fetch first 1 row with ties
      ) cp left join private.catalog_price_modes m on m.org_id=st.organization_id and m.scope='counts' and m.label=cp.catalog_code
    ) end, not (
      coalesce(trim(p.category),'') in ('蔬果','蔬果類','水果','水果類','蔬菜','蔬菜類')
      or coalesce(trim(s.line->>'category'),'') in ('蔬果','蔬果類','水果','水果類','蔬菜','蔬菜類')
      or exists(select from private.supplier_details sd where sd.supplier_id=coalesce(s.supplier_id,private.supplier_identity(st.organization_id,s.supplier))
        and sd.supplier_category='蔬果類')
      or (coalesce(trim(p.category),'') in ('','其他','食材','未分類')
        and coalesce(trim(s.line->>'category'),'') in ('','其他','食材','未分類')
        and coalesce(trim(s.supplier),'') in ('雄泉','雄泉鮮食'))
    ))
$filter$ from first_pos for last_pos-first_pos);
end $$;
