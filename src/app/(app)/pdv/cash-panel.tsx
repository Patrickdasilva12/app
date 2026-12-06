"use client";
import { useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Lock } from "lucide-react";
import { cashMovement, closeCash, sessionSummary, type SessionSummary } from "@/lib/actions/pos";
import { money, PAYMENT_LABEL } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useAction } from "@/components/ui/use-action";

export function CashPanel({ sessionId }: { sessionId: string }) {
  const [mode, setMode] = useState<null | "sangria" | "suprimento" | "fechar">(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [closed, setClosed] = useState<SessionSummary | null>(null);
  const close = () => { setMode(null); setAmount(""); setReason(""); };

  const mov = useAction(cashMovement, { onSuccess: close });
  const load = useAction(sessionSummary, { onSuccess: (d) => setSummary(d ?? null) });
  const fin = useAction(closeCash, { onSuccess: (d) => { setClosed(d ?? null); } });

  return (
    <div className="flex gap-2">
      <Button size="sm" variant="secondary" onClick={() => setMode("sangria")}><ArrowUpFromLine className="size-3.5" />Sangria</Button>
      <Button size="sm" variant="secondary" onClick={() => setMode("suprimento")}><ArrowDownToLine className="size-3.5" />Suprimento</Button>
      <Button size="sm" variant="secondary" onClick={() => { setMode("fechar"); setClosed(null); load.run(sessionId); }}><Lock className="size-3.5" />Fechar caixa</Button>

      <Modal open={mode === "sangria" || mode === "suprimento"} onClose={close} size="sm"
        title={mode === "sangria" ? "Sangria (retirada de dinheiro)" : "Suprimento (entrada de dinheiro)"}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); mov.run({ session_id: sessionId, type: mode as "sangria" | "suprimento", amount: Number(amount), reason }); }}>
          <Field label="Valor (R$)" required><Input type="number" min="0.01" step="0.01" required autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Motivo"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={mode === "sangria" ? "Ex.: depósito no cofre" : "Ex.: reforço de troco"} /></Field>
          <Button type="submit" className="w-full" loading={mov.pending}>Registrar</Button>
        </form>
      </Modal>

      <Modal open={mode === "fechar"} onClose={close} title="Fechamento de caixa" size="sm"
        description="Conte o dinheiro na gaveta e informe o valor. O sistema calcula a diferença.">
        {closed ? (
          <div className="space-y-3 text-sm">
            <Line label="Esperado em dinheiro" value={money(closed.session.expected_amount)} />
            <Line label="Contado" value={money(closed.session.counted_amount)} />
            <Line label="Diferença" value={money(closed.session.difference)}
              className={Number(closed.session.difference) === 0 ? "font-semibold text-emerald-700" : "font-semibold text-red-600"} />
            <Line label="Vendas" value={`${closed.sales_count} · ${money(closed.sales_total)}`} />
            <Button className="w-full" onClick={() => window.location.reload()}>Concluir</Button>
          </div>
        ) : summary ? (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); fin.run({ session_id: sessionId, counted: Number(amount || 0), notes: reason }); }}>
            <div className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm">
              <Line label="Fundo de troco" value={money(summary.session.opening_amount)} />
              {Object.entries(summary.by_method).map(([m, v]) => <Line key={m} label={`Vendas ${PAYMENT_LABEL[m]}`} value={money(v)} />)}
              <Line label="Troco devolvido" value={`− ${money(summary.change_total)}`} />
              <Line label="Suprimentos" value={money(summary.suprimentos)} />
              <Line label="Sangrias" value={`− ${money(summary.sangrias)}`} />
              <Line label="Vendas / canceladas" value={`${summary.sales_count} / ${summary.cancelled_count}`} />
            </div>
            <Field label="Dinheiro contado na gaveta (R$)" required>
              <Input type="number" min="0" step="0.01" required autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Observações"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Button type="submit" variant="danger" className="w-full" loading={fin.pending}>Fechar caixa</Button>
          </form>
        ) : <p className="py-6 text-center text-sm text-gray-500">Carregando resumo…</p>}
      </Modal>
    </div>
  );
}

function Line({ label, value, className }: { label: string; value: string; className?: string }) {
  return <div className={`flex justify-between ${className ?? ""}`}><span className="text-gray-500">{label}</span><span className="tabular">{value}</span></div>;
}
