"use client";
import { useState } from "react";
import { MailCheck } from "lucide-react";
import { signUp } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

function maskCnpj(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function SignUpForm() {
  const [f, setF] = useState({ name: "", email: "", password: "", companyName: "", cnpj: "", invited: false });
  const [done, setDone] = useState(false);
  const { run, pending } = useAction(signUp, { onSuccess: () => setDone(true) });

  if (done)
    return (
      <div className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-800">
        <MailCheck className="mb-2 size-6" />
        <p className="font-medium">Falta só confirmar seu e-mail.</p>
        <p className="mt-1">Enviamos um link para <b>{f.email}</b>. Ao clicar nele você entra direto no sistema
          {f.invited ? "." : <> com o mercado <b>{f.companyName}</b> já criado.</>}</p>
      </div>
    );

  return (
    <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); run(f); }}>
      {!f.invited && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome do mercado" required className="sm:col-span-2">
            <Input required value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} placeholder="Ex.: Mercado Bom Preço" />
          </Field>
          <Field label="CNPJ" hint="Opcional." className="sm:col-span-2">
            <Input value={f.cnpj} inputMode="numeric" placeholder="00.000.000/0000-00" onChange={(e) => setF({ ...f, cnpj: maskCnpj(e.target.value) })} />
          </Field>
        </div>
      )}
      <Field label="Seu nome" required><Input required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="E-mail" required><Input type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Senha" required hint="Mínimo de 8 caracteres.">
        <Input type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm text-gray-600">
        <input type="checkbox" className="accent-brand-600" checked={f.invited} onChange={(e) => setF({ ...f, invited: e.target.checked })} />
        Fui convidado por um mercado (não quero cadastrar um novo)
      </label>
      <Button type="submit" className="w-full" size="lg" loading={pending}>{f.invited ? "Criar conta" : "Criar conta e mercado"}</Button>
      {f.invited && <p className="text-xs text-gray-500">Use o mesmo e-mail do convite: o acesso é liberado automaticamente.</p>}
    </form>
  );
}
