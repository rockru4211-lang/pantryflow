-- The reviewed starting list is organization-owned. It is separate from
-- store-scoped cost and inventory records until an identity is confirmed.
create table private.purchase_catalog_baseline (
  organization_id uuid not null references public.organizations(id),
  source_row integer not null check (source_row > 0),
  supplier_name text not null check (length(btrim(supplier_name)) > 0),
  item_name text not null check (length(btrim(item_name)) > 0),
  category text not null check (category in ('食材','耗材','酒水')),
  specification text not null default '',
  purchase_unit text not null default '',
  listed_price numeric check (listed_price >= 0),
  listed_purchase_date date,
  primary key (organization_id, source_row)
);
alter table private.purchase_catalog_baseline enable row level security;
revoke all on private.purchase_catalog_baseline from public, anon, authenticated;
