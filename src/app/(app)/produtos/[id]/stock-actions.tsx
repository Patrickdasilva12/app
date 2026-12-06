"use client";
import { useState } from "react";
import { ClipboardCheck, PackagePlus, Trash2 } from "lucide-react";
import { countBatch, receiveStock, writeOffBatch } from "@/lib/actions/products";
import { qty } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useAction } from "@/components/ui/use-action";

export function ReceiveButton({
  productId, trackExpiry, suppliers, defaultSupplier, lastCost,
}: {
  productId: string; trackExpiry: boolean; suppliers: { id: string; name: string }[]; defaultSupplier?: string | null; lastCost: number;
}) {
  const [open, setOpen] = useState(false);
  const empty = { quantity: "", unit_cost: lastCost ? String(lastCost) : "", lot_code: "", manufactured_at: "", expires_at: "", supplier_id: defaultSupplier ?? "", reason: "" };
  const [f, setF] = useState(empty);
  const { run, pending } = useAction(receiveStock, { onSuccess: () => { setOpen(false); setF(empty); } });
  return (
    <>
      <Button onClick={() => setOpen(true)}><PackagePlus className="size-4" /> Entrada de mercadoria</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Entrada de mercadoria" description="Cria um novo lote e soma ao estoque, registrando a movimentação.">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run({ product_id: productId, ...f }); }}>
          <Field label="Quantidade" required><Input type="number" min="0" step="any" required autoFocus value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
          <Field label="Custo unitário" required><Input type="number" min="0" step="0.0001" required value={f.unit_cost} onChange={(e) => setF({ ...f, unit_cost: e.target.value })} /></Field>
          <Field label="Lote"><Input value={f.lot_code} onChange={(e) => setF({ ...f, lot_code: e.target.value })} /></Field>
          <Field label="Fornecedor">
            <Select value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}>
              <option value="">—</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Fabricação"><Input type="date" value={f.manufactured_at} onChange={(e) => setF({ ...f, manufactured_at: e.target.value })} /></Field>
          <Field label="Validade" required={trackExpiry}><Input type="date" required={trackExpiry} value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} /></Field>
          <Field label="Observação (nota fiscal, etc.)" className="sm:col-span-2"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={pending}>Registrar entrada</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function BatchActions({
  batch, productId, unit, canAdjust, canDiscard, expired,
}: {
  batch: { id: string; lot_code: string | null; quantity_current: number };
  productId: string; unit: string; canAdjust: boolean; canDiscard: boolean; expired: boolean;
}) {
  const [mode, setMode] = useState<null | "count" | "writeoff">(null);
  const [counted, setCounted] = useState(String(batch.quantity_current));
  const [reason, setReason] = useState("");
  const [woQty, setWoQty] = useState("");
  const [woType, setWoType] = useState<"loss_expiry" | "loss_damage" | "return_supplier">(expired ? "loss_expiry" : "loss_damage");
  const close = () => { setMode(null); setReason(""); };
  const count = useAction(countBatch, { onSuccess: close });
  const wo = useAction(writeOffBatch, { onSuccess: close });
  const label = `lote ${batch.lot_code ?? "s/n"}`;
  return (
    <div className="flex justify-end gap-1">
      {canAdjust && <Button size="sm" variant="ghost" onClick={() => setMode("count")} title="Inventário"><ClipboardCheck className="size-3.5" />Contar</Button>}
      {canDiscard && Number(batch.quantity_current) > 0 && (
        <Button size="sm" variant={expired ? "danger" : "ghost"} onClick={() => setMode("writeoff")}><Trash2 className="size-3.5" />Baixa</Button>
      )}
      <Modal open={mode === "count"} onClose={close} title={`Inventário — ${label}`} description={`Saldo no sistema: ${qty(batch.quantity_current)} ${unit}. Informe a quantidade contada fisicamente.`} size="sm">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); count.run({ batch_id: batch.id, product_id: productId, counted: Number(counted), reason }); }}>
          <Field label="Quantidade contada" required><Input type="number" min="0" step="any" required value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
          <Field label="Motivo" required><Input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: inventário mensal" /></Field>
          <p className="text-xs text-gray-500">Diferenças geram movimentação de ajuste e alerta de divergência.</p>
          <Button type="submit" className="w-full" loading={count.pending}>Registrar contagem</Button>
        </form>
      </Modal>
      <Modal open={mode === "writeoff"} onClose={close} title={`Baixa de estoque — ${label}`} description={`Saldo do lote: ${qty(batch.quantity_current)} ${unit}.`} size="sm">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); wo.run({ batch_id: batch.id, product_id: productId, quantity: woQty ? Number(woQty) : null, type: woType, reason }); }}>
          <Field label="Tipo">
            <Select value={woType} onChange={(e) => setWoType(e.target.value as typeof woType)}>
              <option value="loss_expiry">Perda por vencimento</option>
              <option value="loss_damage">Perda por avaria/quebra</option>
              <option value="return_supplier">Devolução ao fornecedor</option>
            </Select>
          </Field>
          <Field label="Quantidade" hint="Deixe em branco para baixar o lote inteiro."><Input type="number" min="0" step="any" value={woQty} onChange={(e) => setWoQty(e.target.value)} /></Field>
          <Field label="Motivo" required><Input required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" variant="danger" className="w-full" loading={wo.pending}>Confirmar baixa</Button>
        </form>
      </Modal>
    </div>
  );
}
