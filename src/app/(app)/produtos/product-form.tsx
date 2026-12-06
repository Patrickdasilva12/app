"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ImagePlus, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { quickCreate, saveProduct, type ProductInput } from "@/lib/actions/products";
import { getBrowserClient } from "@/lib/supabase/client";
import { UNITS, money as fmt } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

type Opt = { id: string; name: string };

export type ProductFormValue = {
  id?: string; name: string; barcode: string; sku: string; category_id: string; brand_id: string; supplier_id: string;
  unit: string; cost_price: string; sale_price: string; min_stock: string; location: string; image_url: string;
  track_expiry: boolean; active: boolean;
};

export function ProductForm({
  companyId, initial, categories: cats, brands: brs, suppliers, canWrite,
}: {
  companyId: string;
  initial?: ProductFormValue;
  categories: Opt[];
  brands: Opt[];
  suppliers: Opt[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const isNew = !initial?.id;
  const [f, setF] = useState<ProductFormValue>(
    initial ?? {
      name: "", barcode: "", sku: "", category_id: "", brand_id: "", supplier_id: "", unit: "un",
      cost_price: "", sale_price: "", min_stock: "0", location: "", image_url: "", track_expiry: true, active: true,
    },
  );
  const [categories, setCategories] = useState(cats);
  const [brands, setBrands] = useState(brs);
  const [withInitial, setWithInitial] = useState(false);
  const [ini, setIni] = useState({ quantity: "", unit_cost: "", lot_code: "", manufactured_at: "", expires_at: "" });
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof ProductFormValue>(k: K, v: ProductFormValue[K]) => setF((s) => ({ ...s, [k]: v }));

  const { run, pending } = useAction(saveProduct, {
    onSuccess: (d) => {
      if (isNew && d?.id) router.push(`/produtos/${d.id}`);
      else router.refresh();
    },
  });

  const cost = Number(withInitial && ini.unit_cost ? ini.unit_cost : f.cost_price) || 0;
  const price = Number(f.sale_price) || 0;
  const margin = price > 0 ? ((price - cost) / price) * 100 : null;
  const markup = cost > 0 ? ((price - cost) / cost) * 100 : null;

  async function addOption(kind: "categories" | "brands") {
    const name = prompt(kind === "categories" ? "Nome da nova categoria" : "Nome da nova marca");
    if (!name) return;
    const r = await quickCreate(kind, name);
    if (!r.ok) return toast.error(r.error);
    if (kind === "categories") { setCategories((c) => [...c, r.data!]); set("category_id", r.data!.id); }
    else { setBrands((b) => [...b, r.data!]); set("brand_id", r.data!.id); }
  }

  async function upload(file: File) {
    if (file.size > 2 * 1024 * 1024) return toast.error("Imagem maior que 2 MB.");
    setUploading(true);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    const path = `${companyId}/${crypto.randomUUID()}.${ext}`;
    const supabase = getBrowserClient();
    const { error } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type });
    setUploading(false);
    if (error) return toast.error(`Falha no upload: ${error.message}`);
    set("image_url", supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload: ProductInput = {
      ...f,
      id: f.id,
      cost_price: withInitial && ini.unit_cost ? ini.unit_cost : f.cost_price || 0,
      sale_price: f.sale_price,
      min_stock: f.min_stock || 0,
      initial: isNew && withInitial ? ini : undefined,
    } as ProductInput;
    run(payload);
  }

  const disabled = !canWrite;
  return (
    <form onSubmit={submit} className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Dados do produto" />
        <fieldset disabled={disabled} className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Nome" required className="sm:col-span-2"><Input required value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Código de barras (EAN)" hint="Use o leitor: o código é digitado automaticamente.">
            <Input value={f.barcode} onChange={(e) => set("barcode", e.target.value.trim())} inputMode="numeric" />
          </Field>
          <Field label="SKU / código interno"><Input value={f.sku} onChange={(e) => set("sku", e.target.value)} /></Field>
          <Field label="Categoria">
            <div className="flex gap-2">
              <Select value={f.category_id} onChange={(e) => set("category_id", e.target.value)}>
                <option value="">Sem categoria</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Button type="button" variant="secondary" onClick={() => addOption("categories")} aria-label="Nova categoria"><Plus className="size-4" /></Button>
            </div>
          </Field>
          <Field label="Marca">
            <div className="flex gap-2">
              <Select value={f.brand_id} onChange={(e) => set("brand_id", e.target.value)}>
                <option value="">Sem marca</option>
                {brands.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Button type="button" variant="secondary" onClick={() => addOption("brands")} aria-label="Nova marca"><Plus className="size-4" /></Button>
            </div>
          </Field>
          <Field label="Fornecedor principal">
            <Select value={f.supplier_id} onChange={(e) => set("supplier_id", e.target.value)}>
              <option value="">—</option>
              {suppliers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Unidade de venda">
            <Select value={f.unit} onChange={(e) => set("unit", e.target.value)}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </Field>
          <Field label="Localização no mercado" hint="Ex.: Corredor 3, prateleira B"><Input value={f.location} onChange={(e) => set("location", e.target.value)} /></Field>
          <Field label="Estoque mínimo" hint="Abaixo disso o sistema alerta e sugere reposição.">
            <Input type="number" min="0" step="any" value={f.min_stock} onChange={(e) => set("min_stock", e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.track_expiry} onChange={(e) => set("track_expiry", e.target.checked)} className="size-4 rounded accent-brand-600" />
            Controlar validade por lote (obrigatório informar validade nas entradas)
          </label>
          {!isNew && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} className="size-4 rounded accent-brand-600" />
              Produto ativo (inativos não aparecem no PDV)
            </label>
          )}
        </fieldset>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader title="Foto" />
          <div className="p-5">
            <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 text-gray-400 hover:border-brand-300 ${disabled ? "pointer-events-none" : ""}`}>
              {uploading ? <Loader2 className="size-6 animate-spin" /> : f.image_url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={f.image_url} alt="Foto do produto" className="h-full w-full object-cover" />
                : <><ImagePlus className="size-6" /><span className="mt-1 text-xs">JPG, PNG ou WEBP até 2 MB</span></>}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            {f.image_url && !disabled && <button type="button" onClick={() => set("image_url", "")} className="mt-2 text-xs text-red-600">Remover foto</button>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Preço e margem" />
          <fieldset disabled={disabled} className="space-y-4 p-5">
            {isNew ? (
              <Field label="Preço de compra (custo)" hint="Depois do cadastro, o custo médio é recalculado a cada entrada.">
                <Input type="number" min="0" step="0.0001" value={f.cost_price} onChange={(e) => set("cost_price", e.target.value)} disabled={withInitial} />
              </Field>
            ) : (
              <Field label="Custo médio atual" hint="Calculado automaticamente pelas entradas de lotes.">
                <Input value={fmt(f.cost_price)} disabled />
              </Field>
            )}
            <Field label="Preço de venda" required>
              <Input type="number" min="0" step="0.01" required value={f.sale_price} onChange={(e) => set("sale_price", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-gray-50 p-3 text-xs">
              <div><p className="text-gray-500">Margem</p><p className={`text-base font-semibold tabular ${margin !== null && margin < 0 ? "text-red-600" : ""}`}>{margin === null ? "—" : `${margin.toFixed(1)}%`}</p></div>
              <div><p className="text-gray-500">Markup</p><p className="text-base font-semibold tabular">{markup === null ? "—" : `${markup.toFixed(1)}%`}</p></div>
            </div>
            {margin !== null && margin < 0 && <p className="text-xs text-red-600">Atenção: preço de venda abaixo do custo.</p>}
          </fieldset>
        </Card>
      </div>

      {isNew && canWrite && (
        <Card className="lg:col-span-2">
          <CardHeader title="Estoque inicial (opcional)" description="Cria o primeiro lote com quantidade, lote e validade."
            action={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={withInitial} onChange={(e) => setWithInitial(e.target.checked)} className="size-4 accent-brand-600" />Informar agora</label>} />
          {withInitial && (
            <div className="grid gap-4 p-5 sm:grid-cols-3">
              <Field label="Quantidade" required><Input type="number" min="0" step="any" required value={ini.quantity} onChange={(e) => setIni({ ...ini, quantity: e.target.value })} /></Field>
              <Field label="Custo unitário" required><Input type="number" min="0" step="0.0001" required value={ini.unit_cost} onChange={(e) => setIni({ ...ini, unit_cost: e.target.value })} /></Field>
              <Field label="Lote"><Input value={ini.lot_code} onChange={(e) => setIni({ ...ini, lot_code: e.target.value })} /></Field>
              <Field label="Data de fabricação"><Input type="date" value={ini.manufactured_at} onChange={(e) => setIni({ ...ini, manufactured_at: e.target.value })} /></Field>
              <Field label="Data de validade" required={f.track_expiry}><Input type="date" required={f.track_expiry} value={ini.expires_at} onChange={(e) => setIni({ ...ini, expires_at: e.target.value })} /></Field>
            </div>
          )}
        </Card>
      )}

      {canWrite && (
        <div className="flex justify-end gap-2 lg:col-span-3">
          <Button type="button" variant="secondary" onClick={() => router.back()}>Cancelar</Button>
          <Button type="submit" loading={pending}>{isNew ? "Cadastrar produto" : "Salvar alterações"}</Button>
        </div>
      )}
    </form>
  );
}
