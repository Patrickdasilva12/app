import { redirect } from "next/navigation";
import { ShoppingBasket } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { OnboardingForm } from "./form";

export const metadata = { title: "Cadastre seu mercado" };

export default async function OnboardingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  // aceita convites pendentes antes de pedir para criar uma empresa
  const { data: accepted } = await supabase.rpc("accept_invitations");
  if ((accepted ?? 0) > 0) redirect("/dashboard");
  const { count } = await supabase.from("memberships").select("*", { count: "exact", head: true }).eq("user_id", user.id).eq("active", true);
  if ((count ?? 0) > 0) redirect("/dashboard");

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-card">
        <div className="mb-6 flex items-center gap-2">
          <div className="rounded-lg bg-brand-600 p-1.5 text-white"><ShoppingBasket className="size-5" /></div>
          <span className="font-semibold">Mercado Inteligente</span>
        </div>
        <h1 className="text-xl font-semibold">Cadastre seu mercado</h1>
        <p className="mt-1 text-sm text-gray-500">Você será o proprietário e poderá convidar sua equipe depois.</p>
        <OnboardingForm />
      </div>
    </div>
  );
}
