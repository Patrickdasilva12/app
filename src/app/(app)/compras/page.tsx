import Link from "next/link";
import { Suspense } from "react";
import { ClipboardList, Plus } from "lucide-react";
import { getContext } from "@/lib/auth";
import { date, money } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { FilterSelect } from "@/components/ui/filters";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { PoStatusBadge } from "./status";

export const metadata = { title: "Pedidos de compra" };

export default async function PurchasesPage(props: PageProps<"/compras">) {
  const ctx = await getContext();
  if (!ctx.can("suppliers.view")) return <Forbidden />;
  if (!ctx.hasFeature("suppliers")) return <UpgradeRequired feature="Pedidos de compra" />;
  const sp = await props.searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  let q = ctx.supabase.from("purchase_orders").select("id, number, status, total, expected_at, created_at, suppliers(name)")
    .eq("company_id", ctx.company.id).order("created_at", { ascending: false }).limit(200);
  if (status === "abertos") q = q.in("status", ["draft", "sent", "partial"]);
  else if (status) q = q.eq("status", status);
  const { data } = await q;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Pedidos de compra" description="Registre pedidos aos fornecedores e acompanhe as entregas. Ao receber, os lotes entram no estoque."
        actions={ctx.can("purchases.write") && <Link href="/compras/novo" className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white hover:bg-brand-700"><Plus className="size-4" />Novo pedido</Link>} />
      <Card>
        <div className="border-b border-gray-100 p-3">
          <Suspense><FilterSelect param="status"><option value="">Todos</option><option value="abertos">Em aberto</option><option value="draft">Rascunho</option><option value="sent">Enviados</option><option value="partial">Recebidos parcialmente</option><option value="received">Recebidos</option><option value="cancelled">Cancelados</option></FilterSelect></Suspense>
        </div>
        {!data?.length ? <EmptyState icon={<ClipboardList className="size-5" />} title="Nenhum pedido" /> : (
          <Table>
            <THead><tr><TH>Nº</TH><TH>Fornecedor</TH><TH>Criado em</TH><TH>Entrega prevista</TH><TH>Status</TH><TH className="text-right">Total</TH></tr></THead>
            <TBody>
              {data.map((o) => {
                const late = o.expected_at && o.expected_at < today && ["draft", "sent", "partial"].includes(o.status);
                return (
                  <TR key={o.id}>
                    <TD><Link href={`/compras/${o.id}`} className="font-medium hover:text-brand-700">#{o.number}</Link></TD>
                    <TD>{(o.suppliers as unknown as { name: string } | null)?.name}</TD>
                    <TD className="text-gray-600">{date(o.created_at)}</TD>
                    <TD className={late ? "font-medium text-red-600" : "text-gray-600"}>{date(o.expected_at)}{late ? " · atrasado" : ""}</TD>
                    <TD><PoStatusBadge status={o.status} /></TD>
                    <TD className="text-right tabular">{money(o.total)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
