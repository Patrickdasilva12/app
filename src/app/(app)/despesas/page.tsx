import { Suspense } from "react";
import { getContext } from "@/lib/auth";
import { addDaysISO, date, money, todayISO } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { DateRange } from "@/components/ui/filters";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { ExpenseForm, ExpenseRowActions } from "./expense-ui";

export const metadata = { title: "Despesas" };

export default async function ExpensesPage(props: PageProps<"/despesas">) {
  const ctx = await getContext();
  if (!ctx.can("reports.view")) return <Forbidden />;
  if (!ctx.hasFeature("reports")) return <UpgradeRequired feature="Financeiro" />;
  const sp = await props.searchParams;
  const today = todayISO(ctx.timezone);
  const from = typeof sp.de === "string" ? sp.de : today.slice(0, 8) + "01";
  const to = typeof sp.ate === "string" ? sp.ate : addDaysISO(from, 40).slice(0, 8) + "01";
  const { data } = await ctx.supabase.from("expenses").select("*").eq("company_id", ctx.company.id)
    .gte("due_date", from).lte("due_date", to).order("due_date");
  const total = (data ?? []).reduce((s, e) => s + Number(e.amount), 0);
  const open = (data ?? []).filter((e) => !e.paid_at).reduce((s, e) => s + Number(e.amount), 0);
  const canWrite = ctx.can("finance.write");
  return (
    <>
      <PageHeader title="Despesas" description="Aluguel, energia, salários e demais custos fixos — entram no lucro líquido dos relatórios." />
      {canWrite && <ExpenseForm />}
      <Card className="mt-4">
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 p-3">
          <Suspense><DateRange from={from} to={to} /></Suspense>
          <span className="ml-auto text-sm text-gray-600 tabular">Total {money(total)} · em aberto <b>{money(open)}</b></span>
        </div>
        <Table>
          <THead><tr><TH>Vencimento</TH><TH>Descrição</TH><TH>Categoria</TH><TH className="text-right">Valor</TH><TH>Status</TH><TH /></tr></THead>
          <TBody>
            {(data ?? []).map((e) => (
              <TR key={e.id}>
                <TD>{date(e.due_date)}</TD><TD className="font-medium">{e.description}</TD><TD className="text-gray-600">{e.category}</TD>
                <TD className="text-right tabular">{money(e.amount)}</TD>
                <TD>{e.paid_at ? <Badge tone="green">Pago em {date(e.paid_at)}</Badge> : e.due_date < today ? <Badge tone="red">Vencida</Badge> : <Badge tone="yellow">A pagar</Badge>}</TD>
                <TD>{canWrite && <ExpenseRowActions id={e.id} paid={!!e.paid_at} />}</TD>
              </TR>
            ))}
            {!data?.length && <tr><td colSpan={6} className="py-10 text-center text-sm text-gray-500">Nenhuma despesa no período.</td></tr>}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
