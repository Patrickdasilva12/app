import { getContext } from "@/lib/auth";
import { daysUntil } from "@/lib/format";
import { NAV } from "@/components/shell/nav";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { RealtimeRefresh } from "@/components/shell/realtime";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await getContext();
  const items = NAV.filter((n) => {
    const perms = Array.isArray(n.perm) ? n.perm : [n.perm];
    return perms.some((p) => ctx.can(p)) && (!n.feature || ctx.hasFeature(n.feature));
  });

  const showAlerts = ctx.can("alerts.view") || ctx.can("dashboard.view");
  let alertCount = 0;
  if (showAlerts) {
    const { count } = await ctx.supabase
      .from("alerts")
      .select("id", { count: "exact", head: true })
      .eq("company_id", ctx.company.id)
      .is("resolved_at", null)
      .is("read_at", null);
    alertCount = count ?? 0;
  }

  const trialDaysLeft =
    ctx.company.subscription_status === "trialing" && ctx.company.trial_ends_at
      ? daysUntil(ctx.company.trial_ends_at)
      : null;

  return (
    <div className="min-h-screen">
      <Sidebar items={items} companyName={ctx.company.name} alertCount={alertCount} />
      <div className="lg:pl-60">
        <Topbar
          user={ctx.user}
          role={ctx.role}
          companies={ctx.companies}
          currentCompanyId={ctx.company.id}
          alertCount={alertCount}
          planName={ctx.plan?.name ?? ""}
          trialDaysLeft={trialDaysLeft}
          showAlerts={showAlerts}
        />
        {!ctx.subscriptionActive && (
          <div className="border-b border-amber-200 bg-amber-50 px-8 py-2 text-sm text-amber-800">
            Assinatura inativa: recursos do plano estão bloqueados. Regularize em Configurações › Plano.
          </div>
        )}
        <main className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      <RealtimeRefresh companyId={ctx.company.id} notifyAlerts={showAlerts} />
    </div>
  );
}
