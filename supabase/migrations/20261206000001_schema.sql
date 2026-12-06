-- =============================================================================
-- Mercado Inteligente — 0001: esquema base (multiempresa)
-- -----------------------------------------------------------------------------
-- Regras de ouro deste esquema:
--  * Toda tabela de negócio tem company_id (isolamento por empresa).
--  * Chaves estrangeiras entre tabelas de negócio são COMPOSTAS (company_id, id),
--    impedindo que um registro de uma empresa aponte para dados de outra.
--  * Saldo de estoque vive nos LOTES (product_batches.quantity_current).
--    products.stock_qty é um cache mantido SOMENTE pelas funções transacionais.
--  * Nenhuma alteração de saldo acontece sem um registro em stock_movements.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('owner', 'admin', 'manager', 'cashier', 'stockist');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled');
create type public.movement_type as enum (
  'entry',            -- entrada de mercadoria (cria lote)
  'sale',             -- saída por venda
  'sale_cancel',      -- estorno de venda cancelada
  'adjustment_in',    -- ajuste positivo (inventário)
  'adjustment_out',   -- ajuste negativo (inventário)
  'loss_expiry',      -- perda por vencimento
  'loss_damage',      -- perda por avaria/quebra
  'return_supplier'   -- devolução ao fornecedor
);
create type public.payment_method as enum ('cash', 'pix', 'credit_card', 'debit_card');
create type public.sale_status as enum ('completed', 'cancelled');
create type public.cash_session_status as enum ('open', 'closed');
create type public.cash_movement_type as enum ('sangria', 'suprimento');
create type public.po_status as enum ('draft', 'sent', 'partial', 'received', 'cancelled');
create type public.alert_severity as enum ('info', 'warning', 'critical');

-- ---------------------------------------------------------------------------
-- Utilitário: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Planos de assinatura (catálogo global, somente leitura para clientes)
-- ---------------------------------------------------------------------------
create table public.plans (
  code         text primary key,
  name         text not null,
  price_cents  integer not null check (price_cents >= 0),
  features     text[] not null,
  max_users    integer,
  sort_order   integer not null default 0
);

insert into public.plans (code, name, price_cents, features, max_users, sort_order) values
  ('basic',   'Básico',       9900,
     array['products','stock','expiry'], 3, 1),
  ('pro',     'Profissional', 19900,
     array['products','stock','expiry','pos','suppliers','reports','automations'], 10, 2),
  ('premium', 'Premium',      34900,
     array['products','stock','expiry','pos','suppliers','reports','automations','ai','forecast','advanced_reports'], null, 3);

-- ---------------------------------------------------------------------------
-- Empresas (tenants)
-- ---------------------------------------------------------------------------
create table public.companies (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (length(trim(name)) between 2 and 160),
  cnpj                 text check (cnpj is null or cnpj ~ '^\d{14}$'),
  plan_code            text not null default 'premium' references public.plans(code),
  subscription_status  public.subscription_status not null default 'trialing',
  trial_ends_at        timestamptz default (now() + interval '14 days'),
  current_period_end   timestamptz,
  billing_customer_id  text,          -- reservado p/ gateway de pagamento recorrente
  billing_subscription_id text,
  next_sale_number     bigint not null default 1,
  next_po_number       bigint not null default 1,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger companies_updated before update on public.companies
  for each row execute function public.tg_set_updated_at();

create table public.company_settings (
  company_id               uuid primary key references public.companies(id) on delete cascade,
  timezone                 text not null default 'America/Sao_Paulo',
  expiry_warning_days      integer not null default 30 check (expiry_warning_days between 1 and 365),
  expiry_critical_days     integer not null default 7  check (expiry_critical_days between 0 and 365),
  cashier_max_discount_pct numeric(5,2) not null default 5 check (cashier_max_discount_pct between 0 and 100),
  replenishment_cover_days integer not null default 14 check (replenishment_cover_days between 1 and 180),
  alerts_refreshed_at      timestamptz,
  updated_at               timestamptz not null default now(),
  constraint critical_before_warning check (expiry_critical_days < expiry_warning_days)
);
create trigger company_settings_updated before update on public.company_settings
  for each row execute function public.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Perfis e vínculos (usuário x empresa x função)
-- ---------------------------------------------------------------------------
create table public.profiles (
  user_id             uuid primary key references auth.users(id) on delete cascade,
  full_name           text,
  email               text,
  current_company_id  uuid references public.companies(id) on delete set null,
  created_at          timestamptz not null default now()
);

create table public.memberships (
  company_id   uuid not null references public.companies(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         public.app_role not null,
  active       boolean not null default true,
  auth_pin_hash text,          -- PIN (bcrypt) p/ autorizar descontos e cancelamentos (coluna não legível pela API)
  has_auth_pin boolean generated always as (auth_pin_hash is not null) stored,
  created_at   timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index memberships_user_idx on public.memberships(user_id);

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  email       text not null check (email = lower(email)),
  role        public.app_role not null check (role <> 'owner'),
  invited_by  uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index invitations_pending_uq on public.invitations(company_id, email) where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Cadastros
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  created_at  timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, name)
);

create table public.brands (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  created_at  timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, name)
);

