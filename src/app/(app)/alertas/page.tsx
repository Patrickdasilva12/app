import { Suspense } from "react";
import { getContext } from "@/lib/auth";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { FilterSelect } from "@/components/ui/filters";
import { Forbidden } from "@/components/ui/forbidden";
import { AlertList } from "./alert-list";

export const metadata = { title: "Alertas" };

export default async function AlertsPage(props: PageProps<"/alertas">) {
  const ctx = await getContext();
  if (!ctx.can("alerts.view") && !ctx.can("dashboard.view")) return <Forbidden />;
  const sp = await props.searchParams;
  const sev = typeof sp.severidade === "string" ? sp.severidade : "";
  let q = ctx.supabase.from("alerts").select("id, type, severity, title, message, product_id, read_at, created_at")
    .eq("company_id", ctx.company.id).is("resolved_at", null)
    .order("created_at", { ascending: false }).limit(300);
  if (sev) q = q.eq("severity", sev);
  const { data } = await q;
  const order = { critical: 0, warning: 1, info: 2 } as Record<string, number>;
  const alerts = (data ?? []).sort((a, b) => order[a.severity] - order[b.severity]);
  return (
    <>
      <PageHeader title="Central de alertas" description="Estoque baixo/zerado, validade, cancelamentos, divergências de estoque e de caixa — em tempo real."
        actions={<Suspense><FilterSelect param="severidade"><option value="">Todas as severidades</option><option value="critical">Críticos</option><option value="warning">Atenção</option><option value="info">Informativos</option></FilterSelect></Suspense>} />
      <Card><AlertList alerts={alerts} /></Card>
    </>
  );
}
