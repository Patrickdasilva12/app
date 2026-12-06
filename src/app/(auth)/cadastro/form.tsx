"use client";
import { useState } from "react";
import { signUp } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

export function SignUpForm() {
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [done, setDone] = useState(false);
  const { run, pending } = useAction(signUp, { onSuccess: () => setDone(true) });
  if (done)
    return (
      <div className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        Enviamos um link de confirmação para <b>{f.email}</b>. Após confirmar, faça login.
      </div>
    );
  return (
    <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); run(f); }}>
      <Field label="Seu nome"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="E-mail"><Input type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Senha" hint="Mínimo de 8 caracteres.">
        <Input type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      <Button type="submit" className="w-full" size="lg" loading={pending}>Criar conta</Button>
      <p className="text-xs text-gray-500">Foi convidado por um mercado? Cadastre-se com o mesmo e-mail do convite: o acesso é liberado automaticamente.</p>
    </form>
  );
}
