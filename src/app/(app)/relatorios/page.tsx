import Link from "next/link";
import { Suspense } from "react";
import { getContext } from "@/lib/auth";
import { addDaysISO, date, dateTime, money, percent, qty, todayISO, MOVEMENT_LABEL, PAYMENT_LABEL } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { DateRange } from "@/components/ui/filters";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { BarList } from "@/components/charts/bar-list";
import { ExportButtons } from "@/components/export-buttons";

export const metadata = { title: "Relatórios" };

type Fin = {
  revenue: number; cogs: number; gross_profit: number; gross_margin_pct: number; discounts: number; expenses: number;
  losses: number; net_profit: number; sales_count: number; avg_ticket: number; cancelled: { count: number; total: number };
  by_payment: { method: string; gross_amount: number }[]; change_given: number;
  expenses_by_category: { category: string; amount: number }[];
  daily: { date: string; revenue: number; profit: number; count: number }[];
};
type ProdRow = { product_id: string; name: string; category: string | null; unit: string; quantity: number; revenue: number; cost: number; profit: number; margin_pct: number | null; stock_qty: number };
type LossRow = { created_at: string; product_id: string; product_name: string; lot_code: string | null; expires_at: string | null; type: string; quantity: number; value: number; reason: string | null; user_name: string | null };

const TABS = [["financeiro", "Financeiro"], ["produtos", "Produtos e margens"], ["perdas", "Perdas"]] as const;

