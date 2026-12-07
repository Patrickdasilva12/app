-- =============================================================================
-- Mercado Inteligente — 0002: segurança (permissões, RLS, grants, auditoria)
-- -----------------------------------------------------------------------------
-- Modelo:
--  * Leitura: qualquer membro ativo da empresa (com a permissão de leitura do módulo).
--  * Escrita direta (via PostgREST) somente em cadastros simples e somente com a
--    permissão correspondente.
--  * Tudo que mexe em saldo, dinheiro ou venda é feito exclusivamente por funções
--    SECURITY DEFINER transacionais (0003). As tabelas desses domínios não têm
--    políticas de INSERT/UPDATE/DELETE para o papel "authenticated".
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Matriz de permissões por função (fonte única da verdade no servidor)
-- ---------------------------------------------------------------------------
create or replace function public.role_permissions(p_role public.app_role)
returns text[] language sql immutable as $$
  select case p_role
    when 'owner' then array[
      'dashboard.view','products.view','products.write','stock.receive','stock.adjust','batches.discard',
      'pos.sell','pos.authorize','cash.manage','suppliers.view','suppliers.write','purchases.write',
      'reports.view','finance.write','ai.use','users.manage','settings.manage','audit.view','alerts.view']
    when 'admin' then array[
      'dashboard.view','products.view','products.write','stock.receive','stock.adjust','batches.discard',
      'pos.sell','pos.authorize','cash.manage','suppliers.view','suppliers.write','purchases.write',
      'reports.view','finance.write','ai.use','users.manage','settings.manage','audit.view','alerts.view']
    when 'manager' then array[
      'dashboard.view','products.view','products.write','stock.receive','stock.adjust','batches.discard',
      'pos.sell','pos.authorize','cash.manage','suppliers.view','suppliers.write','purchases.write',
      'reports.view','finance.write','ai.use','audit.view','alerts.view']
    when 'cashier' then array['products.view','pos.sell','cash.manage']
    when 'stockist' then array[
      'products.view','products.write','stock.receive','stock.adjust','batches.discard',
      'suppliers.view','purchases.write','alerts.view']
  end
$$;

-- membro ativo?
create or replace function public.is_member(p_company uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.company_id = p_company and m.user_id = auth.uid() and m.active
  )
$$;

