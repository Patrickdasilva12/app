-- =============================================================================
-- Mercado Inteligente — 0006: views de leitura (security_invoker => RLS aplicado)
-- =============================================================================

create or replace view public.products_overview with (security_invoker = true) as
select p.id, p.company_id, p.name, p.barcode, p.sku, p.unit, p.cost_price, p.sale_price, p.margin_pct,
       p.stock_qty, p.min_stock, p.location, p.image_url, p.track_expiry, p.active, p.created_at,
       p.category_id, c.name as category_name, p.brand_id, br.name as brand_name, p.supplier_id, s.name as supplier_name,
       case when p.stock_qty = 0 then 'out'
            when p.min_stock > 0 and p.stock_qty <= p.min_stock then 'low'
            else 'ok' end as stock_status,
       (select min(b.expires_at) from public.product_batches b
         where b.product_id = p.id and b.quantity_current > 0) as next_expiry,
       (select coalesce(sum(b.quantity_current), 0) from public.product_batches b
         where b.product_id = p.id and b.quantity_current > 0
           and b.expires_at < public.company_today(p.company_id)) as expired_qty
  from public.products p
  left join public.categories c on c.id = p.category_id
  left join public.brands br on br.id = p.brand_id
  left join public.suppliers s on s.id = p.supplier_id;

create or replace view public.movements_overview with (security_invoker = true) as
select m.id, m.company_id, m.created_at, m.type, m.quantity, m.unit_cost, m.balance_after, m.reason,
       m.reference_type, m.reference_id, m.product_id, p.name as product_name, p.unit,
       m.batch_id, b.lot_code, b.expires_at, m.user_id, pr.full_name as user_name
  from public.stock_movements m
  join public.products p on p.id = m.product_id
  left join public.product_batches b on b.id = m.batch_id
  left join public.profiles pr on pr.user_id = m.user_id;

create or replace view public.sales_overview with (security_invoker = true) as
select s.id, s.company_id, s.number, s.created_at, s.status, s.subtotal, s.discount, s.total, s.cost_total,
       s.paid_amount, s.change_amount, s.customer_document, s.cancel_reason, s.cancelled_at, s.session_id,
       s.user_id, pr.full_name as user_name,
       (select string_agg(distinct sp.method::text, ',') from public.sale_payments sp where sp.sale_id = s.id) as methods,
       (select count(*) from public.sale_items si where si.sale_id = s.id) as items_count
  from public.sales s
  left join public.profiles pr on pr.user_id = s.user_id;

revoke all on public.products_overview, public.movements_overview, public.sales_overview from authenticated;
grant select on public.products_overview, public.movements_overview, public.sales_overview to authenticated;
revoke all on public.products_overview, public.movements_overview, public.sales_overview from anon;
