-- =============================================================================
-- Testes de integração das regras de negócio (PostgreSQL puro + stub do auth)
-- Executar: ver supabase/tests/run.sh
-- Cada bloco falha com exceção se uma regra for violada.
-- =============================================================================
\set ON_ERROR_STOP 1

-- usuários de teste
-- as datas do teste seguem o fuso das empresas (America/Sao_Paulo), como o sistema
set timezone = 'America/Sao_Paulo';
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'dono@mercadoa.com', '{"full_name":"Dono A"}'),
  ('00000000-0000-0000-0000-00000000000c', 'caixa@mercadoa.com', '{"full_name":"Caixa A"}'),
  ('00000000-0000-0000-0000-00000000000d', 'gerente@mercadoa.com', '{"full_name":"Gerente A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'dono@mercadob.com', '{"full_name":"Dono B"}');

create temp table t(k text primary key, v uuid);
grant all on t to authenticated;

-- ---------------------------------------------------------------- empresas
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into t select 'A', public.create_company('Mercado A', '12.345.678/0001-90');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into t select 'B', public.create_company('Mercado B');

-- ---------------------------------------------------------------- cadastro (dono A)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.categories(company_id, name) select v, 'Laticínios' from t where k = 'A';
insert into public.suppliers(company_id, name, cnpj, payment_terms_days) select v, 'Laticínios Sul', '11222333000144', 28 from t where k = 'A';
insert into public.products(company_id, name, barcode, sku, unit, cost_price, sale_price, min_stock, track_expiry, category_id, supplier_id)
select a.v, 'Iogurte Natural 170g', '7891000100103', 'IOG-170', 'un', 2.10, 4.50, 10, true,
       (select id from public.categories limit 1), (select id from public.suppliers limit 1)
  from t a where a.k = 'A';
insert into public.products(company_id, name, barcode, unit, cost_price, sale_price, min_stock, track_expiry)
select v, 'Arroz 5kg', '7891000200200', 'un', 0, 27.90, 5, false from t where k = 'A';
insert into t select 'IOG', id from public.products where sku = 'IOG-170';
insert into t select 'ARROZ', id from public.products where barcode = '7891000200200';
insert into t select 'CAT', id from public.categories limit 1;

-- saldo não pode ser editado diretamente
do $$ begin
  update public.products set stock_qty = 999;
  raise exception 'FALHA: update direto de stock_qty permitido';
exception when insufficient_privilege then raise notice 'ok: stock_qty protegido';
end $$;
-- produto não pode nascer com saldo
do $$ begin
  insert into public.products(company_id, name, stock_qty) select v, 'X', 5 from t where k = 'A';
  raise exception 'FALHA: insert com saldo permitido';
exception when insufficient_privilege then raise notice 'ok: insert com saldo bloqueado';
end $$;
-- lote vencido não entra
do $$ begin
  perform public.receive_stock((select v from t where k='A'), (select v from t where k='IOG'), 10, 2, 'L0', null, current_date - 1);
  raise exception 'FALHA: entrada de lote vencido permitida';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if;
  raise notice 'ok: %', sqlerrm;
end $$;
-- produto com validade exige data
do $$ begin
  perform public.receive_stock((select v from t where k='A'), (select v from t where k='IOG'), 10, 2, 'L0');
  raise exception 'FALHA: entrada sem validade permitida';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if;
  raise notice 'ok: %', sqlerrm;
end $$;

-- entradas: L1 (vai "vencer"), L2 vence em 5 dias, L3 em 60 dias
insert into t select 'L1', public.receive_stock((select v from t where k='A'), (select v from t where k='IOG'), 6, 2.00, 'L1', null, current_date + 1);
insert into t select 'L2', public.receive_stock((select v from t where k='A'), (select v from t where k='IOG'), 10, 2.20, 'L2', null, current_date + 5);
insert into t select 'L3', public.receive_stock((select v from t where k='A'), (select v from t where k='IOG'), 20, 2.50, 'L3', current_date - 2, current_date + 60);
insert into t select 'R1', public.receive_stock((select v from t where k='A'), (select v from t where k='ARROZ'), 30, 21.00);

do $$ declare p public.products; begin
  select * into p from public.products where id = (select v from t where k='IOG');
  assert p.stock_qty = 36, 'saldo esperado 36, obtido ' || p.stock_qty;
  -- custo médio ponderado: (6*2 + 10*2.2 + 20*2.5)/36 = 2.3333
  assert p.cost_price = 2.3333, 'custo médio esperado 2.3333, obtido ' || p.cost_price;
  raise notice 'ok: entradas, saldo e custo médio';
end $$;

-- ---------------------------------------------------------------- isolamento entre empresas
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.products) = 0, 'FALHA: B enxerga produtos de A';
  assert (select count(*) from public.product_batches) = 0, 'FALHA: B enxerga lotes de A';
  assert (select count(*) from public.suppliers) = 0, 'FALHA: B enxerga fornecedores de A';
  assert (select count(*) from public.companies) = 1, 'FALHA: B enxerga outras empresas';
  raise notice 'ok: leitura isolada';
