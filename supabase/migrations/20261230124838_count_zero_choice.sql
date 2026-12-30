-- Store one answer in this session only. Leave quantities and staff notes intact.
create or replace function public.decide_count_zero(p_store_id uuid,p_session_id uuid,p_product_id uuid,p_choice text,p_versions jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  cs public.inventory_count_sessions;
  answer jsonb;
  versions jsonb;
begin
  if not coalesce(private.can_count_inline(p_store_id),false) then
    raise exception 'STORE_COUNTER_REQUIRED' using errcode='42501';
  end if;
  perform private.assert_store_editable(p_store_id);
  if p_choice is null or p_choice not in ('keep','remove') or p_product_id is null then
    raise exception 'INVALID_ZERO_CHOICE';
  end if;
  perform 1 from public.stores where id=p_store_id for update;
  select * into cs from public.inventory_count_sessions
    where id=p_session_id and store_id=p_store_id and status in ('DRAFT','IN_PROGRESS') for update;
  if not found then raise exception 'COUNT_SESSION_NOT_ACTIVE'; end if;
  answer:=cs.snapshot->'zero_choices'->(p_product_id::text);
  if answer is not null then return answer; end if;
  if not exists(select from jsonb_array_elements(cs.snapshot->'zones') x where x->>'product_id'=p_product_id::text)
    or exists(select from jsonb_array_elements(cs.snapshot->'zones') x
      where x->>'product_id'=p_product_id::text and not exists(
        select from public.count_drafts d where d.session_id=cs.id and d.product_id=p_product_id
          and d.zone_id=(x->>'zone_id')::uuid and d.quantity=0))
  then raise exception 'COUNT_FIELD_ZERO_REQUIRED'; end if;
  select coalesce(jsonb_object_agg(zone_id::text,updated_at),'{}') into versions
    from public.count_drafts where session_id=cs.id and product_id=p_product_id;
  if versions is distinct from p_versions then raise exception 'COUNT_FIELD_CHANGED'; end if;
  answer:=jsonb_build_object('choice',p_choice);
  if p_choice='remove' then
    answer:=answer || public.app_operation(p_store_id,'count.field-remove',
      jsonb_build_object('session_id',cs.id,'product_id',p_product_id,'versions',versions),gen_random_uuid());
  end if;
  update public.inventory_count_sessions set snapshot=jsonb_set(snapshot,'{zero_choices}',
    coalesce(snapshot->'zero_choices','{}')||jsonb_build_object(p_product_id::text,answer)) where id=cs.id;
  return answer;
end $$;
revoke all on function public.decide_count_zero(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.decide_count_zero(uuid,uuid,uuid,text,jsonb) to authenticated;
