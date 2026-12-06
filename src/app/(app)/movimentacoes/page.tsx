import Link from "next/link";
import { Suspense } from "react";
import { getContext } from "@/lib/auth";
import { addDaysISO, dateTime, money, qty, todayISO, zonedDayStart, MOVEMENT_LABEL } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { DateRange, FilterSelect, Pagination } from "@/components/ui/filters";
import { Forbidden } from "@/components/ui/forbidden";

export const metadata = { title: "Movimentações" };
const PAGE = 100;

export default async function MovementsPage(props: PageProps<"/movimentacoes">) {
  const ctx = await getContext();
  if (!ctx.can("products.view")) return <Forbidden />;
  const sp = await props.searchParams;
  const to = typeof sp.ate === "string" ? sp.ate : todayISO(ctx.timezone);
  const from = typeof sp.de === "string" ? sp.de : addDaysISO(to, -7);
  const tipo = typeof sp.tipo === "string" ? sp.tipo : "";
  const page = Math.max(1, Number(sp.pagina) || 1);

  let q = ctx.supabase.from("movements_overview").select("*", { count: "exact" })
    .eq("company_id", ctx.company.id)
    .gte("created_at", zonedDayStart(from, ctx.timezone)).lt("created_at", zonedDayStart(addDaysISO(to, 1), ctx.timezone))
    .order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (tipo) q = q.eq("type", tipo);
  const { data, count, error } = await q;

  return (
    <>
      <PageHeader title="Movimentações de estoque" description="Histórico completo e imutável de entradas, vendas, ajustes, perdas e estornos." />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-3">
          <Suspense><DateRange from={from} to={to} /></Suspense>
          <Suspense>
            <FilterSelect param="tipo">
              <option value="">Todos os tipos</option>
              {Object.entries(MOVEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </FilterSelect>
          </Suspense>
        </div>
        {error && <p className="p-4 text-sm text-red-600">{error.message}</p>}
        <Table>
          <THead><tr><TH>Data</TH><TH>Produto</TH><TH>Tipo</TH><TH>Lote</TH><TH className="text-right">Qtd.</TH><TH className="text-right">Valor (custo)</TH><TH className="text-right">Saldo após</TH><TH>Usuário</TH><TH>Motivo</TH></tr></THead>
          <TBody>
            {(data ?? []).map((m) => (
              <TR key={m.id}>
                <TD className="whitespace-nowrap text-gray-600">{dateTime(m.created_at)}</TD>
                <TD><Link href={`/produtos/${m.product_id}`} className="font-medium hover:text-brand-700">{m.product_name}</Link></TD>
                <TD><Badge tone={Number(m.quantity) > 0 ? "green" : m.type === "sale" ? "brand" : "orange"}>{MOVEMENT_LABEL[m.type]}</Badge></TD>
                <TD className="text-gray-600">{m.lot_code ?? "—"}</TD>
                <TD className="text-right tabular">{Number(m.quantity) > 0 ? "+" : ""}{qty(m.quantity)} {m.unit}</TD>
                <TD className="text-right tabular text-gray-600">{money(Math.abs(Number(m.quantity) * Number(m.unit_cost)))}</TD>
                <TD className="text-right tabular">{qty(m.balance_after)}</TD>
                <TD className="text-gray-600">{m.user_name ?? "—"}</TD>
                <TD className="max-w-60 truncate text-gray-600">{m.reason ?? (m.reference_type === "sale" ? "Venda" : "—")}</TD>
              </TR>
            ))}
            {data?.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-sm text-gray-500">Nenhuma movimentação no período.</td></tr>}
          </TBody>
        </Table>
        <Suspense><Pagination page={page} pageSize={PAGE} total={count ?? 0} /></Suspense>
      </Card>
    </>
  );
}
