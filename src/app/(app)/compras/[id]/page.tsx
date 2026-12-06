import Link from "next/link";
import { notFound } from "next/navigation";
import { getContext } from "@/lib/auth";
import { date, money, qty } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Forbidden } from "@/components/ui/forbidden";
import { PoStatusBadge } from "../status";
import { PoActions, ReceiveItemButton } from "./po-actions";

export default async function PoPage(props: PageProps<"/compras/[id]">) {
  const { id } = await props.params;
  const ctx = await getContext();
  if (!ctx.can("suppliers.view")) return <Forbidden />;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [{ data: po }, { data: items }] = await Promise.all([
    ctx.supabase.from("purchase_orders").select("*, suppliers(id, name, payment_terms_days)").eq("id", id).eq("company_id", ctx.company.id).maybeSingle(),
    ctx.supabase.from("purchase_order_items").select("id, product_id, quantity, unit_cost, quantity_received, products(name, unit, track_expiry)").eq("purchase_order_id", id).order("id"),
  ]);
  if (!po) notFound();
  const sup = po.suppliers as unknown as { id: string; name: string; payment_terms_days: number };
  const open = ["draft", "sent", "partial"].includes(po.status);
  const canReceive = open && ctx.can("stock.receive");

  return (
    <>
      <PageHeader title={`Pedido de compra #${po.number}`}
        description={<>Fornecedor <Link href={`/fornecedores/${sup.id}`} className="font-medium text-brand-700">{sup.name}</Link> · criado em {date(po.created_at)} · entrega prevista {date(po.expected_at)} · prazo {po.payment_terms_days ?? sup.payment_terms_days} dias</>}
        actions={<><PoStatusBadge status={po.status} />{ctx.can("purchases.write") && open && <PoActions poId={po.id} status={po.status} />}</>} />
      {po.notes && <Card className="mb-4 p-4 text-sm text-gray-700">{po.notes}</Card>}
      <Card>
        <CardHeader title="Itens" description={canReceive ? "Clique em “Receber” para lançar a entrada com lote e validade — o estoque é atualizado na hora." : undefined} />
        <Table>
          <THead><tr><TH>Produto</TH><TH className="text-right">Pedido</TH><TH className="text-right">Recebido</TH><TH className="text-right">Custo unit.</TH><TH className="text-right">Subtotal</TH><TH /></tr></THead>
          <TBody>
            {(items ?? []).map((i) => {
              const p = i.products as unknown as { name: string; unit: string; track_expiry: boolean };
              const pending = Number(i.quantity) - Number(i.quantity_received);
              return (
                <TR key={i.id}>
                  <TD><Link href={`/produtos/${i.product_id}`} className="font-medium hover:text-brand-700">{p.name}</Link></TD>
                  <TD className="text-right tabular">{qty(i.quantity)} {p.unit}</TD>
                  <TD className={`text-right tabular ${pending <= 0 ? "text-emerald-700" : ""}`}>{qty(i.quantity_received)}</TD>
                  <TD className="text-right tabular">{money(i.unit_cost)}</TD>
                  <TD className="text-right tabular">{money(Number(i.quantity) * Number(i.unit_cost))}</TD>
                  <TD className="text-right">{canReceive && pending > 0 && (
                    <ReceiveItemButton item={{ id: i.id, product_id: i.product_id, name: p.name, unit: p.unit, pending, unit_cost: Number(i.unit_cost), track_expiry: p.track_expiry }} supplierId={sup.id} />
                  )}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
        <div className="flex justify-end border-t border-gray-100 px-5 py-3 text-sm">Total do pedido: <b className="ml-2 tabular">{money(po.total)}</b></div>
      </Card>
    </>
  );
}