create table public.suppliers (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  name               text not null check (length(trim(name)) between 2 and 160),
  cnpj               text check (cnpj is null or cnpj ~ '^\d{14}$'),
  phone              text,
  email              text,
  address            text,
  payment_terms_days integer not null default 0 check (payment_terms_days between 0 and 365),
  notes              text,
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (company_id, id)
);
create unique index suppliers_cnpj_uq on public.suppliers(company_id, cnpj) where cnpj is not null;
create trigger suppliers_updated before update on public.suppliers
  for each row execute function public.tg_set_updated_at();

create table public.products (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 200),
  barcode      text check (barcode is null or barcode ~ '^[0-9A-Za-z\-]{3,32}$'),
  sku          text check (sku is null or length(sku) between 1 and 64),
  category_id  uuid,
  brand_id     uuid,
  supplier_id  uuid,
  unit         text not null default 'un' check (unit in ('un','kg','g','l','ml','cx','pct','dz')),
  cost_price   numeric(12,4) not null default 0 check (cost_price >= 0),
  sale_price   numeric(12,2) not null default 0 check (sale_price >= 0),
  margin_pct   numeric(7,2) generated always as (
                 case when sale_price > 0 then round(((sale_price - cost_price) / sale_price) * 100, 2) end
               ) stored,
  stock_qty    numeric(14,3) not null default 0 check (stock_qty >= 0),
  min_stock    numeric(14,3) not null default 0 check (min_stock >= 0),
  location     text,
  image_url    text,
  track_expiry boolean not null default true,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, category_id) references public.categories(company_id, id) on delete set null (category_id),
  foreign key (company_id, brand_id)    references public.brands(company_id, id)     on delete set null (brand_id),
  foreign key (company_id, supplier_id) references public.suppliers(company_id, id)  on delete set null (supplier_id)
);
create unique index products_barcode_uq on public.products(company_id, barcode) where barcode is not null;
create unique index products_sku_uq     on public.products(company_id, sku)     where sku is not null;
create index products_name_idx on public.products using gin (to_tsvector('portuguese', name));
create index products_company_active_idx on public.products(company_id, active);
create trigger products_updated before update on public.products
  for each row execute function public.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Compras
-- ---------------------------------------------------------------------------
create table public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  number        bigint not null,
  supplier_id   uuid not null,
  status        public.po_status not null default 'draft',
  expected_at   date,
  payment_terms_days integer check (payment_terms_days between 0 and 365),
  notes         text,
  total         numeric(14,2) not null default 0,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, number),
  foreign key (company_id, supplier_id) references public.suppliers(company_id, id)
);
create trigger purchase_orders_updated before update on public.purchase_orders
  for each row execute function public.tg_set_updated_at();

create table public.purchase_order_items (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null,
  purchase_order_id uuid not null,
  product_id        uuid not null,
  quantity          numeric(14,3) not null check (quantity > 0),
  unit_cost         numeric(12,4) not null check (unit_cost >= 0),
  quantity_received numeric(14,3) not null default 0 check (quantity_received >= 0),
  unique (company_id, id),
  foreign key (company_id, purchase_order_id) references public.purchase_orders(company_id, id) on delete cascade,
  foreign key (company_id, product_id) references public.products(company_id, id)
);
create index poi_po_idx on public.purchase_order_items(purchase_order_id);

