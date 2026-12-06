"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { createRegister, saveSettings, setAuthorizationPin, updateRegister } from "@/lib/actions/settings";
import { TIMEZONES } from "@/lib/timezones";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

type Settings = {
  timezone: string; expiry_warning_days: number; expiry_critical_days: number;
  cashier_max_discount_pct: number; replenishment_cover_days: number;
};

export function SettingsForm({ initial }: { initial: Settings }) {
  const [f, setF] = useState(initial);
  const { run, pending } = useAction(saveSettings);
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === "" ? "" : Number(e.target.value) });
  return (
    <form className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5" onSubmit={(e) => { e.preventDefault(); run({ ...f, timezone: f.timezone as never }); }}>
      <Field label="Fuso horário" hint="Define o que é “hoje” nos relatórios.">
        <Select value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
          {TIMEZONES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </Select>
      </Field>
      <Field label="Validade: atenção (dias)" hint="Lotes a vencer nesse prazo ficam amarelos."><Input type="number" min={1} max={365} required value={f.expiry_warning_days} onChange={num("expiry_warning_days")} /></Field>
      <Field label="Validade: crítico (dias)" hint="Abaixo disso, vermelho e alerta crítico."><Input type="number" min={0} max={365} required value={f.expiry_critical_days} onChange={num("expiry_critical_days")} /></Field>
      <Field label="Desconto máx. do operador (%)" hint="Acima disso o PDV exige supervisor."><Input type="number" min={0} max={100} step="0.5" required value={f.cashier_max_discount_pct} onChange={num("cashier_max_discount_pct")} /></Field>
      <Field label="Cobertura de estoque (dias)" hint="Base das sugestões de compra."><Input type="number" min={1} max={180} required value={f.replenishment_cover_days} onChange={num("replenishment_cover_days")} /></Field>
      <div className="sm:col-span-2 lg:col-span-5 flex justify-end"><Button type="submit" loading={pending}>Salvar configurações</Button></div>
    </form>
  );
}

export function PinForm() {
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const { run, pending } = useAction(setAuthorizationPin, { onSuccess: () => { setPin(""); setConfirm(""); } });
  return (
    <form className="grid items-end gap-3 p-5 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); run({ pin, confirm }); }}>
      <Field label="Novo PIN (4 a 8 dígitos)"><Input type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{4,8}" required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></Field>
      <Field label="Confirmar PIN"><Input type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{4,8}" required value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))} /></Field>
      <Button type="submit" loading={pending}>Salvar PIN</Button>
    </form>
  );
}

type Register = { id: string; name: string; active: boolean };

function RegisterRow({ r }: { r: Register }) {
  const [name, setName] = useState(r.name);
  const { run, pending } = useAction(updateRegister);
  return (
    <li className="flex items-center gap-2 px-5 py-2.5">
      <Input className="h-8 flex-1" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do caixa" />
      {name.trim() !== r.name && <Button size="sm" loading={pending} onClick={() => run({ id: r.id, name, active: r.active })}>Salvar</Button>}
      <Button size="sm" variant="secondary" loading={pending} onClick={() => run({ id: r.id, name: r.name, active: !r.active })}>{r.active ? "Desativar" : "Ativar"}</Button>
      {!r.active && <span className="text-xs text-gray-400">inativo</span>}
    </li>
  );
}

export function RegistersManager({ registers }: { registers: Register[] }) {
  const [name, setName] = useState("");
  const { run, pending } = useAction(createRegister, { onSuccess: () => setName("") });
  return (
    <div>
      <ul className="divide-y divide-gray-100">{registers.map((r) => <RegisterRow key={r.id} r={r} />)}</ul>
      <form className="flex gap-2 border-t border-gray-100 px-5 py-3" onSubmit={(e) => { e.preventDefault(); run(name); }}>
        <Input className="h-8 flex-1" placeholder="Novo caixa (ex.: Caixa 02)" required value={name} onChange={(e) => setName(e.target.value)} />
        <Button size="sm" type="submit" loading={pending}><Plus className="size-3.5" />Adicionar</Button>
      </form>
    </div>
  );
}
