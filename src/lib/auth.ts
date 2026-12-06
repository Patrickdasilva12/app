import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ROLE_PERMISSIONS, type Feature, type Permission, type Role } from "@/lib/permissions";

export type CompanySummary = {
  id: string;
  name: string;
  plan_code: string;
  subscription_status: string;
  trial_ends_at: string | null;
};

/**
 * Contexto da requisição: usuário autenticado, empresa ativa, função e plano.
 * Memoizado por requisição. Redireciona para /login ou /onboarding se preciso.
 */
export const getContext = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from("profiles").select("full_name, email, current_company_id").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("memberships")
      .select("company_id, role, companies(id, name, plan_code, subscription_status, trial_ends_at)")
      .eq("user_id", user.id)
      .eq("active", true),
  ]);

  const list = (memberships ?? []) as unknown as { company_id: string; role: Role; companies: CompanySummary }[];
  if (list.length === 0) redirect("/onboarding");

  const current = list.find((m) => m.company_id === profile?.current_company_id) ?? list[0];
  const [{ data: plan }, { data: settings }] = await Promise.all([
    supabase.from("plans").select("code, name, features, max_users").eq("code", current.companies.plan_code).single(),
    supabase.from("company_settings").select("timezone").eq("company_id", current.company_id).single(),
  ]);

  const c = current.companies;
  const active =
    c.subscription_status === "active" ||
    (c.subscription_status === "trialing" && (!c.trial_ends_at || new Date(c.trial_ends_at) >= new Date()));
  const features = new Set<string>(active ? ((plan?.features as string[]) ?? []) : []);
  const permissions = new Set<Permission>(ROLE_PERMISSIONS[current.role]);

  return {
    supabase,
    user: { id: user.id, email: user.email ?? "", name: profile?.full_name ?? user.email ?? "" },
    company: c,
    companies: list.map((m) => ({ id: m.company_id, name: m.companies.name, role: m.role })),
    role: current.role,
    timezone: (settings?.timezone as string | undefined) ?? "America/Sao_Paulo",
    plan: plan as { code: string; name: string; features: string[]; max_users: number | null } | null,
    subscriptionActive: active,
    can: (p: Permission) => permissions.has(p),
    hasFeature: (f: Feature) => features.has(f),
  };
});

export type AppContext = Awaited<ReturnType<typeof getContext>>;
