-- =============================================================================
-- Mercado Inteligente — 0004: dashboard, relatórios e análises (base da IA)
-- -----------------------------------------------------------------------------
-- Todos os números exibidos no sistema e usados pelo assistente de IA saem
-- destas funções — calculados no banco a partir dos dados reais.
-- =============================================================================

create or replace function public._tz(p_company uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select timezone from public.company_settings where company_id = p_company), 'America/Sao_Paulo')
$$;

-- totais de vendas concluídas num intervalo de datas locais [from, to]
create or replace function public._sales_window(p_company uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'revenue', coalesce(sum(s.total), 0),
    'cost',    coalesce(round(sum(s.cost_total), 2), 0),
    'profit',  coalesce(round(sum(s.total - s.cost_total), 2), 0),
    'count',   count(*),
    'avg_ticket', coalesce(round(avg(s.total), 2), 0))
  from public.sales s
  where s.company_id = p_company and s.status = 'completed'
    and s.created_at >= (p_from::timestamp at time zone public._tz(p_company))
    and s.created_at <  ((p_to + 1)::timestamp at time zone public._tz(p_company))
$$;

-- ---------------------------------------------------------------------------
-- Painel de validade (classificação VERDE / AMARELO / LARANJA / VERMELHO)
-- ---------------------------------------------------------------------------
create or replace function public.expiry_overview(p_company uuid)
returns table (
  batch_id uuid, product_id uuid, product_name text, barcode text, category text, location text, unit text,
  lot_code text, expires_at date, days_left integer, quantity numeric, unit_cost numeric, sale_price numeric,
  value_at_cost numeric, status text, avg_daily_sales numeric, projected_unsold numeric, suggestion text, fefo_rank integer
) language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_today date;
  v_warn int; v_crit int;
begin
  perform public.assert_permission(p_company, 'products.view');
  v_today := public.company_today(p_company);
  select expiry_warning_days, expiry_critical_days into v_warn, v_crit from public.company_settings where company_id = p_company;

  return query
  with sales30 as (
    select si.product_id, sum(si.quantity) / 30.0 as per_day
      from public.sale_items si join public.sales s on s.id = si.sale_id
     where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - interval '30 days'
     group by si.product_id
  ), base as (
    select b.id, p.id as pid, p.name, p.barcode, c.name as cat, p.location, p.unit, b.lot_code, b.expires_at,
           (b.expires_at - v_today)::int as dl, b.quantity_current, b.unit_cost, p.sale_price,
           coalesce(s.per_day, 0) as per_day,
           -- estoque de lotes que vencem ANTES deste (consumidos primeiro pelo FEFO)
           coalesce(sum(b.quantity_current) over (partition by b.product_id order by b.expires_at, b.created_at
                    rows between unbounded preceding and 1 preceding), 0) as ahead,
           row_number() over (partition by b.product_id order by b.expires_at, b.created_at)::int as rk
      from public.product_batches b
      join public.products p on p.id = b.product_id
      left join public.categories c on c.id = p.category_id
      left join sales30 s on s.product_id = p.id
     where b.company_id = p_company and b.quantity_current > 0 and b.expires_at is not null
  )
  select id, pid, name, barcode, cat, location, unit, lot_code, expires_at, dl, quantity_current, unit_cost, sale_price,
         round(quantity_current * unit_cost, 2),
         case when dl < 0 then 'red' when dl <= v_crit then 'orange' when dl <= v_warn then 'yellow' else 'green' end,
         round(per_day, 3),
         case when dl < 0 then quantity_current
              else greatest(0, round(quantity_current - greatest(0, per_day * greatest(dl, 0) - ahead), 3)) end,
         case
           when dl < 0 then 'Retirar da área de venda e registrar perda por vencimento (venda bloqueada).'
           when quantity_current - greatest(0, per_day * greatest(dl, 0) - ahead) > 0 and dl <= v_crit then
             format('Promoção urgente: sugerido %s%% de desconto; posicionar na frente da gôndola.',
                    case when dl <= 2 then 50 when dl <= 4 then 35 else 25 end)
           when quantity_current - greatest(0, per_day * greatest(dl, 0) - ahead) > 0 and dl <= v_warn then
             'Risco de sobra no vencimento: considerar promoção de 10–20% e não repor este item agora.'
           when dl <= v_warn then 'Vender primeiro (FEFO): giro atual deve escoar o lote no prazo.'
           else 'Dentro do prazo.'
         end,
         rk
    from base
   order by expires_at, name;
end $$;

