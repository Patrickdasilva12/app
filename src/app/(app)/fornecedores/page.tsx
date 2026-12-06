import Link from "next/link";
import { Suspense } from "react";
import { Truck } from "lucide-react";
import { getContext } from "@/lib/auth";
import { Card } from "@/components/ui/card";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { SearchInput } from "@/components/ui/filters";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { SupplierFormButton } from "./supplier-form";

export const metadata = { title: "Fornecedores" };

const fmtCnpj = (c: string | null) => c ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : "—";

export default async function SuppliersPage(props: PageProps<"/fornecedores">) {
  const ctx = await getContext();
  if (!ctx.can("suppliers.view")) return <Forbidden />;
  if (!ctx.hasFeature("suppliers")) return <UpgradeRequired feature="Gestão de fornecedores" />;
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.replace(/[%,()*]/g, " ").trim() : "";
  let query = ctx.supabase.from("suppliers").select("*, products(count)").eq("company_id", ctx.company.id).order("name");
  if (q) query = query.or(`name.ilike.%${q}%,cnpj.ilike.%${q.replace(/\D/g, "") || q}%`);
  const { data } = await query;
  return (
    <>
      <PageHeader title="Fornecedores" description="Cadastro, condições negociadas, produtos fornecidos e histórico de compras."
        actions={ctx.can("suppliers.write") && <SupplierFormButton />} />
      <Card>
        <div className="border-b border-gray-100 p-3"><Suspense><SearchInput placeholder="Buscar por nome ou CNPJ" /></Suspense></div>
        {!data?.length ? <EmptyState icon={<Truck className="size-5" />} title="Nenhum fornecedor" description="Cadastre fornecedores para registrar pedidos de compra." /> : (
          <Table>
            <THead><tr><TH>Fornecedor</TH><TH>CNPJ</TH><TH>Contato</TH><TH className="text-right">Prazo</TH><TH className="text-right">Produtos</TH><TH>Status</TH></tr></THead>
            <TBody>
              {data.map((s) => (
                <TR key={s.id}>
                  <TD><Link href={`/fornecedores/${s.id}`} className="font-medium hover:text-brand-700">{s.name}</Link></TD>
                  <TD className="tabular text-gray-600">{fmtCnpj(s.cnpj)}</TD>
                  <TD className="text-gray-600">{[s.phone, s.email].filter(Boolean).join(" · ") || "—"}</TD>
                  <TD className="text-right tabular">{s.payment_terms_days} dias</TD>
                  <TD className="text-right tabular">{(s.products as { count: number }[])?.[0]?.count ?? 0}</TD>
                  <TD>{s.active ? <Badge tone="green">Ativo</Badge> : <Badge>Inativo</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
