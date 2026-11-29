-- Preserve the physical stock before and after a count posts, so reopening can
-- undo just that posting if no later stock operation has consumed it.
create table private.count_stock_revisions (
  session_id uuid primary key references public.inventory_count_sessions(id),
  completed_at timestamptz not null,
  before_stock jsonb not null,
  after_stock jsonb
);
alter table private.count_stock_revisions enable row level security;
revoke all on private.count_stock_revisions from public, anon, authenticated;

create function private.count_stock_state(p_store uuid, p_products uuid[])
returns jsonb language sql volatile set search_path = '' as $$
  select jsonb_build_object(
    'positions', coalesce((select jsonb_agg(to_jsonb(p) order by p.id)
      from private.stock_positions p where p.store_id = p_store and p.product_id = any(p_products)), '[]'),
    'initialized', coalesce((select jsonb_agg(to_jsonb(i) order by i.product_id, i.unit)
      from private.stock_initialized i where i.store_id = p_store and i.product_id = any(p_products)), '[]')
  );
$$;

create function private.capture_count_stock_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  products uuid[];
  product uuid;
  stock jsonb;
begin
  if new.status not in ('REVIEWING', 'CLOSED') or old.status in ('REVIEWING', 'CLOSED')
    or new.completed_at is null or not private.feature_scope(new.store_id) then
    return new;
  end if;

  select array_agg(distinct e.product_id order by e.product_id) into products
  from private.current_count_entries e where e.session_id = new.id;
  if tg_argv[0] = 'before' then
    foreach product in array coalesce(products, '{}'::uuid[]) loop
      perform pg_advisory_xact_lock(hashtextextended('stock:' || new.store_id::text || product::text, 0));
    end loop;
    stock := private.count_stock_state(new.store_id, products);
    insert into private.count_stock_revisions(session_id, completed_at, before_stock)
      values(new.id, new.completed_at, stock)
      on conflict (session_id) do update
      set completed_at = excluded.completed_at, before_stock = excluded.before_stock, after_stock = null;
  else
    update private.count_stock_revisions
      set after_stock = private.count_stock_state(new.store_id, products)
      where session_id = new.id;
  end if;
  return new;
end;
$$;

-- PostgreSQL runs triggers of the same kind in name order.
create trigger stock_count_a_capture after update of status on public.inventory_count_sessions
  for each row execute function private.capture_count_stock_revision('before');
create trigger stock_count_z_capture after update of status on public.inventory_count_sessions
  for each row execute function private.capture_count_stock_revision('after');