export default async function ReportsPage(props: PageProps<"/relatorios">) {
  const ctx = await getContext();
  if (!ctx.can("reports.view")) return <Forbidden />;
  if (!ctx.hasFeature("reports")) return <UpgradeRequired feature="Relatórios" />;
  const sp = await props.searchParams;
  const tab = typeof sp.aba === "string" ? sp.aba : "financeiro";
  const to = typeof sp.ate === "string" ? sp.ate : todayISO(ctx.timezone);
  const from = typeof sp.de === "string" ? sp.de : addDaysISO(to, -29);
  const args = { p_company: ctx.company.id, p_from: from, p_to: to };

  const [fin, prods, losses] = await Promise.all([
    ctx.supabase.rpc("report_financial", args),
    tab === "produtos" ? ctx.supabase.rpc("report_products", args) : Promise.resolve({ data: null, error: null }),
    tab === "perdas" ? ctx.supabase.rpc("report_losses", args) : Promise.resolve({ data: null, error: null }),
  ]);
  if (fin.error) return <p className="text-sm text-red-600">{fin.error.message}</p>;
  const f = fin.data as Fin;
  const n = Number;
  const period = `${date(from)} a ${date(to)}`;
  const summary: [string, string][] = [
    ["Faturamento", money(f.revenue)], ["Custo das mercadorias vendidas", money(f.cogs)], ["Lucro bruto", money(f.gross_profit)],
    ["Margem bruta", percent(f.gross_margin_pct)], ["Despesas", money(f.expenses)], ["Perdas (vencimento/avaria)", money(f.losses)],
    ["Lucro líquido estimado", money(f.net_profit)], ["Vendas", String(f.sales_count)], ["Ticket médio", money(f.avg_ticket)],
    ["Descontos concedidos", money(f.discounts)], ["Cancelamentos", `${f.cancelled.count} (${money(f.cancelled.total)})`],
  ];
  const prodRows = (prods.data ?? []) as ProdRow[];
  const lossRows = (losses.data ?? []) as LossRow[];

  const sheets = tab === "produtos"
    ? [{ name: "Produtos", columns: [
        { key: "name", label: "Produto" }, { key: "category", label: "Categoria" }, { key: "quantity", label: "Qtd. vendida", type: "number" as const },
        { key: "revenue", label: "Receita", type: "money" as const }, { key: "cost", label: "Custo", type: "money" as const },
        { key: "profit", label: "Lucro", type: "money" as const }, { key: "margin_pct", label: "Margem", type: "percent" as const }], rows: prodRows }]
    : tab === "perdas"
    ? [{ name: "Perdas", columns: [
        { key: "created_at", label: "Data", type: "date" as const }, { key: "product_name", label: "Produto" }, { key: "lot_code", label: "Lote" },
        { key: "type_label", label: "Tipo" }, { key: "quantity", label: "Qtd.", type: "number" as const }, { key: "value", label: "Valor (custo)", type: "money" as const },
        { key: "reason", label: "Motivo" }], rows: lossRows.map((l) => ({ ...l, type_label: MOVEMENT_LABEL[l.type] })) }]
    : [
        { name: "Vendas por dia", columns: [{ key: "date", label: "Data", type: "date" as const }, { key: "count", label: "Vendas", type: "number" as const }, { key: "revenue", label: "Faturamento", type: "money" as const }, { key: "profit", label: "Lucro bruto", type: "money" as const }], rows: f.daily },
        { name: "Formas de pagamento", columns: [{ key: "label", label: "Forma" }, { key: "gross_amount", label: "Valor recebido", type: "money" as const }], rows: f.by_payment.map((p) => ({ ...p, label: PAYMENT_LABEL[p.method] })) },
      ];

  return (
    <>
      <PageHeader title="Relatórios" description={`Período: ${period}. Calculados no banco a partir das vendas, lotes e despesas reais.`}
        actions={<ExportButtons filename={`relatorio-${tab}-${from}-a-${to}`} title={`Relatório ${TABS.find((t) => t[0] === tab)?.[1]} — ${ctx.company.name}`} subtitle={`Período: ${period}`} summary={summary} sheets={sheets} />} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
          {TABS.map(([k, label]) => (
            <Link key={k} href={`/relatorios?aba=${k}&de=${from}&ate=${to}`} className={cn("rounded-md px-3 py-1.5 text-sm", tab === k ? "bg-brand-50 font-medium text-brand-700" : "text-gray-600 hover:text-gray-900")}>{label}</Link>
          ))}
        </div>
        <Suspense><DateRange from={from} to={to} /></Suspense>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Faturamento" value={money(f.revenue)} hint={`${f.sales_count} vendas · ticket ${money(f.avg_ticket)}`} />
        <StatCard label="Lucro bruto" value={money(f.gross_profit)} hint={`Margem ${percent(f.gross_margin_pct)} · CMV ${money(f.cogs)}`} />
        <StatCard label="Despesas + perdas" value={money(n(f.expenses) + n(f.losses))} hint={`Despesas ${money(f.expenses)} · perdas ${money(f.losses)}`} tone={n(f.losses) > 0 ? "warning" : "default"} />
        <StatCard label="Lucro líquido estimado" value={<span className={n(f.net_profit) < 0 ? "text-red-600" : ""}>{money(f.net_profit)}</span>} hint="Lucro bruto − despesas − perdas" />
      </div>

      {tab === "financeiro" && (
        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2"><CardHeader title="Faturamento e lucro por dia" /><div className="p-5"><RevenueChart data={f.daily} /></div></Card>
          <div className="space-y-4">
            <Card><CardHeader title="Formas de pagamento" description={`Troco devolvido: ${money(f.change_given)}`} /><div className="p-5">
              {f.by_payment.length ? <BarList format={money} items={f.by_payment.map((p) => ({ label: PAYMENT_LABEL[p.method], value: n(p.gross_amount) }))} /> : <p className="text-sm text-gray-500">Sem dados.</p>}
            </div></Card>
            <Card><CardHeader title="Despesas por categoria" description={<Link href="/despesas" className="text-brand-600">Gerenciar despesas</Link>} /><div className="p-5">
              {f.expenses_by_category.length ? <BarList format={money} items={f.expenses_by_category.map((e) => ({ label: e.category, value: n(e.amount) }))} /> : <p className="text-sm text-gray-500">Nenhuma despesa no período.</p>}
            </div></Card>
          </div>
          <Card className="xl:col-span-3">
            <CardHeader title="Tabela diária" />
            <Table>
              <THead><tr><TH>Data</TH><TH className="text-right">Vendas</TH><TH className="text-right">Faturamento</TH><TH className="text-right">Lucro bruto</TH></tr></THead>
              <TBody>{[...f.daily].reverse().map((d) => <TR key={d.date}><TD>{date(d.date)}</TD><TD className="text-right tabular">{d.count}</TD><TD className="text-right tabular">{money(d.revenue)}</TD><TD className="text-right tabular">{money(d.profit)}</TD></TR>)}</TBody>
            </Table>
          </Card>
        </div>
      )}

      {tab === "produtos" && (
        <Card className="mt-4">
          <CardHeader title="Desempenho por produto" description="Receita líquida de descontos; custo pelos lotes efetivamente vendidos (FEFO)." />
          <Table>
            <THead><tr><TH>Produto</TH><TH>Categoria</TH><TH className="text-right">Qtd.</TH><TH className="text-right">Receita</TH><TH className="text-right">Custo</TH><TH className="text-right">Lucro</TH><TH className="text-right">Margem</TH><TH className="text-right">Estoque</TH></tr></THead>
            <TBody>
              {prodRows.map((p) => (
                <TR key={p.product_id}>
                  <TD><Link href={`/produtos/${p.product_id}`} className="font-medium hover:text-brand-700">{p.name}</Link></TD>
                  <TD className="text-gray-600">{p.category ?? "—"}</TD>
                  <TD className="text-right tabular">{qty(p.quantity)} {p.unit}</TD>
                  <TD className="text-right tabular">{money(p.revenue)}</TD>
                  <TD className="text-right tabular text-gray-600">{money(p.cost)}</TD>
                  <TD className={cn("text-right tabular font-medium", n(p.profit) < 0 && "text-red-600")}>{money(p.profit)}</TD>
                  <TD className={cn("text-right tabular", n(p.margin_pct) < 0 && "text-red-600")}>{percent(p.margin_pct)}</TD>
                  <TD className="text-right tabular text-gray-600">{qty(p.stock_qty)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      {tab === "perdas" && (
        <Card className="mt-4">
          <CardHeader title="Perdas e devoluções" description={`Total a custo: ${money(lossRows.reduce((s, l) => s + n(l.value), 0))}`} />
          <Table>
            <THead><tr><TH>Data</TH><TH>Produto</TH><TH>Lote / validade</TH><TH>Tipo</TH><TH className="text-right">Qtd.</TH><TH className="text-right">Valor</TH><TH>Motivo</TH><TH>Usuário</TH></tr></THead>
            <TBody>
              {lossRows.map((l, i) => (
                <TR key={i}>
                  <TD className="whitespace-nowrap text-gray-600">{dateTime(l.created_at)}</TD>
                  <TD><Link href={`/produtos/${l.product_id}`} className="hover:text-brand-700">{l.product_name}</Link></TD>
                  <TD className="text-gray-600">{l.lot_code ?? "s/n"} · {date(l.expires_at)}</TD>
                  <TD>{MOVEMENT_LABEL[l.type]}</TD>
                  <TD className="text-right tabular">{qty(l.quantity)}</TD>
                  <TD className="text-right tabular">{money(l.value)}</TD>
                  <TD className="max-w-60 truncate text-gray-600">{l.reason ?? "—"}</TD>
                  <TD className="text-gray-600">{l.user_name ?? "—"}</TD>
                </TR>
              ))}
              {!lossRows.length && <tr><td colSpan={8} className="py-10 text-center text-sm text-gray-500">Nenhuma perda registrada no período.</td></tr>}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
