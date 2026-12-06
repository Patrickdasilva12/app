import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CalendarX2, DollarSign, Package, PackageX, ShoppingCart, TrendingUp, Wallet } from "lucide-react";
import { getContext } from "@/lib/auth";
import { money, qty, PAYMENT_LABEL, dateTime } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { BarList } from "@/components/charts/bar-list";

export const metadata = { title: "Painel" };

type Win = { revenue: number; profit: number; count: number; avg_ticket: number };
type Summary = {
  today: Win; yesterday: Win; week: Win; prev_week: Win; month: Win; prev_month: Win;
  products_count: number; low_stock_count: number; out_of_stock_count: number; expiring_count: number;
  expired_count: number; at_risk_value: number; stock_value: number; alerts_unread: number;
  top_products: { product_id: string; name: string; quantity: number; revenue: number }[];
  slow_products: { product_id: string; name: string; stock_qty: number; unit: string; quantity: number }[];
  daily: { date: string; revenue: number; profit: number; count: number }[];
  payments_month: { method: string; amount: number }[];
};

export default async function DashboardPage() {
  const ctx = await getContext();
  if (!ctx.can("dashboard.view")) redirect(ctx.can("pos.sell") ? "/pdv" : "/produtos");

  const [{ data, error }, { data: alerts }] = await Promise.all([
    ctx.supabase.rpc("dashboard_summary", { p_company: ctx.company.id }),
    ctx.supabase.from("alerts").select("id, type, severity, title, message, created_at")
      .eq("company_id", ctx.company.id).is("resolved_at", null)
      .order("severity", { ascending: false }).order("created_at", { ascending: false }).limit(6),
  ]);
  if (error || !data) return <p className="text-sm text-red-600">Não foi possível carregar o painel: {error?.message}</p>;
  const s = data as Summary;
  const n = (v: unknown) => Number(v ?? 0);
  const hasSales = s.daily.some((d) => n(d.count) > 0);

  return (
    <>
      <PageHeader
        title={`Olá, ${ctx.user.name.split(" ")[0]}`}
        description="Visão geral do seu mercado, atualizada em tempo real."
        actions={ctx.can("pos.sell") && ctx.hasFeature("pos") ? (
          <Link href="/pdv" className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <ShoppingCart className="size-4" /> Abrir PDV
          </Link>
        ) : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Faturamento hoje" value={money(s.today.revenue)} icon={<DollarSign className="size-4" />}
          current={n(s.today.revenue)} previous={n(s.yesterday.revenue)} previousLabel="ontem" />
        <StatCard label="Faturamento na semana" value={money(s.week.revenue)} icon={<TrendingUp className="size-4" />}
          current={n(s.week.revenue)} previous={n(s.prev_week.revenue)} previousLabel="mesmo período da semana passada" />
        <StatCard label="Faturamento no mês" value={money(s.month.revenue)} icon={<Wallet className="size-4" />}
          current={n(s.month.revenue)} previous={n(s.prev_month.revenue)} previousLabel="mesmo período do mês passado" />
        <StatCard label="Lucro estimado no mês" value={money(s.month.profit)} icon={<TrendingUp className="size-4" />}
          current={n(s.month.profit)} previous={n(s.prev_month.profit)} previousLabel="mês passado"
          hint={n(s.month.revenue) > 0 ? `Margem bruta ${((n(s.month.profit) / n(s.month.revenue)) * 100).toFixed(1)}%` : undefined} />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Vendas hoje" value={qty(s.today.count)} icon={<ShoppingCart className="size-4" />}
          current={n(s.today.count)} previous={n(s.yesterday.count)} previousLabel="ontem"
          hint={`Ticket médio ${money(s.today.avg_ticket)}`} />
        <StatCard label="Produtos ativos" value={qty(s.products_count)} icon={<Package className="size-4" />}
          hint={`Estoque a custo: ${money(s.stock_value)}`} />
        <StatCard label="Estoque baixo / zerado" value={`${s.low_stock_count} / ${s.out_of_stock_count}`}
          icon={<PackageX className="size-4" />} tone={s.out_of_stock_count > 0 ? "danger" : s.low_stock_count > 0 ? "warning" : "default"}
          hint={<Link href="/produtos?filtro=baixo" className="text-brand-600 hover:underline">Ver produtos</Link>} />
        <StatCard label="Lotes a vencer / vencidos" value={`${s.expiring_count} / ${s.expired_count}`}
          icon={<CalendarX2 className="size-4" />} tone={s.expired_count > 0 ? "danger" : s.expiring_count > 0 ? "warning" : "default"}
          hint={<>Em risco: <b className="tabular">{money(s.at_risk_value)}</b> · <Link href="/validade" className="text-brand-600 hover:underline">Validade</Link></>} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Desempenho dos últimos 30 dias" description="Faturamento e lucro estimado (receita − custo dos lotes vendidos)." />
          <div className="p-5">
            {hasSales ? <RevenueChart data={s.daily} /> : (
              <EmptyState icon={<TrendingUp className="size-5" />} title="Sem vendas no período" description="Os gráficos aparecem assim que as primeiras vendas forem registradas no PDV." />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Alertas" description={`${s.alerts_unread} não lidos`} action={<Link href="/alertas" className="text-xs font-medium text-brand-600 hover:underline">Ver todos</Link>} />
          <ul className="divide-y divide-gray-100">
            {(alerts ?? []).length === 0 && <li className="px-5 py-10 text-center text-sm text-gray-500">Nenhum alerta aberto. Tudo em ordem.</li>}
            {(alerts ?? []).map((a) => (
              <li key={a.id} className="flex gap-3 px-5 py-3">
                <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${a.severity === "critical" ? "text-red-500" : a.severity === "warning" ? "text-amber-500" : "text-sky-500"}`} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{a.title}</p>
                  <p className="line-clamp-2 text-xs text-gray-500">{a.message}</p>
                  <p className="mt-0.5 text-[11px] text-gray-400">{dateTime(a.created_at)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Mais vendidos" description="Por faturamento, últimos 30 dias" />
          <div className="p-5">
            {s.top_products.length ? (
              <BarList format={money} items={s.top_products.map((p) => ({ label: p.name, value: n(p.revenue), sub: `· ${qty(p.quantity)}` }))} />
            ) : <p className="text-sm text-gray-500">Sem vendas ainda.</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Menor saída" description="Produtos com estoque e menos vendas em 30 dias" />
          <ul className="divide-y divide-gray-100">
            {s.slow_products.length === 0 && <li className="px-5 py-6 text-sm text-gray-500">Nenhum produto com estoque.</li>}
            {s.slow_products.map((p) => (
              <li key={p.product_id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <Link href={`/produtos/${p.product_id}`} className="truncate text-gray-700 hover:text-brand-700">{p.name}</Link>
                <span className="shrink-0 text-xs text-gray-500 tabular">{qty(p.quantity)} vendidos · {qty(p.stock_qty)} {p.unit} em estoque</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Formas de pagamento" description="Mês atual (dinheiro líquido de troco)" />
          <div className="p-5">
            {s.payments_month.length ? (
              <BarList format={money} items={s.payments_month.map((p) => ({ label: PAYMENT_LABEL[p.method] ?? p.method, value: n(p.amount) }))} />
            ) : <p className="text-sm text-gray-500">Sem pagamentos no mês.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone="gray">Ticket médio do mês: {money(s.month.avg_ticket)}</Badge>
              <Badge tone="gray">{qty(s.month.count)} vendas no mês</Badge>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