create function public.reopen_pilot_count_session(p_session_id uuid, p_completed_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.inventory_count_sessions;
  revision private.count_stock_revisions;
  products uuid[];
  product uuid;
  stock jsonb;
  restored integer;
begin
  select * into s from public.inventory_count_sessions where id = p_session_id;
  if auth.uid() is null or not found or not private.feature_scope(s.store_id)
    or coalesce(private.app_role(s.store_id), '') not in ('SUPERVISOR', 'OWNER') then
    raise exception 'STORE_MANAGER_REQUIRED' using errcode = '42501';
  end if;
  perform private.assert_store_editable(s.store_id);

  -- Use the same lock order as start_pilot_count.
  perform 1 from public.stores where id = s.store_id for update;
  select * into strict s from public.inventory_count_sessions where id = p_session_id for update;
  if p_completed_at is not null and s.status = 'IN_PROGRESS' and exists (
    select 1 from public.audit_logs a where a.entity_type = 'inventory_count_session'
      and a.entity_id = s.id::text and a.action = 'COUNT_REOPENED'
      and a.old_value->'completed_at' = to_jsonb(p_completed_at)
  ) then
    return jsonb_build_object('status', 'IN_PROGRESS', 'replayed', true);
  end if;
  if s.status not in ('REVIEWING', 'CLOSED') or p_completed_at is null
    or s.completed_at is distinct from p_completed_at then
    raise exception 'COUNT_SESSION_CHANGED' using errcode = '40001';
  end if;
  if exists (select 1 from public.inventory_count_sessions later
    where later.store_id = s.store_id and later.id <> s.id
      and (later.started_at >= s.started_at or later.status in ('DRAFT', 'IN_PROGRESS')
        or later.completed_at >= s.completed_at)) then
    raise exception 'COUNT_LATER_SESSION_EXISTS' using errcode = '22023';
  end if;
  if s.paper_completed_at is not null
    or exists (select 1 from private.inventory_month_closures where session_id = s.id)
    or exists (select 1 from private.inventory_month_quantity_adjustments where session_id = s.id)
    or exists (select 1 from private.spot_checks where source_id = s.id)
    or exists (select 1 from public.inventory_count_discrepancies where session_id = s.id and status <> 'PENDING')
    or exists (select 1 from private.current_count_entries where session_id = s.id and entry_type <> 'INITIAL_COUNT') then
    raise exception 'COUNT_HAS_FOLLOW_UP' using errcode = '22023';
  end if;

  select array_agg(distinct e.product_id order by e.product_id) into products
  from private.current_count_entries e where e.session_id = s.id;
  foreach product in array coalesce(products, '{}'::uuid[]) loop
    perform pg_advisory_xact_lock(hashtextextended('stock:' || s.store_id::text || product::text, 0));
  end loop;
  select * into revision from private.count_stock_revisions r
    where r.session_id = s.id and r.completed_at = s.completed_at;
  stock := private.count_stock_state(s.store_id, products);
  if revision.session_id is null then
    -- Historical completions have no saved physical stock to restore.
    if stock->'initialized' <> '[]'::jsonb or stock->'positions' <> '[]'::jsonb then
      raise exception 'COUNT_STOCK_HISTORY_MISSING' using errcode = '22023';
    end if;
  elsif revision.after_stock is distinct from stock then
    raise exception 'COUNT_STOCK_CHANGED' using errcode = '22023';
  elsif revision.before_stock is distinct from stock then
    delete from private.stock_positions p
      where p.store_id = s.store_id and p.product_id = any(products)
        and not exists (select 1 from jsonb_to_recordset(revision.before_stock->'positions') old(id uuid) where old.id = p.id);
    update private.stock_positions p set
      quantity = old.quantity, revision = p.revision + 1, updated_at = clock_timestamp()
      from jsonb_to_recordset(revision.before_stock->'positions') old(id uuid, quantity numeric, revision integer)
      where p.id = old.id and p.revision <> old.revision;
  end if;

  insert into private.count_zone_revisions(session_id, zone_id, completed_at, reopened_by)
    select s.id, g.zone_id, clock_timestamp(), auth.uid()
    from public.count_zone_progress g where g.session_id = s.id and g.status = 'COMPLETED';
  insert into public.count_drafts(organization_id, session_id, zone_id, product_id, quantity, unit, entered_by, entered_at, updated_at, note)
    select distinct on (e.zone_id, e.product_id)
      e.organization_id, e.session_id, e.zone_id, e.product_id, e.quantity, e.unit,
      e.entered_by, e.entered_at, clock_timestamp(), e.note
    from private.current_count_entries e where e.session_id = s.id
    order by e.zone_id, e.product_id, e.entered_at desc, e.id desc
    on conflict (session_id, zone_id, product_id) do update
      set quantity = excluded.quantity, note = coalesce(excluded.note, count_drafts.note),
        updated_at = excluded.updated_at;
  get diagnostics restored = row_count;
  insert into private.count_superseded_entries(entry_id, session_id, zone_id, completed_at)
    select e.id, s.id, e.zone_id, r.completed_at
    from private.current_count_entries e
    join lateral (select z.completed_at from private.count_zone_revisions z
      where z.session_id = s.id and z.zone_id = e.zone_id order by z.completed_at desc limit 1) r on true
    where e.session_id = s.id;

  insert into public.audit_logs(organization_id, store_id, user_id, entity_type, entity_id, action, old_value, new_value)
    values(s.organization_id, s.store_id, auth.uid(), 'inventory_count_session', s.id::text, 'COUNT_REOPENED',
      jsonb_build_object('status', s.status, 'completed_at', s.completed_at,
        'unobserved', (select jsonb_agg(to_jsonb(u)) from private.count_unobserved u where u.session_id = s.id),
        'discrepancies', (select jsonb_agg(to_jsonb(d)) from public.inventory_count_discrepancies d where d.session_id = s.id)),
      jsonb_build_object('status', 'IN_PROGRESS', 'restored', restored));
  delete from private.count_unobserved where session_id = s.id;
  delete from public.inventory_count_discrepancies where session_id = s.id;
  update public.count_zone_progress set status = 'IN_PROGRESS', completed_at = null, completed_by = null
    where session_id = s.id and status = 'COMPLETED';
  update public.inventory_count_sessions set status = 'IN_PROGRESS', completed_at = null where id = s.id;
  return jsonb_build_object('status', 'IN_PROGRESS', 'restored', restored);
end;
$$;

revoke all on function private.count_stock_state(uuid, uuid[]), private.capture_count_stock_revision() from public, anon, authenticated;
revoke all on function public.reopen_pilot_count_session(uuid, timestamptz) from public, anon;
grant execute on function public.reopen_pilot_count_session(uuid, timestamptz) to authenticated;
notify pgrst, 'reload schema';
