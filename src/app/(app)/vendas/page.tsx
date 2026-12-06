import { Suspense } from "react";
import { getContext } from "@/lib/auth";
import { addDaysISO, dateTime, money, todayISO, zonedDayStart, PAYMENT_LABEL } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { DateRange, FilterSelect, Pagination } from "@/components/ui/filters";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { SaleRowActions } from "./sale-actions";

export const metadata = { title: "Vendas" };
const PAGE = 50;

export default async function SalesPage(props: PageProps<"/vendas">) {
  const ctx = await getContext();
  if (!ctx.can("pos.sell")) return <Forbidden />;
  if (!ctx.hasFeature("pos")) return <UpgradeRequired feature="PDV" />;
  const sp = await props.searchParams;
  const to = typeof sp.ate === "string" ? sp.ate : todayISO(ctx.timezone);
  const from = typeof sp.de === "string" ? sp.de : addDaysISO(to, -6);
  const status = typeof sp.status === "string" ? sp.status : "";
  const page = Math.max(1, Number(sp.pagina) || 1);

  let q = ctx.supabase.from("sales_overview").select("*", { count: "exact" }).eq("company_id", ctx.company.id)
    .gte("created_at", zonedDayStart(from, ctx.timezone)).lt("created_at", zonedDayStart(addDaysISO(to, 1), ctx.timezone))
    .order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (status) q = q.eq("status", status);
  const { data, count, error } = await q;
  const done = (data ?? []).filter((s) => s.status === "completed");

  return (
    <>
      <PageHeader title="Histórico de vendas"
        description={ctx.can("reports.view") ? "Todas as vendas da empresa." : "Vendas realizadas por você."} />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-3">
          <Suspense><DateRange from={from} to={to} /></Suspense>
          <Suspense><FilterSelect param="status"><option value="">Todas</option><option value="completed">Concluídas</option><option value="cancelled">Canceladas</option></FilterSelect></Suspense>
          <span className="ml-auto text-xs text-gray-500 tabular">Nesta página: {done.length} concluídas · {money(done.reduce((s, x) => s + Number(x.total), 0))}</span>
        </div>
        {error && <p className="p-4 text-sm text-red-600">{error.message}</p>}
        <Table>
          <THead><tr><TH>Nº</TH><TH>Data</TH><TH>Operador</TH><TH className="text-right">Itens</TH><TH>Pagamento</TH><TH className="text-right">Desconto</TH><TH className="text-right">Total</TH><TH>Status</TH><TH /></tr></THead>
          <TBody>
            {(data ?? []).map((s) => (
              <TR key={s.id}>
                <TD className="font-medium tabular">{s.number}</TD>
                <TD className="whitespace-nowrap text-gray-600">{dateTime(s.created_at)}</TD>
                <TD className="text-gray-600">{s.user_name ?? "—"}</TD>
                <TD className="text-right tabular">{s.items_count}</TD>
                <TD className="text-gray-600">{(s.methods ?? "").split(",").filter(Boolean).map((m: string) => PAYMENT_LABEL[m]).join(" + ")}</TD>
                <TD className="text-right tabular text-gray-600">{Number(s.discount) > 0 ? money(s.discount) : "—"}</TD>
                <TD className="text-right font-semibold tabular">{money(s.total)}</TD>
                <TD>{s.status === "completed" ? <Badge tone="green">Concluída</Badge> : <Badge tone="red">Cancelada</Badge>}</TD>
                <TD><SaleRowActions saleId={s.id} number={s.number} cancellable={s.status === "completed"} /></TD>
              </TR>
            ))}
            {data?.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-sm text-gray-500">Nenhuma venda no período.</td></tr>}
          </TBody>
        </Table>
        <Suspense><Pagination page={page} pageSize={PAGE} total={count ?? 0} /></Suspense>
      </Card>
    </>
  );
}