end $$;
do $$ begin
  insert into public.products(company_id, name) select v, 'invasor' from t where k = 'A';
  raise exception 'FALHA: B inseriu produto em A';
exception when insufficient_privilege then raise notice 'ok: insert cruzado bloqueado';
end $$;
do $$ begin
  perform public.receive_stock((select v from t where k='A'), (select v from t where k='ARROZ'), 1, 1);
  raise exception 'FALHA: B deu entrada em A';
exception when insufficient_privilege then raise notice 'ok: rpc cruzada bloqueada';
end $$;
do $$ begin
  -- B tenta usar categoria de A em produto próprio (FK composta)
  insert into public.products(company_id, name, category_id)
  select (select v from t where k='B'), 'x', (select v from t where k='CAT');
  raise exception 'FALHA: referência cruzada aceita';
exception when foreign_key_violation then raise notice 'ok: FK composta impede referência cruzada';
end $$;
do $$ begin
  perform public.dashboard_summary((select v from t where k='A'));
  raise exception 'FALHA: B leu dashboard de A';
exception when insufficient_privilege then raise notice 'ok: dashboard cruzado bloqueado';
end $$;
do $$ begin
  perform public._refresh_alerts((select v from t where k='A'));
  raise exception 'FALHA: função interna exposta';
exception when insufficient_privilege then raise notice 'ok: função interna não executável';
end $$;

-- ---------------------------------------------------------------- equipe (convites + PIN)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.invite_member((select v from t where k='A'), 'Caixa@MercadoA.com', 'cashier');
select public.invite_member((select v from t where k='A'), 'gerente@mercadoa.com', 'manager');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin assert public.accept_invitations() = 1, 'convite do caixa não aceito'; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin assert public.accept_invitations() = 1, 'convite do gerente não aceito'; end $$;
select public.set_authorization_pin((select v from t where k='A'), '4321');

-- caixa não tem acesso gerencial
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  perform public.dashboard_summary((select v from t where k='A'));
  raise exception 'FALHA: caixa acessou dashboard';
exception when insufficient_privilege then raise notice 'ok: caixa sem dashboard';
end $$;
do $$ begin
  assert (select count(*) from public.audit_logs) = 0, 'FALHA: caixa lê auditoria';
  assert (select count(*) from public.products) = 2, 'caixa deve ver produtos';
  raise notice 'ok: caixa vê produtos, não vê auditoria';
end $$;
do $$ begin
  perform public.set_authorization_pin((select v from t where k='A'), '1111');
  raise exception 'FALHA: caixa definiu PIN de supervisor';
exception when insufficient_privilege then raise notice 'ok: caixa não define PIN';
end $$;

-- ---------------------------------------------------------------- "vence" o lote L1 (simula passagem do tempo)
reset role;
update public.product_batches set expires_at = current_date - 1 where id = (select v from t where k='L1');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';

-- ---------------------------------------------------------------- PDV
insert into t select 'S', public.open_cash_session((select v from t where k='A'),
  (select id from public.cash_registers limit 1), 100);