-- ---------------------------------------------------------------------------
-- Estoque por lote
-- ---------------------------------------------------------------------------
create table public.product_batches (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null,
  product_id        uuid not null,
  lot_code          text,
  manufactured_at   date,
  expires_at        date,
  entry_date        date not null default current_date,
  quantity_initial  numeric(14,3) not null check (quantity_initial > 0),
  quantity_current  numeric(14,3) not null check (quantity_current >= 0),
  unit_cost         numeric(12,4) not null default 0 check (unit_cost >= 0),
  supplier_id       uuid,
  purchase_order_item_id uuid,
  discarded_at      timestamptz,
  created_at        timestamptz not null default now(),
  unique (company_id, id),
  check (manufactured_at is null or expires_at is null or manufactured_at <= expires_at),
  foreign key (company_id, product_id)  references public.products(company_id, id) on delete cascade,
  foreign key (company_id, supplier_id) references public.suppliers(company_id, id) on delete set null (supplier_id),
  foreign key (company_id, purchase_order_item_id) references public.purchase_order_items(company_id, id) on delete set null (purchase_order_item_id)
);
-- índice para FEFO (primeiro que vence, primeiro que sai)
create index batches_fefo_idx on public.product_batches(product_id, expires_at nulls last, created_at)
  where quantity_current > 0;
create index batches_expiry_idx on public.product_batches(company_id, expires_at) where quantity_current > 0;

create table public.stock_movements (
  id             bigint generated always as identity primary key,
  company_id     uuid not null,
  product_id     uuid not null,
  batch_id       uuid,
  type           public.movement_type not null,
  quantity       numeric(14,3) not null check (quantity <> 0),  -- assinado: + entra, - sai
  unit_cost      numeric(12,4) not null default 0,
  balance_after  numeric(14,3) not null check (balance_after >= 0), -- saldo do produto após o movimento
  reference_type text,   -- 'sale' | 'purchase_order' | 'manual'
  reference_id   uuid,
  reason         text,
  user_id        uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  -- produtos com histórico não podem ser apagados (somente desativados)
  foreign key (company_id, product_id) references public.products(company_id, id),
  foreign key (company_id, batch_id)   references public.product_batches(company_id, id) on delete set null (batch_id),
  check ((type in ('entry','sale_cancel','adjustment_in') and quantity > 0)
      or (type in ('sale','adjustment_out','loss_expiry','loss_damage','return_supplier') and quantity < 0))
);
create index movements_company_date_idx on public.stock_movements(company_id, created_at desc);
create index movements_product_idx on public.stock_movements(product_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Caixa (PDV)
-- ---------------------------------------------------------------------------
create table public.cash_registers (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, name)
);

create table public.cash_sessions (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null,
  register_id      uuid not null,
  status           public.cash_session_status not null default 'open',
  opened_by        uuid not null references auth.users(id),
  opened_at        timestamptz not null default now(),
  opening_amount   numeric(12,2) not null check (opening_amount >= 0),
  closed_by        uuid references auth.users(id),
  closed_at        timestamptz,
  counted_amount   numeric(12,2),
  expected_amount  numeric(12,2),
  difference       numeric(12,2),
  notes            text,
  unique (company_id, id),
  foreign key (company_id, register_id) references public.cash_registers(company_id, id)
);
-- um único caixa aberto por terminal
create unique index cash_sessions_one_open on public.cash_sessions(register_id) where status = 'open';

create table public.cash_movements (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  session_id  uuid not null,
  type        public.cash_movement_type not null,
  amount      numeric(12,2) not null check (amount > 0),
  reason      text,
  user_id     uuid references auth.users(id),
  created_at  timestamptz not null default now(),
  foreign key (company_id, session_id) references public.cash_sessions(company_id, id)
);

