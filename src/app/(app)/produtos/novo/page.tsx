import { getContext } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Forbidden } from "@/components/ui/forbidden";
import { ProductForm } from "../product-form";

export const metadata = { title: "Novo produto" };

export default async function NewProductPage() {
  const ctx = await getContext();
  if (!ctx.can("products.write")) return <Forbidden />;
  const cid = ctx.company.id;
  const [{ data: categories }, { data: brands }, { data: suppliers }] = await Promise.all([
    ctx.supabase.from("categories").select("id, name").eq("company_id", cid).order("name"),
    ctx.supabase.from("brands").select("id, name").eq("company_id", cid).order("name"),
    ctx.can("suppliers.view")
      ? ctx.supabase.from("suppliers").select("id, name").eq("company_id", cid).eq("active", true).order("name")
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  return (
    <>
      <PageHeader title="Novo produto" description="Cadastre o produto e, se quiser, já registre o primeiro lote." />
      <ProductForm companyId={cid} categories={categories ?? []} brands={brands ?? []} suppliers={suppliers ?? []} canWrite />
    </>
  );
}
