import { getContext } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { PoForm } from "./po-form";

export const metadata = { title: "Novo pedido de compra" };

export default async function NewPoPage(props: PageProps<"/compras/novo">) {
  const ctx = await getContext();
  if (!ctx.can("purchases.write")) return <Forbidden />;
  if (!ctx.hasFeature("suppliers")) return <UpgradeRequired feature="Pedidos de compra" />;
  const sp = await props.searchParams;
  const cid = ctx.company.id;
  const [{ data: suppliers }, { data: products }, { data: suggestions }] = await Promise.all([
    ctx.supabase.from("suppliers").select("id, name").eq("company_id", cid).eq("active", true).order("name"),
    ctx.supabase.from("products").select("id, name, unit, cost_price, supplier_id").eq("company_id", cid).eq("active", true).order("name").limit(5000),
    ctx.supabase.rpc("replenishment_suggestions", { p_company: cid }),
  ]);
  return (
    <>
      <PageHeader title="Novo pedido de compra" description="Dica: use “Preencher com sugestões” para trazer a quantidade calculada pela previsão de reposição." />
      <PoForm
        suppliers={suppliers ?? []}
        products={(products ?? []).map((p) => ({ ...p, cost_price: Number(p.cost_price) }))}
        suggestions={(suggestions ?? []).map((s: { product_id: string; supplier_id: string | null; suggested_qty: number }) => ({ product_id: s.product_id, supplier_id: s.supplier_id, qty: Number(s.suggested_qty) }))}
        defaultSupplier={typeof sp.fornecedor === "string" ? sp.fornecedor : ""}
      />
    </>
  );
}