-- ---------------------------------------------------------------------------
-- Dashboard
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_summary(p_company uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date;
  v_tz text;
  v_week date; v_month date;
  v_dow int; v_dom int;
  v_warn int;
  v_refreshed timestamptz;
  v_res jsonb;
begin
  perform public.assert_permission(p_company, 'dashboard.view');
  v_tz := public._tz(p_company);
  v_today := public.company_today(p_company);
  v_week := date_trunc('week', v_today)::date;
  v_month := date_trunc('month', v_today)::date;
  v_dow := v_today - v_week;
  v_dom := v_today - v_month;

  select expiry_warning_days, alerts_refreshed_at into v_warn, v_refreshed from public.company_settings where company_id = p_company;
  -- validade muda com o passar dos dias: recalcula alertas se estiverem velhos
  if v_refreshed is null or v_refreshed < now() - interval '30 minutes' then
    perform public._refresh_alerts(p_company, null);
  end if;

  select jsonb_build_object(
    'today',      public._sales_window(p_company, v_today, v_today),
    'yesterday',  public._sales_window(p_company, v_today - 1, v_today - 1),
    'week',       public._sales_window(p_company, v_week, v_today),
    'prev_week',  public._sales_window(p_company, v_week - 7, v_week - 7 + v_dow),
    'month',      public._sales_window(p_company, v_month, v_today),
    'prev_month', public._sales_window(p_company, (v_month - interval '1 month')::date,
                    least((v_month - interval '1 month')::date + v_dom, v_month - 1)),
    'products_count', (select count(*) from public.products where company_id = p_company and active),
    'low_stock_count', (select count(*) from public.products where company_id = p_company and active
                          and min_stock > 0 and stock_qty <= min_stock and stock_qty > 0),
    'out_of_stock_count', (select count(*) from public.products where company_id = p_company and active and stock_qty = 0
                          and (min_stock > 0 or exists (select 1 from public.stock_movements m where m.product_id = products.id))),
    'expiring_count', (select count(*) from public.product_batches where company_id = p_company and quantity_current > 0
                          and expires_at between v_today and v_today + v_warn),
    'expired_count', (select count(*) from public.product_batches where company_id = p_company and quantity_current > 0
                          and expires_at < v_today),
    'at_risk_value', (select coalesce(round(sum(quantity_current * unit_cost), 2), 0) from public.product_batches
                       where company_id = p_company and quantity_current > 0 and expires_at <= v_today + v_warn),
    'stock_value', (select coalesce(round(sum(quantity_current * unit_cost), 2), 0) from public.product_batches
                       where company_id = p_company and quantity_current > 0),
    'alerts_unread', (select count(*) from public.alerts where company_id = p_company and resolved_at is null and read_at is null),
    'top_products', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select si.product_id, si.product_name as name, sum(si.quantity) as quantity, sum(si.total) as revenue
          from public.sale_items si join public.sales s on s.id = si.sale_id
         where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - interval '30 days'
         group by 1, 2 order by revenue desc limit 8) t),
    'slow_products', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select p.id as product_id, p.name, p.stock_qty, p.unit,
               coalesce((select sum(si.quantity) from public.sale_items si join public.sales s on s.id = si.sale_id
                          where si.product_id = p.id and s.status = 'completed' and s.created_at >= now() - interval '30 days'), 0) as quantity
          from public.products p
         where p.company_id = p_company and p.active and p.stock_qty > 0
         order by quantity asc, p.stock_qty * p.cost_price desc limit 8) t),
    'daily', (select coalesce(jsonb_agg(d order by d.date), '[]'::jsonb) from (
        select g::date as date,
               coalesce(sum(s.total), 0) as revenue,
               coalesce(round(sum(s.total - s.cost_total), 2), 0) as profit,
               count(s.id) as count
          from generate_series(v_today - 29, v_today, interval '1 day') g
          left join public.sales s on s.company_id = p_company and s.status = 'completed'
               and (s.created_at at time zone v_tz)::date = g::date
         group by g) d),
    'payments_month', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        -- dinheiro é líquido de troco
        select method, sum(amount) as amount from (
          select p.method, p.amount
            from public.sale_payments p join public.sales s on s.id = p.sale_id
           where s.company_id = p_company and s.status = 'completed'
             and s.created_at >= (v_month::timestamp at time zone v_tz)
          union all
          select 'cash'::public.payment_method, -s.change_amount
            from public.sales s
           where s.company_id = p_company and s.status = 'completed' and s.change_amount > 0
             and s.created_at >= (v_month::timestamp at time zone v_tz)
        ) u group by method order by 2 desc) x)
  ) into v_res;
  return v_res;
