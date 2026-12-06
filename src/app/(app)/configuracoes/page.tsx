import { getContext } from "@/lib/auth";
import { date, money } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Forbidden } from "@/components/ui/forbidden";
import { PinForm, RegistersManager, SettingsForm } from "./settings-ui";

export const metadata = { title: "Configurações" };

const FEATURE_LABEL: Record<string, string> = {
  products: "Cadastro de produtos", stock: "Estoque e movimentações", expiry: "Controle de validade por lote",
  pos: "Frente de caixa (PDV)", suppliers: "Fornecedores e pedidos de compra", reports: "Relatórios financeiros e despesas",
  automations: "Alertas automáticos", ai: "Assistente de IA", forecast: "Previsão de reposição", advanced_reports: "Análises avançadas",
};
const STATUS: Record<string, string> = { trialing: "Período de teste", active: "Ativa", past_due: "Pagamento pendente", canceled: "Cancelada" };

export default async function SettingsPage() {
  const ctx = await getContext();
  const canSettings = ctx.can("settings.manage");
  const canPin = ctx.can("pos.authorize");
  if (!canSettings && !canPin) return <Forbidden />;
  const cid = ctx.company.id;

  const [{ data: settings }, { data: registers }, { data: plans }, { data: me }] = await Promise.all([
    ctx.supabase.from("company_settings").select("*").eq("company_id", cid).single(),
    canSettings ? ctx.supabase.from("cash_registers").select("id, name, active").eq("company_id", cid).order("name") : Promise.resolve({ data: [] }),
    ctx.supabase.from("plans").select("*").order("sort_order"),
    ctx.supabase.from("memberships").select("has_auth_pin").eq("company_id", cid).eq("user_id", ctx.user.id).single(),
  ]);

  return (
    <>
      <PageHeader title="Configurações" description={ctx.company.name} />
      <div className="grid gap-4 lg:grid-cols-2">
        {canSettings && settings && (
          <Card className="lg:col-span-2">
            <CardHeader title="Regras da operação" description="Valem para alertas, PDV, previsão de compras e relatórios. Alterações ficam registradas na auditoria." />
            <SettingsForm initial={{
              timezone: settings.timezone, expiry_warning_days: settings.expiry_warning_days, expiry_critical_days: settings.expiry_critical_days,
              cashier_max_discount_pct: Number(settings.cashier_max_discount_pct), replenishment_cover_days: settings.replenishment_cover_days,
            }} />
          </Card>
        )}

        {canPin && (
          <Card>
            <CardHeader title="Meu PIN de supervisor" description="Usado junto com seu e-mail para autorizar descontos acima do limite e cancelamentos no caixa de outro operador. Guardado apenas como hash (bcrypt); 5 tentativas erradas em 10 minutos bloqueiam a autorização." action={me?.has_auth_pin ? <Badge tone="green">Definido</Badge> : <Badge tone="yellow">Não definido</Badge>} />
            <PinForm />
          </Card>
        )}

        {canSettings && (
          <Card>
            <CardHeader title="Caixas (pontos de venda)" description="Cada caixa aceita uma sessão aberta por vez. Desative em vez de excluir para manter o histórico." />
            <RegistersManager registers={registers ?? []} />
          </Card>
        )}

        {canSettings && (
          <Card className="lg:col-span-2">
            <CardHeader
              title="Plano e assinatura"
              description={<>Plano atual: <b>{ctx.plan?.name}</b> · Assinatura: <b>{STATUS[ctx.company.subscription_status] ?? ctx.company.subscription_status}</b>
                {ctx.company.subscription_status === "trialing" && ctx.company.trial_ends_at && <> · teste até <b>{date(ctx.company.trial_ends_at)}</b></>}</>}
            />
            <div className="grid gap-3 p-5 md:grid-cols-3">
              {(plans ?? []).map((p) => {
                const current = p.code === ctx.company.plan_code;
                return (
                  <div key={p.code} className={`rounded-xl border p-4 ${current ? "border-brand-400 bg-brand-50/40 ring-1 ring-brand-200" : "border-gray-200"}`}>
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-gray-900">{p.name}</p>
                      {current && <Badge tone="brand">Atual</Badge>}
                    </div>
                    <p className="mt-1 text-2xl font-semibold tabular">{money(p.price_cents / 100)}<span className="text-sm font-normal text-gray-500">/mês</span></p>
                    <p className="mt-1 text-xs text-gray-500">{p.max_users ? `Até ${p.max_users} usuários` : "Usuários ilimitados"}</p>
                    <ul className="mt-3 space-y-1 text-sm text-gray-700">
                      {(p.features as string[]).map((f) => <li key={f}>✓ {FEATURE_LABEL[f] ?? f}</li>)}
                    </ul>
                  </div>
                );
              })}
            </div>
            <p className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
              A troca de plano e a cobrança recorrente são feitas pela equipe comercial enquanto a integração com o gateway de pagamento não é ativada. Os recursos de cada plano são verificados no banco de dados a cada operação.
            </p>
          </Card>
        )}
      </div>
    </>
  );
}
