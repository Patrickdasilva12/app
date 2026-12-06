"use client";
import { useState } from "react";
import { PackageCheck, Send, XCircle } from "lucide-react";
import { receiveStock } from "@/lib/actions/products";
import { setPurchaseOrderStatus } from "@/lib/actions/suppliers";
import { qty as fmtQty } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useAction } from "@/components/ui/use-action";

export function PoActions({ poId, status }: { poId: string; status: string }) {
  const { run, pending } = useAction(setPurchaseOrderStatus);
  return (
    <>
      {status === "draft" && <Button variant="secondary" loading={pending} onClick={() => run(poId, "sent")}><Send className="size-4" />Marcar como enviado</Button>}
      <Button variant="secondary" className="text-red-600" loading={pending} onClick={() => confirm("Cancelar este pedido?") && run(poId, "cancelled")}><XCircle className="size-4" />Cancelar</Button>
    </>
  );
}

export function ReceiveItemButton({
  item, supplierId,
}: {
  item: { id: string; product_id: string; name: string; unit: string; pending: number; unit_cost: number; track_expiry: boolean };
  supplierId: string;
}) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ quantity: String(item.pending), unit_cost: String(item.unit_cost), lot_code: "", manufactured_at: "", expires_at: "" });
  const { run, pending } = useAction(receiveStock, { onSuccess: () => setOpen(false) });
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><PackageCheck className="size-3.5" />Receber</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Receber ${item.name}`} description={`Pendente: ${fmtQty(item.pending)} ${item.unit}`}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run({ product_id: item.product_id, po_item_id: item.id, supplier_id: supplierId, ...f, reason: "Recebimento de pedido" }); }}>
          <Field label="Quantidade recebida" required><Input type="number" min="0" step="any" required value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
          <Field label="Custo unitário" required><Input type="number" min="0" step="0.0001" required value={f.unit_cost} onChange={(e) => setF({ ...f, unit_cost: e.target.value })} /></Field>
          <Field label="Lote"><Input value={f.lot_code} onChange={(e) => setF({ ...f, lot_code: e.target.value })} /></Field>
          <Field label="Fabricação"><Input type="date" value={f.manufactured_at} onChange={(e) => setF({ ...f, manufactured_at: e.target.value })} /></Field>
          <Field label="Validade" required={item.track_expiry}><Input type="date" required={item.track_expiry} value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} /></Field>
          <div className="flex items-end justify-end sm:col-span-2"><Button type="submit" loading={pending}>Confirmar recebimento</Button></div>
        </form>
      </Modal>
    </>
  );
}