do $$ begin
  perform public.open_cash_session((select v from t where k='A'), (select id from public.cash_registers limit 1), 0);
  raise exception 'FALHA: dois caixas abertos';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if; raise notice 'ok: %', sqlerrm;
end $$;

-- venda 1: 12 iogurtes + 1 arroz, dinheiro 100 -> FEFO deve pular L1 (vencido), consumir L2 (10) e L3 (2)
do $$ declare r jsonb; begin
  r := public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', '11111111-1111-1111-1111-111111111111',
    'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(
       jsonb_build_object('product_id', (select v from t where k='IOG'), 'quantity', 12),
       jsonb_build_object('product_id', (select v from t where k='ARROZ'), 'quantity', 1)),
    'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',100))));
  assert (r->>'total')::numeric = 81.90, 'total esperado 81.90: ' || r;
  assert (r->>'change')::numeric = 18.10, 'troco esperado 18.10: ' || r;
  assert (select quantity_current from public.product_batches where id = (select v from t where k='L1')) = 6, 'FALHA: vendeu lote vencido';
  assert (select quantity_current from public.product_batches where id = (select v from t where k='L2')) = 0, 'L2 deveria zerar';
  assert (select quantity_current from public.product_batches where id = (select v from t where k='L3')) = 18, 'L3 deveria ter 18';
  raise notice 'ok: venda FEFO, vencido bloqueado, troco %', r->>'change';
end $$;

-- idempotência
do $$ declare r jsonb; begin
  r := public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', '11111111-1111-1111-1111-111111111111',
    'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(jsonb_build_object('product_id', (select v from t where k='IOG'), 'quantity', 12)),
    'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',100))));
  assert (r->>'duplicate')::boolean, 'FALHA: venda duplicada criada';
  assert (select count(*) from public.sales) = 1, 'FALHA: mais de uma venda';
  raise notice 'ok: idempotência';
end $$;

-- estoque vendável insuficiente (18 válidos + 6 vencidos): pedir 20 deve falhar citando vencidos
do $$ begin
  perform public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', gen_random_uuid(), 'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(jsonb_build_object('product_id', (select v from t where k='IOG'), 'quantity', 20)),
    'payments', jsonb_build_array(jsonb_build_object('method','pix','amount',90))));
  raise exception 'FALHA: vendeu além do estoque válido';
exception when sqlstate 'P0409' then raise notice 'ok: %', sqlerrm;
end $$;

-- pagamento: cartão não pode gerar troco; pagamento insuficiente
do $$ begin
  perform public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', gen_random_uuid(), 'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(jsonb_build_object('product_id', (select v from t where k='ARROZ'), 'quantity', 1)),
    'payments', jsonb_build_array(jsonb_build_object('method','credit_card','amount',50))));
  raise exception 'FALHA: troco em cartão';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if; raise notice 'ok: %', sqlerrm;
end $$;

-- desconto de 20% sem autorização -> exige supervisor
do $$ begin
  perform public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', gen_random_uuid(), 'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(jsonb_build_object('product_id', (select v from t where k='ARROZ'), 'quantity', 1)),
    'discount', 5.58,
    'payments', jsonb_build_array(jsonb_build_object('method','pix','amount',22.32))));
  raise exception 'FALHA: desconto alto sem autorização';
exception when sqlstate 'P0401' then raise notice 'ok: %', sqlerrm;
end $$;
-- PIN errado
do $$ declare r jsonb; begin
  r := public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', gen_random_uuid(), 'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(jsonb_build_object('product_id', (select v from t where k='ARROZ'), 'quantity', 1)),
    'discount', 5.58, 'authorizer_email', 'gerente@mercadoa.com', 'authorizer_pin', '0000',
    'payments', jsonb_build_array(jsonb_build_object('method','pix','amount',22.32))));
  assert r->>'code' = 'AUTH_INVALID', 'FALHA: PIN errado aceito';
  raise notice 'ok: PIN incorreto recusado';
