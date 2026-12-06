import Link from "next/link";
import { Suspense } from "react";
import { CalendarCheck2 } from "lucide-react";
import { getContext } from "@/lib/auth";
import { date, money, qty } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge, EXPIRY_LABEL, EXPIRY_TONE } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { FilterSelect } from "@/components/ui/filters";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { cn } from "@/lib/cn";
import { BatchActions } from "../produtos/[id]/stock-actions";

export const metadata = { title: "Validade" };

type Row = {
  batch_id: string; product_id: string; product_name: string; barcode: string | null; category: string | null;
  location: string | null; unit: string; lot_code: string | null; expires_at: string; days_left: number; quantity: number;
  unit_cost: number; sale_price: number; value_at_cost: number; status: "green" | "yellow" | "orange" | "red";
  avg_daily_sales: number; projected_unsold: number; suggestion: string; fefo_rank: number;
};

const STATUS_ORDER = ["red", "orange", "yellow", "green"] as const;
const STATUS_STYLE = {
  red: "border-red-200 bg-red-50 text-red-800",
  orange: "border-orange-200 bg-orange-50 text-orange-800",
  yellow: "border-amber-200 bg-amber-50 text-amber-800",
  green: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

export default async function ExpiryPage(props: PageProps<"/validade">) {
  const ctx = await getContext();
  if (!ctx.can("products.view")) return <Forbidden />;
  if (!ctx.hasFeature("expiry")) return <UpgradeRequired feature="Controle de validade" />;
  const sp = await props.searchParams;
  const status = typeof sp.status === "string" ? sp.status : "risco";

  const [{ data, error }, { data: settings }] = await Promise.all([
    ctx.supabase.rpc("expiry_overview", { p_company: ctx.company.id }),
    ctx.supabase.from("company_settings").select("expiry_warning_days, expiry_critical_days").eq("company_id", ctx.company.id).single(),
  ]);
  const all = (data ?? []) as Row[];
  const rows = status === "todos" ? all : status === "risco" ? all.filter((r) => r.status !== "green") : all.filter((r) => r.status === status);

  const summary = STATUS_ORDER.map((s) => {
    const items = all.filter((r) => r.status === s);
    return { s, count: items.length, qty: items.reduce((a, r) => a + Number(r.quantity), 0), value: items.reduce((a, r) => a + Number(r.value_at_cost), 0) };
  });
  const atRiskUnsold = all.filter((r) => r.status !== "green").reduce((a, r) => a + Number(r.projected_unsold) * Number(r.unit_cost), 0);

  return (
    <>
      <PageHeader
        title="Controle de validade"
        description={<>Alertas: amarelo até {settings?.expiry_warning_days} dias, laranja até {settings?.expiry_critical_days} dias. Ajuste em Configurações.
          Lotes vencidos ficam <b>bloqueados para venda</b> no caixa.</>}
      />
      {error && <p className="mb-4 text-sm text-red-600">{error.message}</p>}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {summary.map(({ s, count, qty: q, value }) => (
          <Link key={s} href={`/validade?status=${s}`} className={cn("rounded-xl border p-4 transition hover:shadow-sm", STATUS_STYLE[s])}>
            <p className="text-xs font-medium">{EXPIRY_LABEL[s]}</p>
            <p className="mt-1 text-2xl font-semibold tabular">{count} <span className="text-sm font-normal">lotes</span></p>
            <p className="text-xs opacity-80 tabular">{qty(q)} itens · {money(value)} a custo</p>
          </Link>
        ))}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-gray-500">Perda projetada (giro atual)</p>
          <p className="mt-1 text-2xl font-semibold tabular">{money(atRiskUnsold)}</p>
          <p className="text-xs text-gray-500">Mercadoria que não deve ser vendida a tempo sem ação.</p>
        </div>
      </div>

      <Card>
        <div className="flex items-center gap-2 border-b border-gray-100 p-3">
          <Suspense>
            <FilterSelect param="status">
              <option value="risco">Em risco (amarelo, laranja e vermelho)</option>
              <option value="red">Vencidos</option>
              <option value="orange">Vencimento muito próximo</option>
              <option value="yellow">Próximos do vencimento</option>
              <option value="green">Dentro do prazo</option>
              <option value="todos">Todos os lotes</option>
            </FilterSelect>
          </Suspense>
          <span className="text-xs text-gray-500">Ordenado pela data de validade (vender primeiro os do topo).</span>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<CalendarCheck2 className="size-5" />} title="Nenhum lote nesta situação" description="Ótimo! Nada para agir agora." />
        ) : (
          <Table>
            <THead><tr><TH>Produto / lote</TH><TH>Situação</TH><TH>Validade</TH><TH className="text-right">Qtd.</TH><TH className="text-right">Giro/dia</TH><TH className="text-right">Sobra prevista</TH><TH>Ação recomendada</TH><TH /></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.batch_id}>
                  <TD>
                    <Link href={`/produtos/${r.product_id}`} className="font-medium text-gray-900 hover:text-brand-700">{r.product_name}</Link>
                    <p className="text-xs text-gray-500">Lote {r.lot_code ?? "s/n"}{r.location ? ` · ${r.location}` : ""}{r.fefo_rank === 1 ? " · sai primeiro" : ""}</p>
                  </TD>
                  <TD><Badge tone={EXPIRY_TONE[r.status]} dot>{EXPIRY_LABEL[r.status]}</Badge></TD>
                  <TD className="whitespace-nowrap">{date(r.expires_at)} <span className="text-xs text-gray-500">({r.days_left < 0 ? `há ${-r.days_left}d` : `${r.days_left}d`})</span></TD>
                  <TD className="text-right tabular">{qty(r.quantity)} {r.unit}</TD>
                  <TD className="text-right tabular text-gray-600">{qty(r.avg_daily_sales)}</TD>
                  <TD className={cn("text-right tabular", Number(r.projected_unsold) > 0 ? "font-medium text-orange-700" : "text-gray-500")}>{qty(r.projected_unsold)}</TD>
                  <TD className="max-w-80 text-xs text-gray-700">{r.suggestion}</TD>
                  <TD>
                    {r.status === "red" && (
                      <BatchActions batch={{ id: r.batch_id, lot_code: r.lot_code, quantity_current: r.quantity }} productId={r.product_id} unit={r.unit}
                        expired canAdjust={false} canDiscard={ctx.can("batches.discard")} />
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
