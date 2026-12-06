import { getContext } from "@/lib/auth";
import { ROLE_LABEL, type Role } from "@/lib/permissions";
import { dateTime } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Forbidden } from "@/components/ui/forbidden";
import { InviteForm, MemberActions, RevokeInvite } from "./team-ui";

export const metadata = { title: "Equipe" };

export default async function TeamPage() {
  const ctx = await getContext();
  if (!ctx.can("users.manage")) return <Forbidden />;
  const cid = ctx.company.id;
  const [{ data: members }, { data: invites }] = await Promise.all([
    ctx.supabase.from("memberships").select("user_id, role, active, has_auth_pin, created_at").eq("company_id", cid).order("created_at"),
    ctx.supabase.from("invitations").select("id, email, role, created_at").eq("company_id", cid).is("accepted_at", null).order("created_at", { ascending: false }),
  ]);
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = ids.length
    ? await ctx.supabase.from("profiles").select("user_id, full_name, email").in("user_id", ids)
    : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const activeCount = (members ?? []).filter((m) => m.active).length + (invites?.length ?? 0);
  const max = ctx.plan?.max_users ?? null;
  const isOwner = ctx.role === "owner";

  return (
    <>
      <PageHeader
        title="Equipe"
        description={<>Usuários com acesso a <b>{ctx.company.name}</b>. Cada função tem permissões próprias, aplicadas no banco de dados. {max ? `Plano ${ctx.plan?.name}: ${activeCount} de ${max} usuários.` : ""}</>}
      />
      <InviteForm canInviteAdmin={isOwner} />

      <Card className="mt-4">
        <CardHeader title="Membros" />
        <Table>
          <THead><tr><TH>Nome</TH><TH>E-mail</TH><TH>Função</TH><TH>PIN de supervisor</TH><TH>Status</TH><TH /></tr></THead>
          <TBody>
            {(members ?? []).map((m) => {
              const p = byId.get(m.user_id);
              const self = m.user_id === ctx.user.id;
              const protectedRow = (m.role === "owner" || m.role === "admin") && !isOwner;
              return (
                <TR key={m.user_id}>
                  <TD className="font-medium">{p?.full_name || "—"}{self && <span className="ml-1.5 text-xs text-gray-400">(você)</span>}</TD>
                  <TD className="text-gray-600">{p?.email}</TD>
                  <TD>{ROLE_LABEL[m.role as Role]}</TD>
                  <TD>{m.has_auth_pin ? <Badge tone="green">Definido</Badge> : <span className="text-xs text-gray-400">—</span>}</TD>
                  <TD>{m.active ? <Badge tone="green" dot>Ativo</Badge> : <Badge tone="gray">Inativo</Badge>}</TD>
                  <TD className="text-right">{!self && !protectedRow && <MemberActions userId={m.user_id} role={m.role as Role} active={m.active} canSetAdmin={isOwner} />}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>

      <Card className="mt-4">
        <CardHeader title="Convites pendentes" description="O acesso é liberado quando a pessoa cria a conta (ou entra) com o e-mail convidado e o confirma." />
        <Table>
          <THead><tr><TH>E-mail</TH><TH>Função</TH><TH>Enviado em</TH><TH /></tr></THead>
          <TBody>
            {(invites ?? []).map((i) => (
              <TR key={i.id}>
                <TD className="font-medium">{i.email}</TD><TD>{ROLE_LABEL[i.role as Role]}</TD><TD className="text-gray-600">{dateTime(i.created_at)}</TD>
                <TD className="text-right"><RevokeInvite id={i.id} /></TD>
              </TR>
            ))}
            {!invites?.length && <tr><td colSpan={4} className="py-8 text-center text-sm text-gray-500">Nenhum convite pendente.</td></tr>}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
