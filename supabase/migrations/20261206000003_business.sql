-- =============================================================================
-- Mercado Inteligente — 0003: regras de negócio transacionais
-- -----------------------------------------------------------------------------
-- Todas as funções abaixo:
--  * rodam numa única transação (qualquer erro desfaz tudo);
--  * validam permissão + plano no servidor;
--  * travam linhas na ordem produto -> lote para evitar deadlocks e corridas;
--  * registram stock_movements para TODA alteração de saldo.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Alertas automáticos (cálculo) — uso interno
-- ---------------------------------------------------------------------------
create or replace function public._refresh_alerts(p_company uuid, p_products uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := public.company_today(p_company);
  v_warn  int;
  v_crit  int;
begin
  select expiry_warning_days, expiry_critical_days into v_warn, v_crit
    from public.company_settings where company_id = p_company;

  create temp table if not exists _alert_calc (
    type text, severity public.alert_severity, title text, message text,
    product_id uuid, batch_id uuid, dedupe_key text
  ) on commit drop;
  truncate _alert_calc;

  -- estoque baixo / zerado
  insert into _alert_calc
  select case when p.stock_qty = 0 then 'out_of_stock' else 'low_stock' end,
         case when p.stock_qty = 0 then 'critical'::public.alert_severity else 'warning' end,
         case when p.stock_qty = 0 then 'Estoque zerado' else 'Estoque baixo' end,
         format('%s: saldo %s %s (mínimo %s).', p.name, trim_scale(p.stock_qty), p.unit, trim_scale(p.min_stock)),
         p.id, null, 'stock:' || p.id
    from public.products p
   where p.company_id = p_company and p.active
     and (p_products is null or p.id = any(p_products))
     and ((p.min_stock > 0 and p.stock_qty <= p.min_stock)
          or (p.stock_qty = 0 and exists (select 1 from public.stock_movements m where m.product_id = p.id)));

  -- validade por lote
  insert into _alert_calc
  select case when b.expires_at < v_today then 'expired'
              when b.expires_at <= v_today + v_crit then 'expiry_critical'
              else 'expiry_warning' end,
         case when b.expires_at < v_today then 'critical'::public.alert_severity
              when b.expires_at <= v_today + v_crit then 'warning'
              else 'info' end,
         case when b.expires_at < v_today then 'Lote vencido — venda bloqueada'
              when b.expires_at <= v_today + v_crit then 'Vencimento muito próximo'
              else 'Próximo do vencimento' end,
         format('%s — lote %s: %s %s vence em %s (%s dias).', p.name, coalesce(b.lot_code, 's/n'),
                trim_scale(b.quantity_current), p.unit, to_char(b.expires_at, 'DD/MM/YYYY'), b.expires_at - v_today),
         p.id, b.id, 'expiry:' || b.id
    from public.product_batches b join public.products p on p.id = b.product_id
   where b.company_id = p_company and b.quantity_current > 0 and b.expires_at is not null
     and b.expires_at <= v_today + v_warn
     and (p_products is null or b.product_id = any(p_products));

  insert into public.alerts as a (company_id, type, severity, title, message, product_id, batch_id, dedupe_key)
  select p_company, type, severity, title, message, product_id, batch_id, dedupe_key from _alert_calc
  on conflict (company_id, dedupe_key) where resolved_at is null do update
     set type = excluded.type, severity = excluded.severity, title = excluded.title, message = excluded.message,
         read_at = case when a.type is distinct from excluded.type then null else a.read_at end;

  -- resolve alertas calculados que deixaram de valer
  update public.alerts a set resolved_at = now()
   where a.company_id = p_company and a.resolved_at is null
     and a.type in ('low_stock','out_of_stock','expiry_warning','expiry_critical','expired')
     and (p_products is null or a.product_id = any(p_products))
     and not exists (select 1 from _alert_calc c where c.dedupe_key = a.dedupe_key);

  if p_products is null then
    update public.company_settings set alerts_refreshed_at = now() where company_id = p_company;
  end if;
end $$;

-- alerta de evento (cancelamento, divergência etc.)
create or replace function public._raise_alert(p_company uuid, p_type text, p_sev public.alert_severity,
  p_title text, p_message text, p_product uuid default null, p_batch uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.alerts(company_id, type, severity, title, message, product_id, batch_id, dedupe_key)
  values (p_company, p_type, p_sev, p_title, p_message, p_product, p_batch, p_type || ':' || gen_random_uuid())
$$;

create or replace function public.refresh_company_alerts(p_company uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_company) then
    raise exception 'Permissão negada' using errcode = '42501';
  end if;
  perform public._refresh_alerts(p_company, null);
end $$;

create or replace function public.mark_alerts_read(p_company uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_permission(p_company, 'alerts.view') or public.has_permission(p_company, 'dashboard.view')) then
    raise exception 'Permissão negada' using errcode = '42501';
  end if;
  update public.alerts set read_at = now()
   where company_id = p_company and id = any(p_ids) and read_at is null;
  -- alertas de evento são encerrados ao serem lidos
  update public.alerts set resolved_at = now()
   where company_id = p_company and id = any(p_ids) and resolved_at is null
     and type not in ('low_stock','out_of_stock','expiry_warning','expiry_critical','expired');
end $$;

-- ---------------------------------------------------------------------------
-- Onboarding / empresas / membros
-- ---------------------------------------------------------------------------
create or replace function public.create_company(p_name text, p_cnpj text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_cnpj text := nullif(regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g'), '');
begin
  if v_uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;
  if (select count(*) from public.memberships where user_id = v_uid and role = 'owner') >= 5 then
    raise exception 'Limite de empresas por usuário atingido.';
  end if;

  insert into public.companies(name, cnpj) values (trim(p_name), v_cnpj) returning id into v_company;
  insert into public.company_settings(company_id) values (v_company);
  insert into public.memberships(company_id, user_id, role) values (v_company, v_uid, 'owner');
  insert into public.cash_registers(company_id, name) values (v_company, 'Caixa 01');
  insert into public.profiles(user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.profiles set current_company_id = v_company where user_id = v_uid;
  perform public.write_audit(v_company, 'create', 'companies', v_company::text, jsonb_build_object('name', p_name));
  return v_company;
end $$;

create or replace function public.set_current_company(p_company uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_company) then raise exception 'Permissão negada' using errcode = '42501'; end if;
  update public.profiles set current_company_id = p_company where user_id = auth.uid();
end $$;

-- aceita convites pendentes do e-mail confirmado do usuário logado
create or replace function public.accept_invitations()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count int := 0;
  r record;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  for r in select * from public.invitations where email = v_email and accepted_at is null for update loop
    insert into public.memberships(company_id, user_id, role)
    values (r.company_id, auth.uid(), r.role)
    on conflict (company_id, user_id) do update set role = excluded.role, active = true;
    update public.invitations set accepted_at = now() where id = r.id;
    update public.profiles set current_company_id = coalesce(current_company_id, r.company_id) where user_id = auth.uid();
    perform public.write_audit(r.company_id, 'accept_invitation', 'memberships', auth.uid()::text, jsonb_build_object('role', r.role));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create or replace function public.invite_member(p_company uuid, p_email text, p_role public.app_role)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_max int;
  v_used int;
  v_email text := lower(trim(p_email));
begin
  perform public.assert_permission(p_company, 'users.manage');
  if p_role = 'owner' then raise exception 'Não é possível convidar outro proprietário.'; end if;
  if p_role = 'admin' and public.current_role_in(p_company) <> 'owner' then
    raise exception 'Somente o proprietário pode convidar administradores.';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido.'; end if;

  select p.max_users into v_max from public.companies c join public.plans p on p.code = c.plan_code where c.id = p_company;
  select (select count(*) from public.memberships where company_id = p_company and active)
       + (select count(*) from public.invitations where company_id = p_company and accepted_at is null)
    into v_used;
  if v_max is not null and v_used >= v_max then
    raise exception 'Limite de % usuários do plano atingido.', v_max;
  end if;

  insert into public.invitations(company_id, email, role, invited_by)
  values (p_company, v_email, p_role, auth.uid())
  on conflict (company_id, email) where accepted_at is null do update set role = excluded.role
  returning id into v_id;
  perform public.write_audit(p_company, 'invite', 'invitations', v_id::text, jsonb_build_object('email', v_email, 'role', p_role));
  return v_id;
end $$;

create or replace function public.revoke_invitation(p_company uuid, p_invitation uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_permission(p_company, 'users.manage');
  delete from public.invitations where id = p_invitation and company_id = p_company and accepted_at is null;
  perform public.write_audit(p_company, 'revoke', 'invitations', p_invitation::text, null);
end $$;

create or replace function public.update_member(p_company uuid, p_user uuid, p_role public.app_role, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_target public.memberships;
  v_caller_role public.app_role := public.current_role_in(p_company);
begin
  perform public.assert_permission(p_company, 'users.manage');
  select * into v_target from public.memberships where company_id = p_company and user_id = p_user for update;
  if not found then raise exception 'Usuário não pertence à empresa.'; end if;
  if p_user = auth.uid() then raise exception 'Você não pode alterar o próprio acesso.'; end if;
  if (v_target.role in ('owner','admin') or p_role in ('owner','admin')) and v_caller_role <> 'owner' then
    raise exception 'Somente o proprietário altera proprietários e administradores.';
  end if;
  if v_target.role = 'owner' and (p_role <> 'owner' or not p_active)
     and (select count(*) from public.memberships where company_id = p_company and role = 'owner' and active) <= 1 then
    raise exception 'A empresa precisa de ao menos um proprietário ativo.';
  end if;
  if p_active and not v_target.active then
    if exists (select 1 from public.companies c join public.plans p on p.code = c.plan_code
               where c.id = p_company and p.max_users is not null
                 and p.max_users <= (select count(*) from public.memberships where company_id = p_company and active)
                                 + (select count(*) from public.invitations where company_id = p_company and accepted_at is null)) then
      raise exception 'Limite de usuários do plano atingido.';
    end if;
  end if;
  update public.memberships set role = p_role, active = p_active where company_id = p_company and user_id = p_user;
  perform public.write_audit(p_company, 'update', 'memberships', p_user::text,
    jsonb_build_object('role', jsonb_build_object('de', v_target.role, 'para', p_role),
                       'active', jsonb_build_object('de', v_target.active, 'para', p_active)));
end $$;

-- PIN de autorização (gerente/admin/proprietário)
create or replace function public.set_authorization_pin(p_company uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.assert_permission(p_company, 'pos.authorize');
  if p_pin !~ '^\d{4,8}$' then raise exception 'O PIN deve ter de 4 a 8 dígitos.'; end if;
  update public.memberships set auth_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8))
   where company_id = p_company and user_id = auth.uid();
  perform public.write_audit(p_company, 'set_pin', 'memberships', auth.uid()::text, null);
end $$;

-- valida o supervisor. Retorna o user_id do autorizador.
-- Se quem opera já tem a permissão, ele mesmo é o autorizador.
create or replace function public._resolve_authorizer(p_company uuid, p_email text, p_pin text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user uuid;
  v_hash text;
  v_fails int;
begin
  if public.has_permission(p_company, 'pos.authorize') then
    return auth.uid();
  end if;
  if p_email is null or p_pin is null then
    raise exception 'Operação requer autorização de um supervisor.' using errcode = 'P0401';
  end if;
  select count(*) into v_fails from public.audit_logs
   where company_id = p_company and action = 'authorization_failed' and created_at > now() - interval '10 minutes';
  if v_fails >= 5 then
    raise exception 'Muitas tentativas de autorização. Aguarde 10 minutos.' using errcode = 'P0429';
  end if;

  select m.user_id, m.auth_pin_hash into v_user, v_hash
    from public.memberships m join auth.users u on u.id = m.user_id
   where m.company_id = p_company and m.active and lower(u.email) = lower(trim(p_email))
     and 'pos.authorize' = any(public.role_permissions(m.role));

  if v_user is null or v_hash is null or v_hash <> extensions.crypt(p_pin, v_hash) then
    -- a falha fica registrada (o chamador retorna erro sem abortar a transação,
    -- para que o registro persista e alimente o bloqueio por tentativas)
    insert into public.audit_logs(company_id, user_id, action, entity, entity_id, data)
    values (p_company, auth.uid(), 'authorization_failed', 'memberships', null, jsonb_build_object('email', p_email));
    return null;
  end if;
  return v_user;
end $$;

-- ---------------------------------------------------------------------------
-- Entrada de mercadoria (cria lote)
-- ---------------------------------------------------------------------------
create or replace function public.receive_stock(
  p_company uuid, p_product uuid, p_quantity numeric, p_unit_cost numeric,
  p_lot_code text default null, p_manufactured_at date default null, p_expires_at date default null,
  p_supplier uuid default null, p_po_item uuid default null, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_product public.products;
  v_batch uuid;
  v_new_stock numeric;
  v_new_cost numeric;
  v_poi public.purchase_order_items;
  v_po public.purchase_orders;
  v_today date := public.company_today(p_company);
begin
  perform public.assert_permission(p_company, 'stock.receive');
  perform public.assert_feature(p_company, 'stock');
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantidade deve ser maior que zero.'; end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'Custo unitário inválido.'; end if;

  select * into v_product from public.products where id = p_product and company_id = p_company for update;
  if not found then raise exception 'Produto não encontrado.'; end if;
  if v_product.track_expiry and p_expires_at is null then
    raise exception 'Informe a data de validade do lote de "%".', v_product.name;
  end if;
  if p_expires_at is not null and p_expires_at < v_today then
    raise exception 'Não é permitido dar entrada em lote já vencido.';
  end if;
  if p_manufactured_at is not null and p_manufactured_at > v_today then
    raise exception 'Data de fabricação no futuro.';
  end if;

  if p_po_item is not null then
    select * into v_poi from public.purchase_order_items where id = p_po_item and company_id = p_company for update;
    if not found or v_poi.product_id <> p_product then raise exception 'Item do pedido inválido.'; end if;
    select * into v_po from public.purchase_orders where id = v_poi.purchase_order_id for update;
    if v_po.status in ('cancelled','received') then raise exception 'Pedido de compra já encerrado.'; end if;
    p_supplier := coalesce(p_supplier, v_po.supplier_id);
  end if;

  insert into public.product_batches(company_id, product_id, lot_code, manufactured_at, expires_at, entry_date,
         quantity_initial, quantity_current, unit_cost, supplier_id, purchase_order_item_id)
  values (p_company, p_product, nullif(trim(p_lot_code), ''), p_manufactured_at, p_expires_at, v_today,
          p_quantity, p_quantity, p_unit_cost, p_supplier, p_po_item)
  returning id into v_batch;

  v_new_stock := v_product.stock_qty + p_quantity;
  v_new_cost := round((v_product.stock_qty * v_product.cost_price + p_quantity * p_unit_cost) / v_new_stock, 4);
  update public.products set stock_qty = v_new_stock, cost_price = v_new_cost where id = p_product;

  insert into public.stock_movements(company_id, product_id, batch_id, type, quantity, unit_cost, balance_after,
         reference_type, reference_id, reason, user_id)
  values (p_company, p_product, v_batch, 'entry', p_quantity, p_unit_cost, v_new_stock,
          case when p_po_item is not null then 'purchase_order' else 'manual' end,
          v_po.id, p_reason, auth.uid());

  if p_po_item is not null then
    update public.purchase_order_items set quantity_received = quantity_received + p_quantity where id = p_po_item;
    update public.purchase_orders po set status = case
        when not exists (select 1 from public.purchase_order_items i
                          where i.purchase_order_id = po.id and i.quantity_received < i.quantity) then 'received'::public.po_status
        else 'partial'::public.po_status end
     where po.id = v_po.id;
  end if;

  perform public._refresh_alerts(p_company, array[p_product]);
  return v_batch;
end $$;

-- ---------------------------------------------------------------------------
-- Inventário (contagem) de um lote
-- ---------------------------------------------------------------------------
create or replace function public.count_batch(p_company uuid, p_batch uuid, p_counted numeric, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_batch public.product_batches;
  v_product public.products;
  v_delta numeric;
  v_pid uuid;
begin
  perform public.assert_permission(p_company, 'stock.adjust');
  if p_counted is null or p_counted < 0 then raise exception 'Quantidade contada inválida.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do ajuste.'; end if;

  select product_id into v_pid from public.product_batches where id = p_batch and company_id = p_company;
  if not found then raise exception 'Lote não encontrado.'; end if;
  select * into v_product from public.products where id = v_pid for update;
  select * into v_batch from public.product_batches where id = p_batch for update;

  v_delta := p_counted - v_batch.quantity_current;
  if v_delta = 0 then return; end if;
  if p_counted > v_batch.quantity_initial * 10 then raise exception 'Quantidade contada fora do esperado para o lote.'; end if;

  update public.product_batches set quantity_current = p_counted where id = p_batch;
  update public.products set stock_qty = stock_qty + v_delta where id = v_product.id;
  insert into public.stock_movements(company_id, product_id, batch_id, type, quantity, unit_cost, balance_after,
         reference_type, reason, user_id)
  values (p_company, v_product.id, p_batch, case when v_delta > 0 then 'adjustment_in' else 'adjustment_out' end::public.movement_type,
          v_delta, v_batch.unit_cost, v_product.stock_qty + v_delta, 'manual', p_reason, auth.uid());

  perform public._raise_alert(p_company, 'stock_divergence',
    case when abs(v_delta) * v_batch.unit_cost >= 100 then 'warning' else 'info' end::public.alert_severity,
    'Divergência de estoque',
    format('%s — lote %s: sistema %s, contado %s (diferença %s). Motivo: %s', v_product.name, coalesce(v_batch.lot_code, 's/n'),
           trim_scale(v_batch.quantity_current), trim_scale(p_counted), trim_scale(v_delta), p_reason),
    v_product.id, p_batch);
  perform public._refresh_alerts(p_company, array[v_product.id]);
end $$;

-- ---------------------------------------------------------------------------
-- Baixa de lote: perda por vencimento, avaria ou devolução ao fornecedor
-- ---------------------------------------------------------------------------
create or replace function public.write_off_batch(p_company uuid, p_batch uuid, p_quantity numeric,
  p_type public.movement_type, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_batch public.product_batches;
  v_product public.products;
  v_qty numeric;
  v_pid uuid;
begin
  perform public.assert_permission(p_company, 'batches.discard');
  if p_type not in ('loss_expiry','loss_damage','return_supplier') then raise exception 'Tipo de baixa inválido.'; end if;

  select product_id into v_pid from public.product_batches where id = p_batch and company_id = p_company;
  if not found then raise exception 'Lote não encontrado.'; end if;
  select * into v_product from public.products where id = v_pid for update;
  select * into v_batch from public.product_batches where id = p_batch for update;

  v_qty := coalesce(p_quantity, v_batch.quantity_current);
  if v_qty <= 0 or v_qty > v_batch.quantity_current then
    raise exception 'Quantidade inválida (saldo do lote: %).', trim_scale(v_batch.quantity_current);
  end if;

  update public.product_batches
     set quantity_current = quantity_current - v_qty,
         discarded_at = case when quantity_current - v_qty = 0 then now() else discarded_at end
   where id = p_batch;
  update public.products set stock_qty = stock_qty - v_qty where id = v_product.id;
  insert into public.stock_movements(company_id, product_id, batch_id, type, quantity, unit_cost, balance_after,
         reference_type, reason, user_id)
  values (p_company, v_product.id, p_batch, p_type, -v_qty, v_batch.unit_cost, v_product.stock_qty - v_qty,
          'manual', p_reason, auth.uid());

  perform public._refresh_alerts(p_company, array[v_product.id]);
end $$;

-- ---------------------------------------------------------------------------
-- Pedidos de compra
-- ---------------------------------------------------------------------------
create or replace function public.create_purchase_order(p_company uuid, p_supplier uuid, p_expected_at date,
  p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_po uuid;
  v_number bigint;
  v_terms int;
  it jsonb;
begin
  perform public.assert_permission(p_company, 'purchases.write');
  perform public.assert_feature(p_company, 'suppliers');
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'O pedido precisa ter ao menos um item.';
  end if;
  select payment_terms_days into v_terms from public.suppliers where id = p_supplier and company_id = p_company and active;
  if not found then raise exception 'Fornecedor inválido.'; end if;

  update public.companies set next_po_number = next_po_number + 1 where id = p_company returning next_po_number - 1 into v_number;
  insert into public.purchase_orders(company_id, number, supplier_id, expected_at, payment_terms_days, notes, created_by)
  values (p_company, v_number, p_supplier, p_expected_at, v_terms, p_notes, auth.uid()) returning id into v_po;

  for it in select * from jsonb_array_elements(p_items) loop
    if not exists (select 1 from public.products where id = (it->>'product_id')::uuid and company_id = p_company) then
      raise exception 'Produto inválido no pedido.';
    end if;
    insert into public.purchase_order_items(company_id, purchase_order_id, product_id, quantity, unit_cost)
    values (p_company, v_po, (it->>'product_id')::uuid, (it->>'quantity')::numeric, (it->>'unit_cost')::numeric);
  end loop;

  update public.purchase_orders set total = (select coalesce(sum(round(quantity * unit_cost, 2)), 0)
    from public.purchase_order_items where purchase_order_id = v_po) where id = v_po;
  perform public.write_audit(p_company, 'create', 'purchase_orders', v_po::text, jsonb_build_object('number', v_number));
  return v_po;
end $$;

create or replace function public.set_purchase_order_status(p_company uuid, p_po uuid, p_status public.po_status)
returns void language plpgsql security definer set search_path = public as $$
declare v_old public.po_status;
begin
  perform public.assert_permission(p_company, 'purchases.write');
  if p_status not in ('sent','cancelled') then raise exception 'Status inválido.'; end if;
  select status into v_old from public.purchase_orders where id = p_po and company_id = p_company for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if v_old in ('received','cancelled') then raise exception 'Pedido já encerrado.'; end if;
  if p_status = 'sent' and v_old <> 'draft' then raise exception 'Somente rascunhos podem ser enviados.'; end if;
  update public.purchase_orders set status = p_status where id = p_po;
  perform public.write_audit(p_company, 'status', 'purchase_orders', p_po::text, jsonb_build_object('de', v_old, 'para', p_status));
end $$;

-- ---------------------------------------------------------------------------
-- Caixa: abertura, sangria/suprimento, fechamento
-- ---------------------------------------------------------------------------
create or replace function public.open_cash_session(p_company uuid, p_register uuid, p_opening_amount numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.assert_permission(p_company, 'cash.manage');
  perform public.assert_feature(p_company, 'pos');
  if p_opening_amount is null or p_opening_amount < 0 then raise exception 'Valor de abertura inválido.'; end if;
  if not exists (select 1 from public.cash_registers where id = p_register and company_id = p_company and active) then
    raise exception 'Caixa inválido.';
  end if;
  if exists (select 1 from public.cash_sessions where company_id = p_company and opened_by = auth.uid() and status = 'open') then
    raise exception 'Você já possui um caixa aberto.';
  end if;
  begin
    insert into public.cash_sessions(company_id, register_id, opened_by, opening_amount)
    values (p_company, p_register, auth.uid(), p_opening_amount) returning id into v_id;
  exception when unique_violation then
    raise exception 'Este caixa já está aberto por outro operador.';
  end;
  perform public.write_audit(p_company, 'open', 'cash_sessions', v_id::text, jsonb_build_object('opening_amount', p_opening_amount));
  return v_id;
end $$;

create or replace function public._session_expected_cash(p_session uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select s.opening_amount
       + coalesce((select sum(p.amount) from public.sale_payments p join public.sales v on v.id = p.sale_id
                    where v.session_id = s.id and v.status = 'completed' and p.method = 'cash'), 0)
       - coalesce((select sum(v.change_amount) from public.sales v where v.session_id = s.id and v.status = 'completed'), 0)
       + coalesce((select sum(case when m.type = 'suprimento' then m.amount else -m.amount end)
                     from public.cash_movements m where m.session_id = s.id), 0)
    from public.cash_sessions s where s.id = p_session
$$;

create or replace function public._lock_own_session(p_company uuid, p_session uuid)
returns public.cash_sessions language plpgsql security definer set search_path = public as $$
declare v public.cash_sessions;
begin
  select * into v from public.cash_sessions where id = p_session and company_id = p_company for update;
  if not found then raise exception 'Sessão de caixa não encontrada.'; end if;
  if v.status <> 'open' then raise exception 'O caixa está fechado.'; end if;
  if v.opened_by <> auth.uid() and not public.has_permission(p_company, 'pos.authorize') then
    raise exception 'Este caixa pertence a outro operador.';
  end if;
  return v;
end $$;

create or replace function public.cash_movement(p_company uuid, p_session uuid, p_type public.cash_movement_type,
  p_amount numeric, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.cash_sessions;
begin
  perform public.assert_permission(p_company, 'cash.manage');
  v := public._lock_own_session(p_company, p_session);
  if p_amount is null or p_amount <= 0 then raise exception 'Valor inválido.'; end if;
  if p_type = 'sangria' and p_amount > public._session_expected_cash(p_session) then
    raise exception 'Sangria maior que o dinheiro disponível no caixa.';
  end if;
  insert into public.cash_movements(company_id, session_id, type, amount, reason, user_id)
  values (p_company, p_session, p_type, p_amount, p_reason, auth.uid());
  perform public.write_audit(p_company, p_type::text, 'cash_sessions', p_session::text,
    jsonb_build_object('amount', p_amount, 'reason', p_reason));
end $$;

create or replace function public.cash_session_summary(p_company uuid, p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.cash_sessions;
begin
  select * into v from public.cash_sessions where id = p_session and company_id = p_company;
  if not found then raise exception 'Sessão não encontrada.'; end if;
  if v.opened_by <> auth.uid() and not public.has_permission(p_company, 'reports.view') then
    raise exception 'Permissão negada' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'session', to_jsonb(v),
    'expected_cash', public._session_expected_cash(p_session),
    'sales_count', (select count(*) from public.sales where session_id = p_session and status = 'completed'),
    'sales_total', (select coalesce(sum(total), 0) from public.sales where session_id = p_session and status = 'completed'),
    'cancelled_count', (select count(*) from public.sales where session_id = p_session and status = 'cancelled'),
    'by_method', (select coalesce(jsonb_object_agg(method, amount), '{}'::jsonb) from (
        select p.method, sum(p.amount) as amount
          from public.sale_payments p join public.sales s on s.id = p.sale_id
         where s.session_id = p_session and s.status = 'completed' group by p.method) x),
    'change_total', (select coalesce(sum(change_amount), 0) from public.sales where session_id = p_session and status = 'completed'),
    'suprimentos', (select coalesce(sum(amount), 0) from public.cash_movements where session_id = p_session and type = 'suprimento'),
    'sangrias', (select coalesce(sum(amount), 0) from public.cash_movements where session_id = p_session and type = 'sangria')
  );
end $$;

create or replace function public.close_cash_session(p_company uuid, p_session uuid, p_counted numeric, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.cash_sessions;
  v_expected numeric;
  v_diff numeric;
begin
  perform public.assert_permission(p_company, 'cash.manage');
  v := public._lock_own_session(p_company, p_session);
  if p_counted is null or p_counted < 0 then raise exception 'Valor contado inválido.'; end if;
  v_expected := public._session_expected_cash(p_session);
  v_diff := p_counted - v_expected;
  update public.cash_sessions
     set status = 'closed', closed_by = auth.uid(), closed_at = now(),
         counted_amount = p_counted, expected_amount = v_expected, difference = v_diff, notes = p_notes
   where id = p_session;
  if abs(v_diff) >= 0.01 then
    perform public._raise_alert(p_company, 'cash_divergence',
      case when abs(v_diff) >= 50 then 'critical' else 'warning' end::public.alert_severity,
      'Diferença no fechamento de caixa',
      format('Esperado R$ %s, contado R$ %s (diferença R$ %s).', to_char(v_expected, 'FM999G999G990D00'),
             to_char(p_counted, 'FM999G999G990D00'), to_char(v_diff, 'FM999G999G990D00')));
  end if;
  perform public.write_audit(p_company, 'close', 'cash_sessions', p_session::text,
    jsonb_build_object('expected', v_expected, 'counted', p_counted, 'difference', v_diff));
  return public.cash_session_summary(p_company, p_session);
end $$;

-- ---------------------------------------------------------------------------
-- VENDA (PDV) — o coração transacional
-- payload:
-- {
--   "client_request_id": uuid,          -- gerado no front; repetir = mesma venda
--   "session_id": uuid,
--   "items": [{"product_id": uuid, "quantity": n, "discount": n?}],
--   "discount": n?,                      -- desconto no total
--   "payments": [{"method": "cash|pix|credit_card|debit_card", "amount": n}],
--   "customer_document": text?,
--   "authorizer_email": text?, "authorizer_pin": text?
-- }
-- ---------------------------------------------------------------------------
create or replace function public.create_sale(p_company uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_req uuid := (p_payload->>'client_request_id')::uuid;
  v_existing public.sales;
  v_session public.cash_sessions;
  v_settings public.company_settings;
  v_today date := public.company_today(p_company);
  v_sale uuid;
  v_number bigint;
  v_subtotal numeric := 0;
  v_item_disc numeric := 0;
  v_sale_disc numeric := round(coalesce((p_payload->>'discount')::numeric, 0), 2);
  v_total numeric;
  v_paid numeric := 0;
  v_cash numeric := 0;
  v_noncash numeric := 0;
  v_change numeric;
  v_cost_total numeric := 0;
  v_authorizer uuid;
  v_products uuid[];
  v_remaining_disc numeric;
  v_lines int;
  v_i int := 0;
  r record;
  b record;
  v_item uuid;
  v_need numeric;
  v_take numeric;
  v_item_cost numeric;
  v_stock numeric;
  v_expired numeric;
  pay jsonb;
begin
  perform public.assert_permission(p_company, 'pos.sell');
  perform public.assert_feature(p_company, 'pos');
  if v_req is null then raise exception 'client_request_id obrigatório.'; end if;

  -- idempotência: mesma requisição -> mesma venda
  select * into v_existing from public.sales where company_id = p_company and client_request_id = v_req;
  if found then
    return jsonb_build_object('sale_id', v_existing.id, 'number', v_existing.number, 'total', v_existing.total,
                              'change', v_existing.change_amount, 'duplicate', true);
  end if;

  select * into v_session from public.cash_sessions
   where id = (p_payload->>'session_id')::uuid and company_id = p_company for share;
  if not found or v_session.status <> 'open' then raise exception 'Abra o caixa antes de vender.'; end if;
  if v_session.opened_by <> v_uid then raise exception 'Este caixa pertence a outro operador.'; end if;

  select * into v_settings from public.company_settings where company_id = p_company;

  if jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'A venda não possui itens.';
  end if;
  if jsonb_array_length(p_payload->'items') > 500 then raise exception 'Itens demais em uma única venda.'; end if;
  if v_sale_disc < 0 then raise exception 'Desconto inválido.'; end if;

  -- consolida itens repetidos e trava produtos em ordem determinística
  if to_regclass('pg_temp._lines') is not null then drop table _lines; end if;
  create temp table _lines on commit drop as
  select (x->>'product_id')::uuid as product_id,
         sum((x->>'quantity')::numeric) as quantity,
         sum(round(coalesce((x->>'discount')::numeric, 0), 2)) as discount
    from jsonb_array_elements(p_payload->'items') x
   group by 1;

  if exists (select 1 from _lines where quantity is null or quantity <= 0 or discount < 0) then
    raise exception 'Quantidade ou desconto inválido em um item.';
  end if;

  perform 1 from public.products p
   where p.company_id = p_company and p.id in (select product_id from _lines)
   order by p.id for update;

  alter table _lines add column name text, add column unit text, add column unit_price numeric,
    add column gross numeric, add column net numeric;
  update _lines l set name = p.name, unit = p.unit, unit_price = p.sale_price,
         gross = round(l.quantity * p.sale_price, 2)
    from public.products p
   where p.id = l.product_id and p.company_id = p_company and p.active;

  if exists (select 1 from _lines where name is null) then
    raise exception 'Produto inexistente ou inativo na venda.';
  end if;
  if exists (select 1 from _lines where unit = 'un' and quantity <> trunc(quantity)) then
    raise exception 'Produtos vendidos por unidade não aceitam quantidade fracionada.';
  end if;
  if exists (select 1 from _lines where discount > gross) then
    raise exception 'Desconto do item maior que o valor do item.';
  end if;

  update _lines set net = gross - discount;
  select sum(gross), sum(discount) into v_subtotal, v_item_disc from _lines;
  if v_sale_disc > v_subtotal - v_item_disc then raise exception 'Desconto maior que o total da venda.'; end if;

  -- rateia o desconto do total proporcionalmente nos itens (relatórios por produto ficam exatos)
  v_remaining_disc := v_sale_disc;
  select count(*) into v_lines from _lines;
  for r in select product_id, net from _lines order by product_id loop
    v_i := v_i + 1;
    if v_i = v_lines then
      v_take := v_remaining_disc;
    else
      v_take := case when v_subtotal - v_item_disc = 0 then 0
                     else round(v_sale_disc * r.net / (v_subtotal - v_item_disc), 2) end;
      v_take := least(v_take, v_remaining_disc, r.net);
    end if;
    update _lines set discount = discount + v_take, net = net - v_take where product_id = r.product_id;
    v_remaining_disc := v_remaining_disc - v_take;
  end loop;
  if v_remaining_disc <> 0 then raise exception 'Falha ao ratear desconto.'; end if;

  v_total := v_subtotal - v_item_disc - v_sale_disc;

  -- desconto acima do limite do operador exige supervisor
  if v_subtotal > 0 and (v_item_disc + v_sale_disc) / v_subtotal * 100 > v_settings.cashier_max_discount_pct then
    v_authorizer := public._resolve_authorizer(p_company, p_payload->>'authorizer_email', p_payload->>'authorizer_pin');
    if v_authorizer is null then
      return jsonb_build_object('error', 'Autorização inválida: e-mail ou PIN do supervisor incorretos.', 'code', 'AUTH_INVALID');
    end if;
  end if;

  -- pagamentos
  if jsonb_typeof(p_payload->'payments') <> 'array' or jsonb_array_length(p_payload->'payments') = 0 then
    raise exception 'Informe a forma de pagamento.';
  end if;
  for pay in select * from jsonb_array_elements(p_payload->'payments') loop
    if (pay->>'amount')::numeric is null or (pay->>'amount')::numeric <= 0 then raise exception 'Valor de pagamento inválido.'; end if;
    if (pay->>'method')::public.payment_method = 'cash' then
      v_cash := v_cash + round((pay->>'amount')::numeric, 2);
    else
      v_noncash := v_noncash + round((pay->>'amount')::numeric, 2);
    end if;
  end loop;
  v_paid := v_cash + v_noncash;
  if v_noncash > v_total then raise exception 'Pagamentos em cartão/PIX não podem exceder o total.'; end if;
  if v_paid < v_total then raise exception 'Pagamento insuficiente: faltam R$ %.', to_char(v_total - v_paid, 'FM999G999G990D00'); end if;
  v_change := v_paid - v_total;
  if v_change > v_cash then raise exception 'Troco só pode ser dado em dinheiro.'; end if;

  update public.companies set next_sale_number = next_sale_number + 1
   where id = p_company returning next_sale_number - 1 into v_number;

  insert into public.sales(company_id, number, session_id, client_request_id, subtotal, discount, total,
         paid_amount, change_amount, customer_document, discount_authorized_by, user_id)
  values (p_company, v_number, v_session.id, v_req, v_subtotal, v_item_disc + v_sale_disc, v_total,
          v_paid, v_change, nullif(regexp_replace(coalesce(p_payload->>'customer_document',''), '\D', '', 'g'), ''),
          case when v_authorizer is not null then v_authorizer end, v_uid)
  returning id into v_sale;

  -- baixa por lote, FEFO, bloqueando lotes vencidos
  for r in select * from _lines order by product_id loop
    insert into public.sale_items(company_id, sale_id, product_id, product_name, quantity, unit_price, discount, total)
    values (p_company, v_sale, r.product_id, r.name, r.quantity, r.unit_price, r.discount, r.net)
    returning id into v_item;

    select stock_qty into v_stock from public.products where id = r.product_id;
    v_need := r.quantity;
    v_item_cost := 0;
    for b in select id, quantity_current, unit_cost from public.product_batches
              where product_id = r.product_id and quantity_current > 0
                and (expires_at is null or expires_at >= v_today)
              order by expires_at nulls last, created_at
              for update loop
      exit when v_need <= 0;
      v_take := least(v_need, b.quantity_current);
      update public.product_batches set quantity_current = quantity_current - v_take where id = b.id;
      insert into public.sale_item_batches(sale_item_id, company_id, batch_id, quantity, unit_cost)
      values (v_item, p_company, b.id, v_take, b.unit_cost);
      v_stock := v_stock - v_take;
      insert into public.stock_movements(company_id, product_id, batch_id, type, quantity, unit_cost, balance_after,
             reference_type, reference_id, user_id)
      values (p_company, r.product_id, b.id, 'sale', -v_take, b.unit_cost, v_stock, 'sale', v_sale, v_uid);
      v_item_cost := v_item_cost + v_take * b.unit_cost;
      v_need := v_need - v_take;
    end loop;

    if v_need > 0 then
      select coalesce(sum(quantity_current), 0) into v_expired from public.product_batches
       where product_id = r.product_id and quantity_current > 0 and expires_at < v_today;
      if v_expired > 0 then
        raise exception 'Estoque insuficiente de "%": faltam % %, e % % estão em lotes VENCIDOS (venda bloqueada).',
          r.name, trim_scale(v_need), r.unit, trim_scale(v_expired), r.unit using errcode = 'P0409';
      end if;
      raise exception 'Estoque insuficiente de "%": faltam % %.', r.name, trim_scale(v_need), r.unit using errcode = 'P0409';
    end if;

    update public.products set stock_qty = v_stock where id = r.product_id;
    update public.sale_items set unit_cost = round(v_item_cost / r.quantity, 4) where id = v_item;
    v_cost_total := v_cost_total + v_item_cost;
  end loop;

  update public.sales set cost_total = round(v_cost_total, 4) where id = v_sale;

  insert into public.sale_payments(company_id, sale_id, method, amount)
  select p_company, v_sale, (x->>'method')::public.payment_method, round((x->>'amount')::numeric, 2)
    from jsonb_array_elements(p_payload->'payments') x;

  if v_authorizer is not null then
    perform public.write_audit(p_company, 'discount_authorized', 'sales', v_sale::text,
      jsonb_build_object('number', v_number, 'discount', v_item_disc + v_sale_disc, 'subtotal', v_subtotal,
                         'authorized_by', v_authorizer));
  end if;

  select array_agg(product_id) into v_products from _lines;
  perform public._refresh_alerts(p_company, v_products);

  return jsonb_build_object('sale_id', v_sale, 'number', v_number, 'total', v_total, 'change', v_change, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------------------
-- Cancelamento de venda (com autorização) — estorna exatamente os lotes usados
-- ---------------------------------------------------------------------------
create or replace function public.cancel_sale(p_company uuid, p_sale uuid, p_reason text,
  p_authorizer_email text default null, p_authorizer_pin text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_sale public.sales;
  v_authorizer uuid;
  v_products uuid[];
  r record;
  v_stock numeric;
begin
  perform public.assert_permission(p_company, 'pos.sell');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;

  select * into v_sale from public.sales where id = p_sale and company_id = p_company for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v_sale.status = 'cancelled' then raise exception 'Venda já cancelada.'; end if;
  if v_sale.user_id <> auth.uid() and not public.has_permission(p_company, 'pos.authorize') then
    raise exception 'Somente o operador da venda ou um supervisor podem cancelá-la.';
  end if;

  v_authorizer := public._resolve_authorizer(p_company, p_authorizer_email, p_authorizer_pin);
  if v_authorizer is null then
    return jsonb_build_object('error', 'Autorização inválida: e-mail ou PIN do supervisor incorretos.', 'code', 'AUTH_INVALID');
  end if;

  select array_agg(distinct product_id order by product_id) into v_products from public.sale_items where sale_id = p_sale;
  perform 1 from public.products where id = any(v_products) order by id for update;

  for r in select si.product_id, sib.batch_id, sib.quantity, sib.unit_cost
             from public.sale_items si join public.sale_item_batches sib on sib.sale_item_id = si.id
            where si.sale_id = p_sale order by si.product_id, sib.batch_id loop
    update public.product_batches set quantity_current = quantity_current + r.quantity, discarded_at = null where id = r.batch_id;
    update public.products set stock_qty = stock_qty + r.quantity where id = r.product_id returning stock_qty into v_stock;
    insert into public.stock_movements(company_id, product_id, batch_id, type, quantity, unit_cost, balance_after,
           reference_type, reference_id, reason, user_id)
    values (p_company, r.product_id, r.batch_id, 'sale_cancel', r.quantity, r.unit_cost, v_stock, 'sale', p_sale, p_reason, auth.uid());
  end loop;

  update public.sales set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_authorized_by = v_authorizer, cancel_reason = p_reason
   where id = p_sale;

  perform public._raise_alert(p_company, 'sale_cancelled', 'warning', 'Venda cancelada',
    format('Venda nº %s (R$ %s) cancelada. Motivo: %s', v_sale.number, to_char(v_sale.total, 'FM999G999G990D00'), p_reason));
  perform public.write_audit(p_company, 'cancel', 'sales', p_sale::text,
    jsonb_build_object('number', v_sale.number, 'total', v_sale.total, 'reason', p_reason, 'authorized_by', v_authorizer));
  perform public._refresh_alerts(p_company, v_products);
  return jsonb_build_object('ok', true);
end $$;

