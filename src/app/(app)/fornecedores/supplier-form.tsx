"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { saveSupplier } from "@/lib/actions/suppliers";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useAction } from "@/components/ui/use-action";

export type SupplierValue = {
  id?: string; name: string; cnpj: string; phone: string; email: string; address: string;
  payment_terms_days: string; notes: string; active: boolean;
};

export function SupplierFormButton({ initial }: { initial?: SupplierValue }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const blank: SupplierValue = { name: "", cnpj: "", phone: "", email: "", address: "", payment_terms_days: "0", notes: "", active: true };
  const [f, setF] = useState<SupplierValue>(initial ?? blank);
  const { run, pending } = useAction(saveSupplier, {
    onSuccess: (d) => { setOpen(false); if (!initial && d?.id) router.push(`/fornecedores/${d.id}`); },
  });
  const set = (k: keyof SupplierValue, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  return (
    <>
      {initial ? <Button variant="secondary" onClick={() => setOpen(true)}><Pencil className="size-4" />Editar</Button>
        : <Button onClick={() => setOpen(true)}><Plus className="size-4" />Novo fornecedor</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={initial ? "Editar fornecedor" : "Novo fornecedor"} size="lg">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(f); }}>
          <Field label="Razão social / nome" required className="sm:col-span-2"><Input required value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="CNPJ"><Input value={f.cnpj} onChange={(e) => set("cnpj", e.target.value)} inputMode="numeric" placeholder="00.000.000/0000-00" /></Field>
          <Field label="Prazo de pagamento (dias)"><Input type="number" min="0" max="365" value={f.payment_terms_days} onChange={(e) => set("payment_terms_days", e.target.value)} /></Field>
          <Field label="Telefone"><Input value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
          <Field label="Endereço" className="sm:col-span-2"><Input value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
          <Field label="Observações / condições negociadas" className="sm:col-span-2"><Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
          {initial && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={f.active} onChange={(e) => set("active", e.target.checked)} />Ativo</label>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={pending}>Salvar</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
