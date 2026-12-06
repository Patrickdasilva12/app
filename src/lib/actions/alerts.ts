"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { dbError, type ActionResult } from "./result";

export async function markAlertsRead(ids: string[]): Promise<ActionResult> {
  const parsed = z.array(z.string().uuid()).min(1).max(500).safeParse(ids);
  if (!parsed.success) return { ok: false, error: "Seleção inválida." };
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("mark_alerts_read", { p_company: ctx.company.id, p_ids: parsed.data });
  if (error) return dbError(error);
  revalidatePath("/alertas");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function refreshAlerts(): Promise<ActionResult> {
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("refresh_company_alerts", { p_company: ctx.company.id });
  if (error) return dbError(error);
  revalidatePath("/alertas");
  return { ok: true, message: "Alertas recalculados." };
}
