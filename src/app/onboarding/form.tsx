"use client";
import { useState } from "react";
import { createCompany, signOut } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

export function OnboardingForm() {
  const [name, setName] = useState("");
  const [cnpj, setCnpj] = useState("");
  const { run, pending } = useAction(createCompany);
  return (
    <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); run({ name, cnpj }); }}>
      <Field label="Nome do mercado" required><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Mercado Bom Preço" /></Field>
      <Field label="CNPJ" hint="Opcional."><Input value={cnpj} onChange={(e) => setCnpj(e.target.value)} placeholder="00.000.000/0000-00" inputMode="numeric" /></Field>
      <Button type="submit" className="w-full" size="lg" loading={pending}>Começar</Button>
      <button type="button" onClick={() => signOut()} className="w-full text-center text-xs text-gray-500 hover:text-gray-700">Sair</button>
    </form>
  );
}
