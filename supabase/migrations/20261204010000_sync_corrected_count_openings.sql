create view private.corrected_count_totals with (security_invoker=true) as
with latest as (
 select distinct on (s.id,e.zone_id,e.product_id)
 s.store_id,s.id as session_id,s.completed_at,e.product_id,
 coalesce(d.quantity,e.quantity) as qty, coalesce(d.unit,e.unit) as unit
 from public.inventory_count_sessions s
 join private.current_count_entries e on e.session_id=s.id
 left join private.count_detail_edits d on d.entry_id=e.id
 where s.completed_at is not null and s.status in ('REVIEWING','CLOSED')
 and e.observation_state='COUNTED' and e.quantity is not null
 order by s.id,e.zone_id,e.product_id,(e.entry_type<>'INITIAL_COUNT') desc,e.created_at desc,e.id desc
)
select store_id,session_id,completed_at,product_id,min(unit) as unit,
 case when min(unit)=max(unit) then sum(qty)
 when bool_and(unit in ('克','公克','公斤','g','kg')) then
 sum(qty*case when unit in ('公斤','kg') then 1000 else 1 end)
 /case when min(unit) in ('公斤','kg') then 1000::numeric else 1 end end as quantity
from latest group by store_id,session_id,completed_at,product_id;

-- Present comparisons in the receiving form's unit. Never overwrite its drafts.
create view private.effective_count_openings with (security_invoker=true) as
select b.session_id,b.product_id,
 case when prev.session_id is null then b.quantity
 when target.unit=prev.unit then prev.quantity
 when target.unit in ('克','公克','公斤','g','kg') and prev.unit in ('克','公克','公斤','g','kg')
 then prev.quantity*case when prev.unit in ('公斤','kg') then 1000 else 1 end
 /case when target.unit in ('公斤','kg') then 1000::numeric else 1 end end as quantity,
 coalesce(prev.completed_at,b.confirmed_at) as confirmed_at
from private.count_opening_snapshots b
join public.inventory_count_sessions s on s.id=b.session_id
left join lateral (
 select t.* from private.corrected_count_totals t
 where t.store_id=s.store_id and t.product_id=b.product_id and t.session_id<>s.id and t.completed_at<=s.started_at
 order by t.completed_at desc,t.session_id desc limit 1
) prev on true
left join lateral (
 select case when min(z->>'unit')=max(z->>'unit') then min(z->>'unit') end as unit
 from jsonb_array_elements(s.snapshot->'zones') z where z->>'product_id'=b.product_id::text
) target on true;
revoke all on private.corrected_count_totals,private.effective_count_openings from public,anon,authenticated;
do $$
declare src text; fn regprocedure; a int; b int;
begin
 src:=pg_get_functiondef('public.get_pilot_inventory_catalog(uuid)'::regprocedure);
 a:=strpos(src,'counted_rows as ('); b:=strpos(src,'items as (');
 if a=0 or b<=a then raise exception 'Unexpected catalog';end if;
 execute left(src,a-1)||'last_counts as (
 select distinct on (product_id) product_id,quantity,unit
 from private.corrected_count_totals where store_id=p_store_id
 order by product_id,completed_at desc,session_id desc
 ), '||substr(src,b);
 foreach fn in array array['private.finish_count(uuid,text,boolean)'::regprocedure,'public.complete_pilot_count_zone(uuid,uuid)'::regprocedure,'public.get_pilot_count_details(uuid)'::regprocedure] loop
 src:=pg_get_functiondef(fn);
 if strpos(src,'private.count_opening_snapshots')=0 then raise exception 'Unexpected opening reader %',fn;end if;
 execute replace(src,'private.count_opening_snapshots','private.effective_count_openings');
 end loop;
end $$;