end $$;
-- PIN correto, pagamento dividido (pix + dinheiro)
do $$ declare r jsonb; begin
  r := public.create_sale((select v from t where k='A'), jsonb_build_object(
    'client_request_id', '22222222-2222-2222-2222-222222222222', 'session_id', (select v from t where k='S'),
    'items', jsonb_build_array(
        jsonb_build_object('product_id', (select v from t where k='ARROZ'), 'quantity', 1),
        jsonb_build_object('product_id', (select v from t where k='IOG'), 'quantity', 2, 'discount', 1)),
    'discount', 5.00, 'authorizer_email', 'gerente@mercadoa.com', 'authorizer_pin', '4321',
    'payments', jsonb_build_array(jsonb_build_object('method','pix','amount',20), jsonb_build_object('method','cash','amount',20))));
  -- subtotal 27.90 + 9.00 = 36.90; desconto 1 + 5 = 6; total 30.90; troco 9.10
  assert (r->>'total')::numeric = 30.90, 'total incorreto ' || r;
  assert (r->>'change')::numeric = 9.10, 'troco incorreto ' || r;
  assert (select sum(si.total) from public.sale_items si join public.sales s on s.id = si.sale_id where s.number = 2) = 30.90,
    'rateio do desconto incorreto';
  assert (select discount_authorized_by from public.sales where number = 2) = '00000000-0000-0000-0000-00000000000d', 'autorizador não registrado';
  raise notice 'ok: desconto autorizado por PIN, pagamento dividido, rateio';
end $$;

-- cancelamento pelo caixa exige PIN; estorna os mesmos lotes
do $$ begin
  perform public.cancel_sale((select v from t where k='A'), (select id from public.sales where number = 1), 'Cliente desistiu');
  raise exception 'FALHA: cancelamento sem autorização';
exception when sqlstate 'P0401' then raise notice 'ok: cancelamento exige supervisor';
end $$;
do $$ declare r jsonb; begin
  r := public.cancel_sale((select v from t where k='A'), (select id from public.sales where number = 1), 'Cliente desistiu',
                          'gerente@mercadoa.com', '4321');
  assert (r->>'ok')::boolean, 'cancelamento falhou ' || r;
  -- venda 1 tirou 10 de L2 e 2 de L3; venda 2 tirou mais 2 de L3 (L3=16). Estorno: L2=10, L3=18
  assert (select quantity_current from public.product_batches where id = (select v from t where k='L2')) = 10, 'L2 não estornado';
  assert (select quantity_current from public.product_batches where id = (select v from t where k='L3')) = 18, 'L3 não estornado';
  raise notice 'ok: cancelamento estornou lotes';
end $$;

-- sangria e fechamento
select public.cash_movement((select v from t where k='A'), (select v from t where k='S'), 'sangria', 50, 'Depósito');
do $$ declare r jsonb; begin
  -- esperado: 100 abertura + (venda1 cancelada) + venda2 dinheiro 20 - troco 9.10 - sangria 50 = 60.90
  r := public.close_cash_session((select v from t where k='A'), (select v from t where k='S'), 60.00);
  assert (r->>'expected_cash')::numeric = 60.90, 'esperado 60.90: ' || (r->>'expected_cash');
  assert (r->'session'->>'difference')::numeric = -0.90, 'diferença incorreta';
  raise notice 'ok: fechamento de caixa com diferença %', r->'session'->>'difference';
end $$;

-- ---------------------------------------------------------------- estoque: inventário e perdas (gerente)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select public.write_off_batch((select v from t where k='A'), (select v from t where k='L1'), null, 'loss_expiry', 'Vencido');
select public.count_batch((select v from t where k='A'), (select v from t where k='R1'), 27, 'Contagem mensal');

