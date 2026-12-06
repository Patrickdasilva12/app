"use client";
import { useState } from "react";
import { UserPlus, X } from "lucide-react";
import { inviteMember, revokeInvitation, updateMember } from "@/lib/actions/team";
import { ROLE_LABEL, type Role } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";

const ROLE_HELP: Record<Exclude<Role, "owner">, string> = {
  admin: "Tudo, inclusive equipe e configurações.",
  manager: "Operação completa, relatórios, IA e autorizações; não gerencia equipe/configurações.",
  cashier: "Frente de caixa e o próprio caixa. Descontos acima do limite e cancelamentos exigem supervisor.",
  stockist: "Produtos, entradas, ajustes, descartes, fornecedores e pedidos de compra.",
};

export function InviteForm({ canInviteAdmin }: { canInviteAdmin: boolean }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "owner">>("cashier");
  const { run, pending } = useAction(inviteMember, { onSuccess: () => setEmail("") });
  const roles = (Object.keys(ROLE_HELP) as Exclude<Role, "owner">[]).filter((r) => canInviteAdmin || r !== "admin");
  return (
    <Card className="p-4">
      <form className="grid items-end gap-3 sm:grid-cols-[1fr_14rem_auto]" onSubmit={(e) => { e.preventDefault(); run({ email, role }); }}>
        <Field label="Convidar por e-mail"><Input type="email" required placeholder="pessoa@mercado.com.br" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Função"><Select value={role} onChange={(e) => setRole(e.target.value as typeof role)}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
        <Button type="submit" loading={pending}><UserPlus className="size-4" />Convidar</Button>
      </form>
      <p className="mt-2 text-xs text-gray-500">{ROLE_HELP[role]}</p>
    </Card>
  );
}

export function MemberActions({ userId, role, active, canSetAdmin }: { userId: string; role: Role; active: boolean; canSetAdmin: boolean }) {
  const { run, pending } = useAction(updateMember);
  const options = (Object.keys(ROLE_LABEL) as Role[]).filter((r) => canSetAdmin || (r !== "admin" && r !== "owner"));
  return (
    <div className="flex items-center justify-end gap-2">
      <Select className="h-8 w-44 text-xs" value={role} disabled={pending} onChange={(e) => run({ userId, role: e.target.value, active })} aria-label="Alterar função">
        {options.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </Select>
      <Button size="sm" variant={active ? "secondary" : "primary"} loading={pending}
        onClick={() => (!active || confirm("Desativar este usuário? Ele perde o acesso imediatamente.")) && run({ userId, role, active: !active })}>
        {active ? "Desativar" : "Reativar"}
      </Button>
    </div>
  );
}

export function RevokeInvite({ id }: { id: string }) {
  const { run, pending } = useAction(revokeInvitation);
  return <Button size="sm" variant="ghost" className="text-red-600" loading={pending} onClick={() => run(id)}><X className="size-3.5" />Cancelar</Button>;
}
