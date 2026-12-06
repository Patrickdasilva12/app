import { getContext } from "@/lib/auth";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { OpenCash } from "./open-cash";
import { Terminal } from "./terminal";

export const metadata = { title: "Frente de caixa" };

export default async function PosPage() {
  const ctx = await getContext();
  if (!ctx.can("pos.sell")) return <Forbidden />;
  if (!ctx.hasFeature("pos")) return <UpgradeRequired feature="PDV — frente de caixa" />;

  const [{ data: session }, { data: registers }, { data: settings }] = await Promise.all([
    ctx.supabase.from("cash_sessions").select("id, register_id, opened_at, opening_amount, cash_registers(name)")
      .eq("company_id", ctx.company.id).eq("opened_by", ctx.user.id).eq("status", "open").maybeSingle(),
    ctx.supabase.from("cash_registers").select("id, name").eq("company_id", ctx.company.id).eq("active", true).order("name"),
    ctx.supabase.from("company_settings").select("cashier_max_discount_pct").eq("company_id", ctx.company.id).single(),
  ]);

  if (!session) {
    return <OpenCash registers={registers ?? []} />;
  }

  return (
    <Terminal
      session={{
        id: session.id,
        opened_at: session.opened_at,
        register: (session.cash_registers as unknown as { name: string } | null)?.name ?? "Caixa",
      }}
      company={{ name: ctx.company.name }}
      operator={ctx.user.name}
      maxDiscountPct={Number(settings?.cashier_max_discount_pct ?? 0)}
      canAuthorize={ctx.can("pos.authorize")}
    />
  );
}