create or replace function public.current_role_in(p_company uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select m.role from public.memberships m
  where m.company_id = p_company and m.user_id = auth.uid() and m.active
$$;

create or replace function public.has_permission(p_company uuid, p_perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_perm = any(public.role_permissions(public.current_role_in(p_company))), false)
$$;

-- recurso liberado pelo plano + assinatura válida?
create or replace function public.company_has_feature(p_company uuid, p_feature text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.companies c join public.plans p on p.code = c.plan_code
    where c.id = p_company
      and p_feature = any(p.features)
      and (c.subscription_status = 'active'
           or (c.subscription_status = 'trialing' and coalesce(c.trial_ends_at, now()) >= now())
           or (c.subscription_status = 'past_due' and coalesce(c.current_period_end, now()) + interval '7 days' >= now()))
  )
$$;

-- Guardas usadas pelas funções de negócio (levantam erro amigável)
create or replace function public.assert_permission(p_company uuid, p_perm text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  if not public.has_permission(p_company, p_perm) then
    raise exception 'Permissão negada (%).', p_perm using errcode = '42501';
  end if;
end $$;

create or replace function public.assert_feature(p_company uuid, p_feature text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.company_has_feature(p_company, p_feature) then
    raise exception 'Recurso "%" não disponível no plano atual ou assinatura inativa.', p_feature
      using errcode = 'P0402';
  end if;
end $$;

-- data "de hoje" no fuso da empresa
create or replace function public.company_today(p_company uuid)
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(
    (select timezone from public.company_settings where company_id = p_company), 'America/Sao_Paulo'))::date
$$;

-- ---------------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------------
create or replace function public.write_audit(p_company uuid, p_action text, p_entity text, p_entity_id text, p_data jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs(company_id, user_id, action, entity, entity_id, data)
  values (p_company, auth.uid(), p_action, p_entity, p_entity_id, p_data)
$$;

-- trigger genérico para cadastros editáveis diretamente
create or replace function public.tg_audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_company uuid;
  v_id text;
  v_data jsonb;
begin
  if tg_op = 'DELETE' then
    v_company := old.company_id; v_id := coalesce(to_jsonb(old)->>'id', old.company_id::text); v_data := jsonb_build_object('old', to_jsonb(old));
  elsif tg_op = 'UPDATE' then
    v_company := new.company_id; v_id := coalesce(to_jsonb(new)->>'id', new.company_id::text);
    select jsonb_object_agg(n.key, jsonb_build_object('de', o.value, 'para', n.value))
      into v_data
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
     -- saldo/custo são rastreados em stock_movements; não poluem a auditoria
     where n.value is distinct from o.value
       and n.key not in ('updated_at', 'stock_qty', 'cost_price', 'margin_pct', 'quantity_current', 'discarded_at', 'alerts_refreshed_at');
    if v_data is null then return new; end if;
  else
    v_company := new.company_id; v_id := coalesce(to_jsonb(new)->>'id', new.company_id::text); v_data := jsonb_build_object('new', to_jsonb(new));
  end if;
  insert into public.audit_logs(company_id, user_id, action, entity, entity_id, data)
  values (v_company, auth.uid(), lower(tg_op), tg_table_name, v_id, v_data);
  return coalesce(new, old);
end $$;

create trigger audit_products  after insert or update or delete on public.products  for each row execute function public.tg_audit_row();
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.tg_audit_row();
create trigger audit_expenses  after insert or update or delete on public.expenses  for each row execute function public.tg_audit_row();
create trigger audit_batches   after update on public.product_batches for each row execute function public.tg_audit_row();
create trigger audit_settings  after update on public.company_settings for each row execute function public.tg_audit_row();
create trigger audit_registers after insert or update or delete on public.cash_registers for each row execute function public.tg_audit_row();

-- ---------------------------------------------------------------------------
-- Novo usuário -> perfil
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(user_id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), lower(new.email))
  on conflict (user_id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.plans                enable row level security;
alter table public.companies            enable row level security;
alter table public.company_settings     enable row level security;
alter table public.profiles             enable row level security;
alter table public.memberships          enable row level security;
alter table public.invitations          enable row level security;
alter table public.categories           enable row level security;
alter table public.brands               enable row level security;
alter table public.suppliers            enable row level security;
alter table public.products             enable row level security;
alter table public.purchase_orders      enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.product_batches      enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.cash_registers       enable row level security;
alter table public.cash_sessions        enable row level security;
alter table public.cash_movements       enable row level security;
alter table public.sales                enable row level security;
alter table public.sale_items           enable row level security;
alter table public.sale_item_batches    enable row level security;
alter table public.sale_payments        enable row level security;
alter table public.expenses             enable row level security;
alter table public.alerts               enable row level security;
alter table public.audit_logs           enable row level security;

-- planos: catálogo público para usuários autenticados
create policy plans_read on public.plans for select to authenticated using (true);

-- empresa / configurações
create policy companies_read on public.companies for select to authenticated using (public.is_member(id));
create policy settings_read on public.company_settings for select to authenticated using (public.is_member(company_id));
create policy settings_update on public.company_settings for update to authenticated
  using (public.has_permission(company_id, 'settings.manage'))
  with check (public.has_permission(company_id, 'settings.manage'));

-- perfis: o próprio usuário + colegas de empresa (nome/e-mail)
create policy profiles_read on public.profiles for select to authenticated using (
  user_id = auth.uid() or exists (
    select 1 from public.memberships m
    where m.user_id = profiles.user_id and public.is_member(m.company_id)));
create policy profiles_update_self on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- vínculos
create policy memberships_read on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.has_permission(company_id, 'users.manage'));
create policy invitations_read on public.invitations for select to authenticated
  using (public.has_permission(company_id, 'users.manage'));

-- cadastros simples: leitura por membros, escrita por permissão
create policy categories_read  on public.categories for select to authenticated using (public.is_member(company_id));
create policy categories_write on public.categories for all to authenticated
  using (public.has_permission(company_id, 'products.write')) with check (public.has_permission(company_id, 'products.write'));
create policy brands_read  on public.brands for select to authenticated using (public.is_member(company_id));
create policy brands_write on public.brands for all to authenticated
  using (public.has_permission(company_id, 'products.write')) with check (public.has_permission(company_id, 'products.write'));

create policy suppliers_read  on public.suppliers for select to authenticated
  using (public.has_permission(company_id, 'suppliers.view'));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check (public.has_permission(company_id, 'suppliers.write') and public.company_has_feature(company_id, 'suppliers'));
create policy suppliers_update on public.suppliers for update to authenticated
  using (public.has_permission(company_id, 'suppliers.write')) with check (public.has_permission(company_id, 'suppliers.write'));

create policy products_read on public.products for select to authenticated
  using (public.has_permission(company_id, 'products.view'));
create policy products_insert on public.products for insert to authenticated
  with check (public.has_permission(company_id, 'products.write') and stock_qty = 0);
create policy products_update on public.products for update to authenticated
  using (public.has_permission(company_id, 'products.write')) with check (public.has_permission(company_id, 'products.write'));

-- compras: leitura direta; escrita via funções
create policy po_read  on public.purchase_orders for select to authenticated using (public.has_permission(company_id, 'suppliers.view'));
create policy poi_read on public.purchase_order_items for select to authenticated using (public.has_permission(company_id, 'suppliers.view'));

-- estoque: somente leitura direta
create policy batches_read on public.product_batches for select to authenticated
  using (public.has_permission(company_id, 'products.view'));
create policy movements_read on public.stock_movements for select to authenticated
  using (public.has_permission(company_id, 'products.view'));

-- caixa / vendas: leitura (operador vê o que é dele; gestão vê tudo); escrita via funções
create policy registers_read on public.cash_registers for select to authenticated using (public.is_member(company_id));
create policy registers_write on public.cash_registers for all to authenticated
  using (public.has_permission(company_id, 'settings.manage')) with check (public.has_permission(company_id, 'settings.manage'));
create policy sessions_read on public.cash_sessions for select to authenticated
  using (public.has_permission(company_id, 'reports.view') or (public.is_member(company_id) and opened_by = auth.uid()));
create policy cashmov_read on public.cash_movements for select to authenticated
  using (public.has_permission(company_id, 'reports.view') or (public.is_member(company_id) and user_id = auth.uid()));
create policy sales_read on public.sales for select to authenticated
  using (public.has_permission(company_id, 'reports.view') or (public.is_member(company_id) and user_id = auth.uid()));
create policy sale_items_read on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_items.sale_id));
create policy sale_item_batches_read on public.sale_item_batches for select to authenticated
  using (public.has_permission(company_id, 'reports.view'));
