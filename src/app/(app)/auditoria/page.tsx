import { Suspense } from "react";
import { getContext } from "@/lib/auth";
import { addDaysISO, dateTime, todayISO, zonedDayStart } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge, type Tone } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { DateRange, FilterSelect, Pagination } from "@/components/ui/filters";
import { Forbidden } from "@/components/ui/forbidden";

export const metadata = { title: "Auditoria" };
const PAGE = 100;

const ENTITY_LABEL: Record<string, string> = {
  products: "Produto", suppliers: "Fornecedor", expenses: "Despesa", product_batches: "Lote", company_settings: "Configurações",
  cash_registers: "Caixa (equipamento)", cash_sessions: "Sessão de caixa", sales: "Venda", purchase_orders: "Pedido de compra",
  memberships: "Usuário", invitations: "Convite", companies: "Empresa",
};
const ACTION: Record<string, [string, Tone]> = {
  insert: ["Criação", "green"], update: ["Alteração", "blue"], delete: ["Exclusão", "red"], cancel: ["Cancelamento", "red"],
  discount_authorized: ["Desconto autorizado", "orange"], authorization_failed: ["Autorização recusada", "red"],
  open: ["Abertura", "brand"], close: ["Fechamento", "brand"], sangria: ["Sangria", "yellow"], suprimento: ["Suprimento", "yellow"],
  invite: ["Convite", "brand"], revoke: ["Convite cancelado", "gray"], accept_invitation: ["Convite aceito", "green"],
  set_pin: ["PIN definido", "gray"], create: ["Criação", "green"], status: ["Mudança de status", "blue"],
};

function summarize(action: string, data: Record<string, unknown> | null): string {
  if (!data) return "";
  if (action === "update" && !("old" in data) && !("new" in data)) {
    return Object.entries(data).slice(0, 6).map(([k, v]) => {
      const d = v as { de?: unknown; para?: unknown };
      return `${k}: ${fmt(d?.de)} → ${fmt(d?.para)}`;
    }).join(" · ");
  }
  const obj = (data.new ?? data.old ?? data) as Record<string, unknown>;
  const keys = ["name", "description", "email", "role", "reason", "number", "amount", "total", "difference", "status", "lot_code"];
  return keys.filter((k) => obj[k] != null && typeof obj[k] !== "object").map((k) => `${k}: ${fmt(obj[k])}`).join(" · ");
}
function fmt(v: unknown) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default async function AuditPage(props: PageProps<"/auditoria">) {
  const ctx = await getContext();
  if (!ctx.can("audit.view")) return <Forbidden />;
  const sp = await props.searchParams;
  const to = typeof sp.ate === "string" ? sp.ate : todayISO(ctx.timezone);
  const from = typeof sp.de === "string" ? sp.de : addDaysISO(to, -7);
  const entidade = typeof sp.entidade === "string" ? sp.entidade : "";
  const usuario = typeof sp.usuario === "string" ? sp.usuario : "";
  const page = Math.max(1, Number(sp.pagina) || 1);

  let q = ctx.supabase.from("audit_logs").select("*", { count: "exact" }).eq("company_id", ctx.company.id)
    .gte("created_at", zonedDayStart(from, ctx.timezone)).lt("created_at", zonedDayStart(addDaysISO(to, 1), ctx.timezone))
    .order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (entidade) q = q.eq("entity", entidade);
  if (/^[0-9a-f-]{36}$/.test(usuario)) q = q.eq("user_id", usuario);
  const [{ data, count }, { data: members }] = await Promise.all([
    q,
    ctx.supabase.from("memberships").select("user_id").eq("company_id", ctx.company.id),
  ]);
  const ids = [...new Set([...(members ?? []).map((m) => m.user_id), ...(data ?? []).map((r) => r.user_id).filter(Boolean)])];
  const { data: profiles } = ids.length ? await ctx.supabase.from("profiles").select("user_id, full_name, email").in("user_id", ids) : { data: [] };
  const who = new Map((profiles ?? []).map((p) => [p.user_id, p.full_name || p.email]));

  return (
    <>
      <PageHeader title="Auditoria" description="Registro imutável de quem fez o quê: cadastros, preços, cancelamentos, autorizações, caixa e acessos." />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-3">
          <Suspense><DateRange from={from} to={to} /></Suspense>
          <Suspense>
            <FilterSelect param="entidade">
              <option value="">Todas as áreas</option>
              {Object.entries(ENTITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </FilterSelect>
          </Suspense>
          <Suspense>
            <FilterSelect param="usuario">
              <option value="">Todos os usuários</option>
              {(members ?? []).map((m) => <option key={m.user_id} value={m.user_id}>{who.get(m.user_id) ?? m.user_id}</option>)}
            </FilterSelect>
          </Suspense>
        </div>
        <Table>
          <THead><tr><TH>Data</TH><TH>Usuário</TH><TH>Ação</TH><TH>Área</TH><TH>Detalhes</TH></tr></THead>
          <TBody>
            {(data ?? []).map((r) => {
              const [label, tone] = ACTION[r.action] ?? [r.action, "gray" as Tone];
              return (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap text-gray-600">{dateTime(r.created_at)}</TD>
                  <TD>{r.user_id ? who.get(r.user_id) ?? "Usuário removido" : <span className="text-gray-400">Sistema</span>}</TD>
                  <TD><Badge tone={tone}>{label}</Badge></TD>
                  <TD>{ENTITY_LABEL[r.entity] ?? r.entity}</TD>
                  <TD className="max-w-xl">
                    <details>
                      <summary className="cursor-pointer truncate text-xs text-gray-600">{summarize(r.action, r.data as Record<string, unknown> | null) || "ver dados"}</summary>
                      <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-gray-50 p-2 text-[11px] text-gray-700">{JSON.stringify(r.data, null, 2)}</pre>
                    </details>
                  </TD>
                </TR>
              );
            })}
            {!data?.length && <tr><td colSpan={5} className="py-10 text-center text-sm text-gray-500">Nenhum registro no período.</td></tr>}
          </TBody>
        </Table>
        <Suspense><Pagination page={page} pageSize={PAGE} total={count ?? 0} /></Suspense>
      </Card>
    </>
  );
}