end $$;

-- ---------------------------------------------------------------------------
-- Relatório financeiro
-- ---------------------------------------------------------------------------
create or replace function public.report_financial(p_company uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text;
  v_start timestamptz; v_end timestamptz;
  v_sales jsonb;
  v_expenses numeric; v_losses numeric; v_discounts numeric;
begin
  perform public.assert_permission(p_company, 'reports.view');
  perform public.assert_feature(p_company, 'reports');
  if p_to < p_from or p_to - p_from > 731 then raise exception 'Período inválido (máximo 2 anos).'; end if;
  v_tz := public._tz(p_company);
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;
  v_sales := public._sales_window(p_company, p_from, p_to);

  select coalesce(sum(amount), 0) into v_expenses from public.expenses
   where company_id = p_company and due_date between p_from and p_to;
  select coalesce(round(sum(-quantity * unit_cost), 2), 0) into v_losses from public.stock_movements
   where company_id = p_company and type in ('loss_expiry','loss_damage') and created_at >= v_start and created_at < v_end;
  select coalesce(sum(discount), 0) into v_discounts from public.sales
   where company_id = p_company and status = 'completed' and created_at >= v_start and created_at < v_end;

  return jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'revenue', v_sales->'revenue',
    'cogs', v_sales->'cost',
    'gross_profit', v_sales->'profit',
    'gross_margin_pct', case when (v_sales->>'revenue')::numeric > 0
        then round((v_sales->>'profit')::numeric / (v_sales->>'revenue')::numeric * 100, 2) else 0 end,
    'discounts', v_discounts,
    'expenses', v_expenses,
    'losses', v_losses,
    'net_profit', (v_sales->>'profit')::numeric - v_expenses - v_losses,
    'sales_count', v_sales->'count',
    'avg_ticket', v_sales->'avg_ticket',
    'cancelled', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0)) from public.sales
                   where company_id = p_company and status = 'cancelled' and created_at >= v_start and created_at < v_end),
    'by_payment', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select p.method, sum(p.amount) as gross_amount
          from public.sale_payments p join public.sales s on s.id = p.sale_id
         where s.company_id = p_company and s.status = 'completed' and s.created_at >= v_start and s.created_at < v_end
         group by p.method order by 2 desc) x),
    'change_given', (select coalesce(sum(change_amount), 0) from public.sales
         where company_id = p_company and status = 'completed' and created_at >= v_start and created_at < v_end),
    'expenses_by_category', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select category, sum(amount) as amount from public.expenses
         where company_id = p_company and due_date between p_from and p_to group by 1 order by 2 desc) x),
    'daily', (select coalesce(jsonb_agg(d order by d.date), '[]'::jsonb) from (
        select g::date as date, coalesce(sum(s.total), 0) as revenue,
               coalesce(round(sum(s.total - s.cost_total), 2), 0) as profit, count(s.id) as count
          from generate_series(p_from, p_to, interval '1 day') g
          left join public.sales s on s.company_id = p_company and s.status = 'completed'
               and (s.created_at at time zone v_tz)::date = g::date
         group by g) d)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Desempenho por produto (margem, lucro, giro)
