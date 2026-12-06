"use client";
import { useMemo, useState } from "react";
import { Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createPurchaseOrder } from "@/lib/actions/suppliers";
import { money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

type P = { id: string; name: string; unit: string; cost_price: number; supplier_id: string | null };
type Item = { product_id: string; quantity: string; unit_cost: string };

export function PoForm({
  suppliers, products, suggestions, defaultSupplier,
}: {
  suppliers: { id: string; name: string }[];
  products: P[];
  suggestions: { product_id: string; supplier_id: string | null; qty: number }[];
  defaultSupplier: string;
}) {
  const [supplier, setSupplier] = useState(defaultSupplier);
  const [expected, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [pick, setPick] = useState("");
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const { run, pending } = useAction(createPurchaseOrder);
  const total = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unit_cost || 0), 0);

  function add(id: string, quantity = "1") {
    const p = byId.get(id);
    if (!p || items.some((i) => i.product_id === id)) return;
    setItems((s) => [...s, { product_id: id, quantity, unit_cost: String(p.cost_price || "") }]);
  }

  function fillSuggestions() {
    if (!supplier) return toast.error("Escolha o fornecedor primeiro.");
    const list = suggestions.filter((s) => s.supplier_id === supplier && s.qty > 0);
    if (!list.length) return toast.info("Nenhuma reposição sugerida para os produtos deste fornecedor.");
    list.forEach((s) => add(s.product_id, String(s.qty)));
    toast.success(`${list.length} itens sugeridos adicionados.`);
  }

  const sorted = supplier ? [...products].sort((a, b) => Number(b.supplier_id === supplier) - Number(a.supplier_id === supplier)) : products;

  return (
    <form className="grid gap-4 lg:grid-cols-3" onSubmit={(e) => {
      e.preventDefault();
      run({ supplier_id: supplier, expected_at: expected, notes, items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, unit_cost: i.unit_cost })) });
    }}>
      <Card className="lg:col-span-2">
        <CardHeader title="Itens" action={<Button type="button" size="sm" variant="secondary" onClick={fillSuggestions}><Sparkles className="size-3.5" />Preencher com sugestões</Button>} />
        <div className="flex gap-2 border-b border-gray-100 p-3">
          <Select value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Selecione um produto…</option>
            {sorted.map((p) => <option key={p.id} value={p.id}>{p.name}{p.supplier_id === supplier ? " ★" : ""}</option>)}
          </Select>
          <Button type="button" variant="secondary" onClick={() => { add(pick); setPick(""); }} disabled={!pick}>Adicionar</Button>
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-gray-500"><tr><th className="px-4 py-2">Produto</th><th className="px-2 py-2">Qtd.</th><th className="px-2 py-2">Custo unit.</th><th className="px-2 py-2 text-right">Subtotal</th><th /></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {items.map((i, k) => {
              const p = byId.get(i.product_id)!;
              return (
                <tr key={i.product_id}>
                  <td className="px-4 py-2">{p.name} <span className="text-xs text-gray-500">({p.unit})</span></td>
                  <td className="px-2 py-2"><Input type="number" min="0" step="any" required className="w-24" value={i.quantity} onChange={(e) => setItems((s) => s.map((x, j) => j === k ? { ...x, quantity: e.target.value } : x))} /></td>
                  <td className="px-2 py-2"><Input type="number" min="0" step="0.0001" required className="w-28" value={i.unit_cost} onChange={(e) => setItems((s) => s.map((x, j) => j === k ? { ...x, unit_cost: e.target.value } : x))} /></td>
                  <td className="px-2 py-2 text-right tabular">{money(Number(i.quantity || 0) * Number(i.unit_cost || 0))}</td>
                  <td className="px-3"><button type="button" onClick={() => setItems((s) => s.filter((_, j) => j !== k))} className="text-gray-400 hover:text-red-600" aria-label="Remover"><Trash2 className="size-4" /></button></td>
                </tr>
              );
            })}
            {!items.length && <tr><td colSpan={5} className="py-10 text-center text-sm text-gray-500">Nenhum item adicionado.</td></tr>}
          </tbody>
        </table>
      </Card>
      <Card className="h-fit">
        <CardHeader title="Pedido" />
        <div className="space-y-4 p-5">
          <Field label="Fornecedor" required>
            <Select required value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">Selecione…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Entrega prevista"><Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
          <Field label="Observações"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <div className="flex items-end justify-between border-t border-gray-100 pt-3"><span className="text-sm text-gray-500">Total</span><span className="text-xl font-semibold tabular">{money(total)}</span></div>
          <Button type="submit" className="w-full" loading={pending} disabled={!items.length || !supplier}>Criar pedido</Button>
        </div>
      </Card>
    </form>
  );
}