-- ---------------------------------------------------------------------------
-- Vendas
-- ---------------------------------------------------------------------------
create table public.sales (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null,
  number             bigint not null,
  session_id         uuid not null,
  client_request_id  uuid not null,     -- idempotência: impede venda duplicada
  status             public.sale_status not null default 'completed',
  subtotal           numeric(14,2) not null check (subtotal >= 0),
  discount           numeric(14,2) not null default 0 check (discount >= 0),
  total              numeric(14,2) not null check (total >= 0),
  cost_total         numeric(14,4) not null default 0,
  paid_amount        numeric(14,2) not null,
  change_amount      numeric(14,2) not null default 0 check (change_amount >= 0),
  customer_document  text,
  discount_authorized_by uuid references auth.users(id),
  user_id            uuid not null references auth.users(id),
  cancelled_at       timestamptz,
  cancelled_by       uuid references auth.users(id),
  cancel_authorized_by uuid references auth.users(id),
  cancel_reason      text,
  created_at         timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, number),
  unique (company_id, client_request_id),
  foreign key (company_id, session_id) references public.cash_sessions(company_id, id),
  check (total = subtotal - discount)
);
create index sales_company_date_idx on public.sales(company_id, created_at desc);

create table public.sale_items (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null,
  sale_id       uuid not null,
  product_id    uuid not null,
  product_name  text not null,          -- snapshot
  quantity      numeric(14,3) not null check (quantity > 0),
  unit_price    numeric(12,2) not null check (unit_price >= 0),
  discount      numeric(14,2) not null default 0 check (discount >= 0),
  total         numeric(14,2) not null check (total >= 0),
  unit_cost     numeric(12,4) not null default 0,  -- custo médio dos lotes consumidos
  unique (company_id, id),
  foreign key (company_id, sale_id)    references public.sales(company_id, id) on delete cascade,
  foreign key (company_id, product_id) references public.products(company_id, id)
);
create index sale_items_sale_idx on public.sale_items(sale_id);
create index sale_items_product_idx on public.sale_items(company_id, product_id);

-- de quais lotes cada item saiu (garante estorno exato e rastreabilidade)
create table public.sale_item_batches (
  sale_item_id  uuid not null references public.sale_items(id) on delete cascade,
  company_id    uuid not null,
  batch_id      uuid not null,
  quantity      numeric(14,3) not null check (quantity > 0),
  unit_cost     numeric(12,4) not null,
  primary key (sale_item_id, batch_id),
  foreign key (company_id, batch_id) references public.product_batches(company_id, id)
);

create table public.sale_payments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  sale_id     uuid not null,
  method      public.payment_method not null,
  amount      numeric(14,2) not null check (amount > 0),
  foreign key (company_id, sale_id) references public.sales(company_id, id) on delete cascade
);
create index sale_payments_sale_idx on public.sale_payments(sale_id);

-- ---------------------------------------------------------------------------
-- Financeiro
-- ---------------------------------------------------------------------------
create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  description  text not null check (length(trim(description)) between 2 and 200),
  category     text not null default 'Geral',
  amount       numeric(14,2) not null check (amount > 0),
  due_date     date not null,
  paid_at      date,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index expenses_company_date_idx on public.expenses(company_id, due_date);

-- ---------------------------------------------------------------------------
-- Alertas e auditoria
-- ---------------------------------------------------------------------------
create table public.alerts (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  type         text not null,  -- low_stock | out_of_stock | expiry_warning | expiry_critical | expired | sale_cancelled | stock_divergence | cash_divergence | unusual_movement
  severity     public.alert_severity not null,
  title        text not null,
  message      text not null,
  product_id   uuid,
  batch_id     uuid,
  dedupe_key   text not null,
  read_at      timestamptz,
  resolved_at  timestamptz,
  created_at   timestamptz not null default now(),
  foreign key (company_id, product_id) references public.products(company_id, id) on delete cascade,
  foreign key (company_id, batch_id)   references public.product_batches(company_id, id) on delete cascade
);
create unique index alerts_open_dedupe_uq on public.alerts(company_id, dedupe_key) where resolved_at is null;
create index alerts_company_open_idx on public.alerts(company_id, created_at desc) where resolved_at is null;

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  data        jsonb,
  created_at  timestamptz not null default now()
);
create index audit_company_date_idx on public.audit_logs(company_id, created_at desc);
