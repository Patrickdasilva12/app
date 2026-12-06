import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { getContext } from "@/lib/auth";
import { date, money, qty } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Forbidden } from "@/components/ui/forbidden";
import { PoStatusBadge } from "../../compras/status";
import { SupplierFormButton } from "../supplier-form";

export default async function SupplierPage(props: PageProps<"/fornecedores/[id]">) {
  const { id } = await props.params;
  const ctx = await getContext();
  if (!ctx.can("suppliers.view")) return <Forbidden />;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const cid = ctx.company.id;
  const [{ data: s }, { data: products }, { data: orders }, { data: lastCosts }] = await Promise.all([
    ctx.supabase.from("suppliers").select("*").eq("id", id).eq("company_id", cid).maybeSingle(),
    ctx.supabase.from("products").select("id, name, unit, cost_price, sale_price, stock_qty").eq("supplier_id", id).eq("company_id", cid).order("name"),
    ctx.supabase.from("purchase_orders").select("id, number, status, total, expected_at, created_at").eq("supplier_id", id).eq("company_id", cid).order("created_at", { ascending: false }).limit(50),
    ctx.supabase.from("product_batches").select("product_id, unit_cost, entry_date, products(name, unit)").eq("supplier_id", id).eq("company_id", cid).order("created_at", { ascending: false }).limit(200),
  ]);
  if (!s) notFound();

  // último valor negociado por produto (a partir das entradas deste fornecedor)
  const negotiated = new Map<string, { name: string; unit: string; cost: number; at: string }>();
  for (const b of lastCosts ?? []) {
    if (!negotiated.has(b.product_id)) {
      const p = b.products as unknown as { name: string; unit: string };
      negotiated.set(b.product_id, { name: p.name, unit: p.unit, cost: Number(b.unit_cost), at: b.entry_date });
    }
  }
  const totalBought = (orders ?? []).filter((o) => o.status !== "cancelled").reduce((a, o) => a + Number(o.total), 0);

  return (
    <>
      <PageHeader title={s.name}
        description={[s.cnpj && `CNPJ ${s.cnpj}`, s.phone, s.email, s.address, `Prazo ${s.payment_terms_days} dias`].filter(Boolean).join(" · ")}
        actions={<>
          {ctx.can("purchases.write") && <Link href={`/compras/novo?fornecedor=${s.id}`} className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white hover:bg-brand-700"><Plus className="size-4" />Novo pedido</Link>}
          {ctx.can("suppliers.write") && <SupplierFormButton initial={{ id: s.id, name: s.name, cnpj: s.cnpj ?? "", phone: s.phone ?? "", email: s.email ?? "", address: s.address ?? "", payment_terms_days: String(s.payment_terms_days), notes: s.notes ?? "", active: s.active }} />}
        </>} />
      {s.notes && <Card className="mb-4 p-4 text-sm text-gray-700"><b>Condições negociadas:</b> {s.notes}</Card>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Pedidos de compra" description={`Total comprado (não cancelados): ${money(totalBought)}`} />
          <Table>
            <THead><tr><TH>Nº</TH><TH>Data</TH><TH>Previsão</TH><TH>Status</TH><TH className="text-right">Total</TH></tr></THead>
            <TBody>
              {(orders ?? []).map((o) => (
                <TR key={o.id}>
                  <TD><Link href={`/compras/${o.id}`} className="font-medium hover:text-brand-700">#{o.number}</Link></TD>
                  <TD>{date(o.created_at)}</TD><TD>{date(o.expected_at)}</TD><TD><PoStatusBadge status={o.status} /></TD>
                  <TD className="text-right tabular">{money(o.total)}</TD>
                </TR>
              ))}
              {!orders?.length && <tr><td colSpan={5} className="py-8 text-center text-sm text-gray-500">Nenhum pedido.</td></tr>}
            </TBody>
          </Table>
        </Card>
        <Card>
          <CardHeader title="Valores negociados" description="Último custo de entrada por produto deste fornecedor" />
          <Table>
            <THead><tr><TH>Produto</TH><TH className="text-right">Último custo</TH><TH>Em</TH></tr></THead>
            <TBody>
              {[...negotiated.entries()].map(([pid, n]) => (
                <TR key={pid}><TD><Link href={`/produtos/${pid}`} className="hover:text-brand-700">{n.name}</Link></TD><TD className="text-right tabular">{money(n.cost)}/{n.unit}</TD><TD>{date(n.at)}</TD></TR>
              ))}
              {negotiated.size === 0 && <tr><td colSpan={3} className="py-8 text-center text-sm text-gray-500">Sem entradas registradas.</td></tr>}
            </TBody>
          </Table>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Produtos fornecidos" description="Produtos que têm este fornecedor como principal" />
          <Table>
            <THead><tr><TH>Produto</TH><TH className="text-right">Custo médio</TH><TH className="text-right">Preço</TH><TH className="text-right">Estoque</TH></tr></THead>
            <TBody>
              {(products ?? []).map((p) => (
                <TR key={p.id}><TD><Link href={`/produtos/${p.id}`} className="hover:text-brand-700">{p.name}</Link></TD><TD className="text-right tabular">{money(p.cost_price)}</TD><TD className="text-right tabular">{money(p.sale_price)}</TD><TD className="text-right tabular">{qty(p.stock_qty)} {p.unit}</TD></TR>
              ))}
              {!products?.length && <tr><td colSpan={4} className="py-8 text-center text-sm text-gray-500">Nenhum produto vinculado.</td></tr>}
            </TBody>
          </Table>
        </Card>
      </div>
    </>
  );
}
