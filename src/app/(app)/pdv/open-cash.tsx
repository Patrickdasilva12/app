"use client";
import { useState } from "react";
import { Store } from "lucide-react";
import { openCash } from "@/lib/actions/pos";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

export function OpenCash({ registers }: { registers: { id: string; name: string }[] }) {
  const [register, setRegister] = useState(registers[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const { run, pending } = useAction(openCash);
  return (
    <Card className="mx-auto mt-8 max-w-md p-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="rounded-xl bg-brand-50 p-2.5 text-brand-600"><Store className="size-5" /></div>
        <div>
          <h1 className="font-semibold">Abrir caixa</h1>
          <p className="text-sm text-gray-500">Informe o fundo de troco para iniciar as vendas.</p>
        </div>
      </div>
      {registers.length === 0 ? <p className="text-sm text-gray-600">Nenhum caixa cadastrado. Peça ao administrador para criar um em Configurações.</p> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run({ register_id: register, opening_amount: Number(amount || 0) }); }}>
          <Field label="Terminal">
            <Select value={register} onChange={(e) => setRegister(e.target.value)}>
              {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          <Field label="Fundo de troco (R$)"><Input type="number" min="0" step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" /></Field>
          <Button type="submit" size="lg" className="w-full" loading={pending}>Abrir caixa</Button>
        </form>
      )}
    </Card>
  );
}
