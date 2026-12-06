"use client";
import { useState } from "react";
import { Eye, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cancelSale, getSaleDetail, type SaleDetail } from "@/lib/actions/pos";
import { money, qty, PAYMENT_LABEL, dateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { AuthorizeModal } from "@/components/pos/authorize-modal";

export function SaleRowActions({ saleId, number, cancellable }: { saleId: string; number: number; cancellable: boolean }) {
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);

  async function open() {
    const r = await getSaleDetail(saleId);
    if (!r.ok) return toast.error(r.error);
    setDetail(r.data!);
  }

  async function doCancel(auth?: { email: string; pin: string }) {
    setPending(true);
    const r = await cancelSale({ sale_id: saleId, reason, authorizer_email: auth?.email, authorizer_pin: auth?.pin });
    setPending(false);
    if (!r.ok) {
      if (r.code === "AUTH_REQUIRED" || r.code === "AUTH_INVALID") {
        if (r.code === "AUTH_INVALID") toast.error(r.error);
        setCancelOpen(false);
        setAuthOpen(true);
        return;
      }
      return toast.error(r.error);
    }
    toast.success(r.message);
    setAuthOpen(false);
    setCancelOpen(false);
  }

  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="ghost" onClick={open}><Eye className="size-3.5" />Detalhes</Button>
      {cancellable && <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setCancelOpen(true)}><XCircle className="size-3.5" />Cancelar</Button>}

      <Modal open={!!detail} onClose={() => setDetail(null)} title={`Venda nº ${number}`} description={detail ? dateTime(detail.created_at) : ""}>
        {detail && (
          <div className="space-y-3 text-sm">
            <table className="w-full">
              <tbody className="divide-y divide-gray-100">
                {detail.items.map((i, k) => (
                  <tr key={k}><td className="py-1.5">{i.product_name}<p className="text-xs text-gray-500">{qty(i.quantity)} x {money(i.unit_price)}{Number(i.discount) > 0 ? ` · desc. ${money(i.discount)}` : ""}</p></td><td className="text-right tabular">{money(i.total)}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1 rounded-lg bg-gray-50 p-3">
              <p className="flex justify-between"><span>Subtotal</span><span className="tabular">{money(detail.subtotal)}</span></p>
              <p className="flex justify-between"><span>Descontos</span><span className="tabular">− {money(detail.discount)}</span></p>
              <p className="flex justify-between font-semibold"><span>Total</span><span className="tabular">{money(detail.total)}</span></p>
              {detail.payments.map((p, k) => <p key={k} className="flex justify-between text-gray-600"><span>{PAYMENT_LABEL[p.method]}</span><span className="tabular">{money(p.amount)}</span></p>)}
              {Number(detail.change_amount) > 0 && <p className="flex justify-between text-gray-600"><span>Troco</span><span className="tabular">{money(detail.change_amount)}</span></p>}
            </div>
            {detail.status === "cancelled" && <p className="rounded-lg bg-red-50 p-3 text-red-700">Cancelada. Motivo: {detail.cancel_reason}</p>}
          </div>
        )}
      </Modal>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title={`Cancelar venda nº ${number}`} size="sm"
        description="O estoque volta exatamente para os lotes de onde saiu. A operação fica registrada na auditoria.">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); doCancel(); }}>
          <Field label="Motivo" required><Input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
          <Button type="submit" variant="danger" className="w-full" loading={pending}>Cancelar venda</Button>
        </form>
      </Modal>
      <AuthorizeModal open={authOpen} onClose={() => setAuthOpen(false)} pending={pending}
        reason="Cancelamentos exigem autorização de um gerente, administrador ou proprietário."
        onConfirm={(email, pin) => doCancel({ email, pin })} />
    </div>
  );
}
