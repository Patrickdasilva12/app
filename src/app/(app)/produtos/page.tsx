import Link from "next/link";
import { Suspense } from "react";
import { ImageIcon, Package, Plus } from "lucide-react";
import { getContext } from "@/lib/auth";
import { money, qty, percent, date } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { FilterSelect, Pagination, SearchInput } from "@/components/ui/filters";
import { Forbidden } from "@/components/ui/forbidden";

export const metadata = { title: "Produtos" };
const PAGE = 50;

export default async function ProductsPage(props: PageProps<"/produtos">) {
  const ctx = await getContext();
  if (!ctx.can("products.view")) return <Forbidden />;
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const filtro = typeof sp.filtro === "string" ? sp.filtro : "";
  const categoria = typeof sp.categoria === "string" ? sp.categoria : "";
  const page = Math.max(1, Number(sp.pagina) || 1);

  let query = ctx.supabase
    .from("products_overview")
    .select("*", { count: "exact" })
    .eq("company_id", ctx.company.id)
    .order("name")
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (q) {
    const safe = q.replace(/[%,()*]/g, " ");
    query = /^\d{3,}$/.test(q) ? query.or(`barcode.eq.${safe},sku.eq.${safe},name.ilike.%${safe}%`) : query.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%`);
  }
  if (categoria) query = query.eq("category_id", categoria);
  if (filtro === "baixo") query = query.in("stock_status", ["low", "out"]).eq("active", true);
  else if (filtro === "zerado") query = query.eq("stock_status", "out").eq("active", true);
  else if (filtro === "vencidos") query = query.gt("expired_qty", 0);
  else if (filtro === "inativos") query = query.eq("active", false);
  else query = query.eq("active", true);

  const [{ data: rows, count, error }, { data: categories }] = await Promise.all([
    query,
    ctx.supabase.from("categories").select("id, name").eq("company_id", ctx.company.id).order("name"),
  ]);

  return (
    <>
      <PageHeader
        title="Produtos"
        description="Catálogo, preços, margens e saldo de estoque por lote."
        actions={ctx.can("products.write") && (
          <Link href="/produtos/novo" className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <Plus className="size-4" /> Novo produto
          </Link>
        )}
      />
      <Card>
        <div className="flex flex-col gap-2 border-b border-gray-100 p-3 sm:flex-row sm:items-center">
          <Suspense><SearchInput placeholder="Buscar por nome, código de barras ou SKU" /></Suspense>
          <Suspense>
            <FilterSelect param="filtro">
              <option value="">Ativos</option>
              <option value="baixo">Estoque baixo ou zerado</option>
              <option value="zerado">Estoque zerado</option>
              <option value="vencidos">Com lotes vencidos</option>
              <option value="inativos">Inativos</option>
            </FilterSelect>
          </Suspense>
          <Suspense>
            <FilterSelect param="categoria">
              <option value="">Todas as categorias</option>
              {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </FilterSelect>
          </Suspense>
        </div>
        {error && <p className="p-4 text-sm text-red-600">{error.message}</p>}
        {rows && rows.length === 0 ? (
          <EmptyState icon={<Package className="size-5" />} title="Nenhum produto encontrado"
            description={q || filtro ? "Ajuste os filtros da busca." : "Cadastre seu primeiro produto para começar a controlar o estoque."} />
        ) : (
          <Table>
            <THead><tr><TH>Produto</TH><TH>Categoria</TH><TH className="text-right">Estoque</TH><TH className="text-right">Custo médio</TH><TH className="text-right">Preço</TH><TH className="text-right">Margem</TH><TH>Próx. validade</TH><TH>Local</TH></tr></THead>
            <TBody>
              {(rows ?? []).map((p) => (
                <TR key={p.id}>
                  <TD>
                    <Link href={`/produtos/${p.id}`} className="flex items-center gap-3">
                      {p.image_url
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={p.image_url} alt="" className="size-9 rounded-lg border border-gray-100 object-cover" />
                        : <div className="flex size-9 items-center justify-center rounded-lg bg-gray-100 text-gray-400"><ImageIcon className="size-4" /></div>}
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900 hover:text-brand-700">{p.name}</p>
                        <p className="text-xs text-gray-500">{p.barcode ?? "sem código"}{p.sku ? ` · ${p.sku}` : ""}</p>
                      </div>
                    </Link>
                  </TD>
                  <TD className="text-gray-600">{p.category_name ?? "—"}</TD>
                  <TD className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      {p.stock_status === "out" && <Badge tone="red">Zerado</Badge>}
                      {p.stock_status === "low" && <Badge tone="yellow">Baixo</Badge>}
                      {Number(p.expired_qty) > 0 && <Badge tone="red">{qty(p.expired_qty)} vencido</Badge>}
                      <span className="tabular">{qty(p.stock_qty)} {p.unit}</span>
                    </div>
                  </TD>
                  <TD className="text-right tabular text-gray-600">{money(p.cost_price)}</TD>
                  <TD className="text-right tabular font-medium">{money(p.sale_price)}</TD>
                  <TD className={`text-right tabular ${Number(p.margin_pct) < 0 ? "text-red-600" : "text-gray-600"}`}>{percent(p.margin_pct)}</TD>
                  <TD className="text-gray-600">{p.track_expiry ? date(p.next_expiry) : "Não controla"}</TD>
                  <TD className="text-gray-600">{p.location ?? "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Suspense><Pagination page={page} pageSize={PAGE} total={count ?? 0} /></Suspense>
      </Card>
    </>
  );
}
