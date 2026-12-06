import { notFound } from "next/navigation";
import { getContext } from "@/lib/auth";
import { date, dateTime, money, qty, MOVEMENT_LABEL, todayISO } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge, EXPIRY_LABEL, EXPIRY_TONE } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Forbidden } from "@/components/ui/forbidden";
import { ProductForm } from "../product-form";
import { BatchActions, ReceiveButton } from "./stock-actions";

export default async function ProductPage(props: PageProps<"/produtos/[id]">) {
  const { id } = await props.params;
  const ctx = await getContext();
  if (!ctx.can("products.view")) return <Forbidden />;
  const cid = ctx.company.id;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const [{ data: p }, { data: batches }, { data: movements }, { data: categories }, { data: brands }, { data: suppliers }, { data: settings }] = await Promise.all([
    ctx.supabase.from("products").select("*").eq("id", id).eq("company_id", cid).maybeSingle(),
    ctx.supabase.from("product_batches").select("*").eq("product_id", id).order("quantity_current", { ascending: false }).order("expires_at", { ascending: true, nullsFirst: false }).limit(100),
    ctx.supabase.from("movements_overview").select("*").eq("product_id", id).order("id", { ascending: false }).limit(30),
    ctx.supabase.from("categories").select("id, name").eq("company_id", cid).order("name"),
    ctx.supabase.from("brands").select("id, name").eq("company_id", cid).order("name"),
    ctx.can("suppliers.view")
      ? ctx.supabase.from("suppliers").select("id, name").eq("company_id", cid).order("name")
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    ctx.supabase.from("company_settings").select("timezone, expiry_warning_days, expiry_critical_days").eq("company_id", cid).single(),
  ]);
  if (!p) notFound();

  const today = todayISO(settings?.timezone);
  const daysTo = (d: string) => Math.round((new Date(d + "T12:00:00Z").getTime() - new Date(today + "T12:00:00Z").getTime()) / 86_400_000);
  const statusOf = (exp: string | null) => {
    if (!exp) return null;
    const dl = daysTo(exp);
    if (dl < 0) return "red";
    if (dl <= (settings?.expiry_critical_days ?? 7)) return "orange";
    if (dl <= (settings?.expiry_warning_days ?? 30)) return "yellow";
    return "green";
  };
  const activeBatches = (batches ?? []).filter((b) => Number(b.quantity_current) > 0);
  const sellable = activeBatches.filter((b) => statusOf(b.expires_at) !== "red").reduce((s, b) => s + Number(b.quantity_current), 0);

  return (
    <>
      <PageHeader
        title={p.name}
        description={<>Saldo: <b className="tabular">{qty(p.stock_qty)} {p.unit}</b> · vendável (não vencido): <b className="tabular">{qty(sellable)} {p.unit}</b> · custo médio {money(p.cost_price)}</>}
        actions={ctx.can("stock.receive") && (
          <ReceiveButton productId={p.id} trackExpiry={p.track_expiry} suppliers={suppliers ?? []} defaultSupplier={p.supplier_id} lastCost={Number(p.cost_price)} />
        )}
      />

      <Card className="mb-4">
        <CardHeader title="Lotes" description="Ordem de saída FEFO: o lote que vence primeiro é vendido primeiro. Lotes vencidos ficam bloqueados no caixa." />
        {activeBatches.length === 0 ? <p className="px-5 py-8 text-center text-sm text-gray-500">Sem estoque. Registre uma entrada de mercadoria.</p> : (
          <Table>
            <THead><tr><TH>Lote</TH><TH>Status</TH><TH>Validade</TH><TH>Fabricação</TH><TH>Entrada</TH><TH className="text-right">Saldo</TH><TH className="text-right">Custo</TH><TH /></tr></THead>
            <TBody>
              {activeBatches.map((b) => {
                const st = statusOf(b.expires_at);
                return (
                  <TR key={b.id}>
                    <TD className="font-medium">{b.lot_code ?? "s/n"}</TD>
                    <TD>{st ? <Badge tone={EXPIRY_TONE[st]} dot>{EXPIRY_LABEL[st]}{b.expires_at ? ` · ${daysTo(b.expires_at)}d` : ""}</Badge> : <Badge>Sem validade</Badge>}</TD>
                    <TD>{date(b.expires_at)}</TD>
                    <TD className="text-gray-600">{date(b.manufactured_at)}</TD>
                    <TD className="text-gray-600">{date(b.entry_date)}</TD>
                    <TD className="text-right tabular">{qty(b.quantity_current)} / {qty(b.quantity_initial)}</TD>
                    <TD className="text-right tabular">{money(b.unit_cost)}</TD>
                    <TD>
                      <BatchActions batch={b} productId={p.id} unit={p.unit} expired={st === "red"}
                        canAdjust={ctx.can("stock.adjust")} canDiscard={ctx.can("batches.discard")} />
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <ProductForm
        companyId={cid}
        canWrite={ctx.can("products.write")}
        categories={categories ?? []}
        brands={brands ?? []}
        suppliers={suppliers ?? []}
        initial={{
          id: p.id, name: p.name, barcode: p.barcode ?? "", sku: p.sku ?? "", category_id: p.category_id ?? "",
          brand_id: p.brand_id ?? "", supplier_id: p.supplier_id ?? "", unit: p.unit, cost_price: String(p.cost_price),
          sale_price: String(p.sale_price), min_stock: String(p.min_stock), location: p.location ?? "",
          image_url: p.image_url ?? "", track_expiry: p.track_expiry, active: p.active,
        }}
      />

      <Card className="mt-4">
        <CardHeader title="Histórico de movimentações" description="Últimas 30. Toda alteração de saldo fica registrada." />
        <Table>
          <THead><tr><TH>Data</TH><TH>Tipo</TH><TH>Lote</TH><TH className="text-right">Quantidade</TH><TH className="text-right">Saldo após</TH><TH>Usuário</TH><TH>Motivo</TH></tr></THead>
          <TBody>
            {(movements ?? []).map((m) => (
              <TR key={m.id}>
                <TD className="whitespace-nowrap text-gray-600">{dateTime(m.created_at)}</TD>
                <TD><Badge tone={Number(m.quantity) > 0 ? "green" : m.type === "sale" ? "brand" : "orange"}>{MOVEMENT_LABEL[m.type]}</Badge></TD>
                <TD className="text-gray-600">{m.lot_code ?? "—"}</TD>
                <TD className={`text-right tabular ${Number(m.quantity) > 0 ? "text-emerald-700" : "text-gray-900"}`}>{Number(m.quantity) > 0 ? "+" : ""}{qty(m.quantity)}</TD>
                <TD className="text-right tabular">{qty(m.balance_after)}</TD>
                <TD className="text-gray-600">{m.user_name ?? "—"}</TD>
                <TD className="max-w-64 truncate text-gray-600">{m.reason ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
