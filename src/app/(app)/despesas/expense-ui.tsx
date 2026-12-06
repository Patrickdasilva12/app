"use client";
import { useState } from "react";
import { Check, Trash2, Undo2 } from "lucide-react";
import { createExpense, deleteExpense, markExpensePaid } from "@/lib/actions/expenses";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

const CATEGORIES = ["Aluguel", "Energia", "Água", "Folha de pagamento", "Impostos", "Manutenção", "Marketing", "Sistemas", "Geral"];

export function ExpenseForm() {
  const blank = { description: "", category: "Geral", amount: "", due_date: new Date().toISOString().slice(0, 10), paid: false };
  const [f, setF] = useState(blank);
  const { run, pending } = useAction(createExpense, { onSuccess: () => setF(blank) });
  return (
    <Card className="p-4">
      <form className="grid items-end gap-3 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); run({ description: f.description, category: f.category, amount: f.amount, due_date: f.due_date, paid_at: f.paid ? f.due_date : "" }); }}>
        <Field label="Descrição" className="sm:col-span-2"><Input required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Categoria"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Valor"><Input type="number" min="0.01" step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Vencimento"><Input type="date" required value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="accent-brand-600" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} />Pago</label>
          <Button type="submit" loading={pending}>Adicionar</Button>
        </div>
      </form>
    </Card>
  );
}

export function ExpenseRowActions({ id, paid }: { id: string; paid: boolean }) {
  const pay = useAction(markExpensePaid);
  const del = useAction(deleteExpense);
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="ghost" loading={pay.pending} onClick={() => pay.run(id, !paid)}>{paid ? <><Undo2 className="size-3.5" />Reabrir</> : <><Check className="size-3.5" />Pagar</>}</Button>
      <Button size="sm" variant="ghost" className="text-red-600" loading={del.pending} onClick={() => confirm("Excluir despesa?") && del.run(id)}><Trash2 className="size-3.5" /></Button>
    </div>
  );
}