create policy sale_payments_read on public.sale_payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_payments.sale_id));

-- financeiro
create policy expenses_read on public.expenses for select to authenticated using (public.has_permission(company_id, 'reports.view'));
create policy expenses_write on public.expenses for all to authenticated
  using (public.has_permission(company_id, 'finance.write')) with check (public.has_permission(company_id, 'finance.write'));

-- alertas: leitura; marcar como lido via função
create policy alerts_read on public.alerts for select to authenticated
  using (public.has_permission(company_id, 'alerts.view') or public.has_permission(company_id, 'dashboard.view'));

-- auditoria
create policy audit_read on public.audit_logs for select to authenticated
  using (public.has_permission(company_id, 'audit.view'));

-- ---------------------------------------------------------------------------
-- Privilégios de coluna: saldo e custo médio nunca são editáveis diretamente
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
-- o Supabase concede ALL por padrão (inclui TRUNCATE, que ignora RLS): revoga tudo e concede o mínimo
revoke all on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
-- o hash do PIN de autorização nunca sai do banco (nem para gestores)
revoke select on public.memberships from authenticated;
grant select (company_id, user_id, role, active, has_auth_pin, created_at) on public.memberships to authenticated;

grant insert, update, delete on public.categories, public.brands, public.expenses, public.cash_registers to authenticated;
grant insert (company_id, name, cnpj, phone, email, address, payment_terms_days, notes, active) on public.suppliers to authenticated;
grant update (name, cnpj, phone, email, address, payment_terms_days, notes, active) on public.suppliers to authenticated;
grant insert (company_id, name, barcode, sku, category_id, brand_id, supplier_id, unit, cost_price, sale_price,
              min_stock, location, image_url, track_expiry, active) on public.products to authenticated;
-- cost_price não é editável após a criação: ele é recalculado (custo médio) a cada entrada
grant update (name, barcode, sku, category_id, brand_id, supplier_id, unit, sale_price,
              min_stock, location, image_url, track_expiry, active) on public.products to authenticated;
grant update (timezone, expiry_warning_days, expiry_critical_days, cashier_max_discount_pct, replenishment_cover_days)
  on public.company_settings to authenticated;
grant update (full_name) on public.profiles to authenticated;

-- funções: só autenticados executam
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