-- ---------------------------------------------------------------------------
create or replace function public.report_products(p_company uuid, p_from date, p_to date)
returns table (product_id uuid, name text, category text, unit text, quantity numeric, revenue numeric,
               cost numeric, profit numeric, margin_pct numeric, stock_qty numeric, sale_price numeric, cost_price numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_tz text;
begin
  perform public.assert_permission(p_company, 'reports.view');
  perform public.assert_feature(p_company, 'reports');
  v_tz := public._tz(p_company);
  return query
  select p.id, p.name, c.name, p.unit,
         coalesce(sum(si.quantity), 0),
         coalesce(sum(si.total), 0),
         coalesce(round(sum(si.quantity * si.unit_cost), 2), 0),
         coalesce(round(sum(si.total - si.quantity * si.unit_cost), 2), 0),
         case when coalesce(sum(si.total), 0) > 0
              then round(sum(si.total - si.quantity * si.unit_cost) / sum(si.total) * 100, 2) end,
         p.stock_qty, p.sale_price, p.cost_price
    from public.products p
    left join public.categories c on c.id = p.category_id
    left join (public.sale_items si join public.sales s on s.id = si.sale_id and s.status = 'completed'
               and s.created_at >= (p_from::timestamp at time zone v_tz)
               and s.created_at < ((p_to + 1)::timestamp at time zone v_tz))
           on si.product_id = p.id
   where p.company_id = p_company
   group by p.id, c.name
   order by 6 desc, p.name;
end $$;

-- ---------------------------------------------------------------------------
-- Perdas (vencimento, avaria, devolução)
-- ---------------------------------------------------------------------------
create or replace function public.report_losses(p_company uuid, p_from date, p_to date)
returns table (created_at timestamptz, product_id uuid, product_name text, lot_code text, expires_at date,
               type public.movement_type, quantity numeric, value numeric, reason text, user_name text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_tz text;
begin
  perform public.assert_permission(p_company, 'reports.view');
  v_tz := public._tz(p_company);
  return query
  select m.created_at, p.id, p.name, b.lot_code, b.expires_at, m.type, -m.quantity, round(-m.quantity * m.unit_cost, 2),
         m.reason, pr.full_name
    from public.stock_movements m
    join public.products p on p.id = m.product_id
    left join public.product_batches b on b.id = m.batch_id
    left join public.profiles pr on pr.user_id = m.user_id
   where m.company_id = p_company and m.type in ('loss_expiry','loss_damage','return_supplier')
     and m.created_at >= (p_from::timestamp at time zone v_tz) and m.created_at < ((p_to + 1)::timestamp at time zone v_tz)
   order by m.created_at desc;
end $$;

-- ---------------------------------------------------------------------------
-- Previsão de reposição (média móvel ponderada + cobertura configurável)
-- ---------------------------------------------------------------------------
create or replace function public.replenishment_suggestions(p_company uuid, p_cover_days integer default null)
returns table (product_id uuid, name text, unit text, supplier_id uuid, supplier_name text,
               stock_sellable numeric, min_stock numeric, sold_7d numeric, sold_30d numeric, avg_daily numeric,
               days_of_cover numeric, on_order numeric, suggested_qty numeric, est_cost numeric, priority text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_cover int;
  v_today date;
begin
  perform public.assert_permission(p_company, 'products.view');
  v_today := public.company_today(p_company);
  select coalesce(p_cover_days, replenishment_cover_days) into v_cover from public.company_settings where company_id = p_company;
  v_cover := least(greatest(v_cover, 1), 180);

  return query
  with sold as (
    select si.product_id,
           sum(si.quantity) filter (where s.created_at >= now() - interval '7 days') as q7,
           sum(si.quantity) as q30
      from public.sale_items si join public.sales s on s.id = si.sale_id
     where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - interval '30 days'
     group by si.product_id
  ), sellable as (
    select b.product_id, sum(b.quantity_current) as q from public.product_batches b
     where b.company_id = p_company and b.quantity_current > 0 and (b.expires_at is null or b.expires_at >= v_today)
     group by b.product_id
  ), ordered as (
    select i.product_id, sum(i.quantity - i.quantity_received) as q
      from public.purchase_order_items i join public.purchase_orders po on po.id = i.purchase_order_id
     where po.company_id = p_company and po.status in ('draft','sent','partial')
     group by i.product_id
  ), calc as (
    select p.id, p.name, p.unit, p.supplier_id, sp.name as sname, coalesce(sl.q, 0) as stock, p.min_stock,
           coalesce(so.q7, 0) as q7, coalesce(so.q30, 0) as q30,
           -- 60% peso na última semana, 40% no mês: reage a tendência sem ignorar histórico
           round(0.6 * coalesce(so.q7, 0) / 7.0 + 0.4 * coalesce(so.q30, 0) / 30.0, 3) as avg_daily,
           coalesce(o.q, 0) as on_order, p.cost_price
      from public.products p
      left join public.suppliers sp on sp.id = p.supplier_id
      left join sold so on so.product_id = p.id
      left join sellable sl on sl.product_id = p.id
      left join ordered o on o.product_id = p.id
     where p.company_id = p_company and p.active
  )
  select c.id, c.name, c.unit, c.supplier_id, c.sname, c.stock, c.min_stock, c.q7, c.q30, c.avg_daily,
         case when c.avg_daily > 0 then round(c.stock / c.avg_daily, 1) end,
         c.on_order,
         greatest(0, case when c.unit = 'un' then ceil(c.avg_daily * v_cover + c.min_stock - c.stock - c.on_order)
                          else round(c.avg_daily * v_cover + c.min_stock - c.stock - c.on_order, 3) end),
         round(greatest(0, c.avg_daily * v_cover + c.min_stock - c.stock - c.on_order) * c.cost_price, 2),
         case when c.stock = 0 and (c.avg_daily > 0 or c.min_stock > 0) then 'urgente'
              when c.stock <= c.min_stock or (c.avg_daily > 0 and c.stock / c.avg_daily < 3) then 'alta'
              when c.avg_daily > 0 and c.stock / c.avg_daily < v_cover then 'média'
              else 'baixa' end
    from calc c
   where c.avg_daily * v_cover + c.min_stock - c.stock - c.on_order > 0
   order by case when c.stock = 0 then 0 when c.stock <= c.min_stock then 1 else 2 end,
            (case when c.avg_daily > 0 then c.stock / c.avg_daily else 9999 end);
end $$;

-- ---------------------------------------------------------------------------
-- Produtos parados (capital imobilizado)
-- ---------------------------------------------------------------------------
create or replace function public.stagnant_products(p_company uuid, p_days integer default 30)
returns table (product_id uuid, name text, stock_qty numeric, unit text, value_at_cost numeric,
               last_sale_at timestamptz, days_without_sale integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.assert_permission(p_company, 'products.view');
  return query
  select p.id, p.name, p.stock_qty, p.unit, round(p.stock_qty * p.cost_price, 2), ls.at,
         case when ls.at is null then null else (now()::date - ls.at::date) end
    from public.products p
    left join lateral (select max(s.created_at) as at from public.sale_items si join public.sales s on s.id = si.sale_id
                        where si.product_id = p.id and s.status = 'completed') ls on true
   where p.company_id = p_company and p.active and p.stock_qty > 0
     and (ls.at is null or ls.at < now() - make_interval(days => greatest(p_days, 1)))
     and p.created_at < now() - make_interval(days => greatest(p_days, 1))
   order by p.stock_qty * p.cost_price desc
   limit 100;
end $$;

-- ---------------------------------------------------------------------------
-- Produtos com prejuízo (preço abaixo do custo ou vendidos abaixo do custo)
-- ---------------------------------------------------------------------------
create or replace function public.loss_making_products(p_company uuid, p_days integer default 30)
returns table (product_id uuid, name text, sale_price numeric, cost_price numeric, margin_pct numeric,
               sold_qty numeric, revenue numeric, cost numeric, profit numeric, reason text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.assert_permission(p_company, 'products.view');
  return query
  with s as (
    select si.product_id, sum(si.quantity) as q, sum(si.total) as rev, round(sum(si.quantity * si.unit_cost), 2) as cost
      from public.sale_items si join public.sales v on v.id = si.sale_id
     where v.company_id = p_company and v.status = 'completed'
       and v.created_at >= now() - make_interval(days => greatest(p_days, 1))
     group by si.product_id
  )
  select p.id, p.name, p.sale_price, p.cost_price, p.margin_pct, coalesce(s.q, 0), coalesce(s.rev, 0), coalesce(s.cost, 0),
         coalesce(s.rev - s.cost, 0),
         case when p.sale_price < p.cost_price then 'Preço de venda abaixo do custo médio atual'
              else 'Vendido abaixo do custo no período (descontos/promoções)' end
    from public.products p left join s on s.product_id = p.id
   where p.company_id = p_company and p.active
     and (p.sale_price < p.cost_price or (s.q is not null and s.rev < s.cost))
   order by coalesce(s.rev - s.cost, 0) asc;
end $$;

-- ---------------------------------------------------------------------------
-- Padrões de venda (dia da semana / hora / categoria)
-- ---------------------------------------------------------------------------
create or replace function public.sales_patterns(p_company uuid, p_days integer default 60)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text;
begin
  perform public.assert_permission(p_company, 'reports.view');
  v_tz := public._tz(p_company);
  return jsonb_build_object(
    'days', p_days,
    'by_weekday', (select coalesce(jsonb_agg(x order by x.dow), '[]'::jsonb) from (
        select extract(isodow from s.created_at at time zone v_tz)::int as dow,
               count(*) as sales, sum(s.total) as revenue
          from public.sales s
         where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - make_interval(days => p_days)
         group by 1) x),
    'by_hour', (select coalesce(jsonb_agg(x order by x.hour), '[]'::jsonb) from (
        select extract(hour from s.created_at at time zone v_tz)::int as hour,
               count(*) as sales, sum(s.total) as revenue
          from public.sales s
         where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - make_interval(days => p_days)
         group by 1) x),
    'by_category', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select coalesce(c.name, 'Sem categoria') as category, sum(si.total) as revenue,
               round(sum(si.total - si.quantity * si.unit_cost), 2) as profit
          from public.sale_items si join public.sales s on s.id = si.sale_id
          join public.products p on p.id = si.product_id left join public.categories c on c.id = p.category_id
         where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - make_interval(days => p_days)
         group by 1 order by 2 desc) x)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Movimentações incomuns (auditoria inteligente)
-- ---------------------------------------------------------------------------
create or replace function public.unusual_activity(p_company uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text;
begin
  perform public.assert_permission(p_company, 'reports.view');
  v_tz := public._tz(p_company);
  return jsonb_build_object(
    'large_negative_adjustments', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select m.created_at, p.name as product, m.type, m.quantity, round(-m.quantity * m.unit_cost, 2) as value,
               m.reason, pr.full_name as user_name
          from public.stock_movements m join public.products p on p.id = m.product_id
          left join public.profiles pr on pr.user_id = m.user_id
         where m.company_id = p_company and m.type in ('adjustment_out','loss_damage')
           and m.created_at >= now() - make_interval(days => p_days)
         order by -m.quantity * m.unit_cost desc limit 10) x),
    'cancellations_by_user', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select pr.full_name as user_name, count(*) filter (where s.status = 'cancelled') as cancelled,
               count(*) as total,
               round(100.0 * count(*) filter (where s.status = 'cancelled') / count(*), 1) as cancel_rate_pct
          from public.sales s left join public.profiles pr on pr.user_id = s.user_id
         where s.company_id = p_company and s.created_at >= now() - make_interval(days => p_days)
         group by pr.full_name having count(*) filter (where s.status = 'cancelled') > 0
         order by 4 desc) x),
    'cash_differences', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select cs.closed_at, pr.full_name as user_name, cs.expected_amount, cs.counted_amount, cs.difference
          from public.cash_sessions cs left join public.profiles pr on pr.user_id = cs.opened_by
         where cs.company_id = p_company and cs.status = 'closed' and abs(cs.difference) >= 0.01
           and cs.closed_at >= now() - make_interval(days => p_days)
         order by abs(cs.difference) desc limit 10) x),
    'revenue_outlier_days', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        with d as (
          select (s.created_at at time zone v_tz)::date as day, sum(s.total) as revenue
            from public.sales s
           where s.company_id = p_company and s.status = 'completed' and s.created_at >= now() - make_interval(days => p_days)
           group by 1
        ), st as (select avg(revenue) as mu, stddev_samp(revenue) as sd from d)
        select d.day, d.revenue, round(st.mu, 2) as average, round((d.revenue - st.mu) / nullif(st.sd, 0), 2) as z_score
          from d, st where st.sd > 0 and abs(d.revenue - st.mu) > 2 * st.sd order by d.day) x),
    'high_discount_sales', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select s.number, s.created_at, s.subtotal, s.discount, round(s.discount / nullif(s.subtotal, 0) * 100, 1) as discount_pct,
               pr.full_name as user_name
          from public.sales s left join public.profiles pr on pr.user_id = s.user_id
         where s.company_id = p_company and s.status = 'completed' and s.subtotal > 0
           and s.discount / s.subtotal > 0.15 and s.created_at >= now() - make_interval(days => p_days)
         order by s.discount desc limit 10) x)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Busca de produto para PDV (código de barras exato ou nome)
-- ---------------------------------------------------------------------------
create or replace function public.pos_lookup(p_company uuid, p_query text)
returns table (id uuid, name text, barcode text, sku text, unit text, sale_price numeric,
               sellable_qty numeric, expired_qty numeric, image_url text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_today date; v_q text := trim(p_query);
begin
  perform public.assert_permission(p_company, 'pos.sell');
  v_today := public.company_today(p_company);
  if length(v_q) < 1 then return; end if;
  return query
  select p.id, p.name, p.barcode, p.sku, p.unit, p.sale_price,
         coalesce((select sum(b.quantity_current) from public.product_batches b where b.product_id = p.id
                    and b.quantity_current > 0 and (b.expires_at is null or b.expires_at >= v_today)), 0),
         coalesce((select sum(b.quantity_current) from public.product_batches b where b.product_id = p.id
                    and b.quantity_current > 0 and b.expires_at < v_today), 0),
         p.image_url
    from public.products p
   where p.company_id = p_company and p.active
     and (p.barcode = v_q or p.sku = v_q or p.name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
   order by (p.barcode = v_q or p.sku = v_q) desc, p.name
   limit 20;
end $$;