-- ---------------------------------------------------------------- consistência global
reset role;
do $$ declare bad int; begin
  -- saldo do produto = soma dos lotes
  select count(*) into bad from public.products p
   where p.stock_qty <> coalesce((select sum(quantity_current) from public.product_batches b where b.product_id = p.id), 0);
  assert bad = 0, 'FALHA: produto x lotes divergente';
  -- saldo do produto = soma das movimentações
  select count(*) into bad from public.products p
   where p.stock_qty <> coalesce((select sum(quantity) from public.stock_movements m where m.product_id = p.id), 0);
  assert bad = 0, 'FALHA: produto x movimentações divergente';
  -- saldo do produto = balance_after da última movimentação
  select count(*) into bad from public.products p
   where p.stock_qty <> coalesce((select balance_after from public.stock_movements m where m.product_id = p.id order by id desc limit 1), 0);
  assert bad = 0, 'FALHA: balance_after divergente';
  -- itens de venda = soma das alocações por lote
  select count(*) into bad from public.sale_items si
   where si.quantity <> (select sum(quantity) from public.sale_item_batches b where b.sale_item_id = si.id);
  assert bad = 0, 'FALHA: alocação por lote divergente';
  raise notice 'ok: consistência produto = lotes = movimentações';
end $$;

-- ---------------------------------------------------------------- análises (dono)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ declare d jsonb; begin
  d := public.dashboard_summary((select v from t where k='A'));
  assert (d->'today'->>'revenue')::numeric = 30.90, 'faturamento do dia incorreto: ' || (d->'today');
  assert (d->>'products_count')::int = 2;
  raise notice 'ok: dashboard hoje=% lucro=% alertas=%', d->'today'->>'revenue', d->'today'->>'profit', d->>'alerts_unread';
end $$;
select status, product_name, lot_code, days_left, quantity, suggestion from public.expiry_overview((select v from t where k='A'));
select name, stock_sellable, avg_daily, suggested_qty, priority from public.replenishment_suggestions((select v from t where k='A'));
select type, severity, title from public.alerts order by created_at;
select (public.report_financial((select v from t where k='A'), current_date - 30, current_date))->>'net_profit' as lucro_liquido;
select name, quantity, revenue, profit, margin_pct from public.report_products((select v from t where k='A'), current_date - 30, current_date);
select jsonb_pretty(public.unusual_activity((select v from t where k='A'), 30)->'cancellations_by_user');
select action, entity from public.audit_logs order by id;
-- alteração de configurações é auditada
update public.company_settings set expiry_warning_days = 45 where company_id = (select v from t where k='A');
do $$ begin
  assert exists (select 1 from public.audit_logs where entity = 'company_settings' and data ? 'expiry_warning_days'), 'FALHA: configurações sem auditoria';
  raise notice 'ok: configurações auditadas';
end $$;
-- o hash do PIN não pode ser lido nem pelo dono
do $$ begin
  begin
    perform auth_pin_hash from public.memberships limit 1;
    raise exception 'FALHA: hash do PIN legível';
  exception when insufficient_privilege then raise notice 'ok: hash do PIN inacessível';
  end;
  assert (select count(*) from public.memberships where has_auth_pin) >= 1, 'has_auth_pin deveria aparecer';
end $$;
reset role;
-- ---------------------------------------------------------------- cadastro em uma etapa
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'novo@cliente.com', '{"full_name":"Cliente Novo","company_name":"Mercado do Cliente","company_cnpj":"12.345.678/0001-90"}');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ declare c uuid; c2 uuid; begin
  c := public.complete_signup();
  assert c is not null, 'FALHA: empresa não criada no cadastro';
  assert (select name from public.companies where id = c) = 'Mercado do Cliente';
  assert (select cnpj from public.companies where id = c) = '12345678000190';
  assert (select role from public.memberships where company_id = c and user_id = auth.uid()) = 'owner';
  assert exists (select 1 from public.cash_registers where company_id = c), 'FALHA: caixa padrão';
  c2 := public.complete_signup();
  assert c2 is null, 'FALHA: cadastro criou empresa duas vezes';
  assert (select count(*) from public.memberships where user_id = auth.uid()) = 1;
  raise notice 'ok: cadastro em uma etapa cria o mercado uma única vez';
end $$;
reset role;
\echo '>>> TODOS OS TESTES PASSARAM'
