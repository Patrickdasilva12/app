"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { TIMEZONE_IDS } from "@/lib/timezones";
import { dbError, uuid, zodError, type ActionResult } from "./result";


const settingsSchema = z
  .object({
    timezone: z.enum(TIMEZONE_IDS),
    expiry_warning_days: z.coerce.number().int().min(1).max(365),
    expiry_critical_days: z.coerce.number().int().min(0).max(365),
    cashier_max_discount_pct: z.coerce.number().min(0).max(100),
    replenishment_cover_days: z.coerce.number().int().min(1).max(180),
  })
  .refine((v) => v.expiry_critical_days < v.expiry_warning_days, { message: "o prazo crítico deve ser menor que o de atenção", path: ["expiry_critical_days"] });

export async function saveSettings(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.from("company_settings").update(parsed.data).eq("company_id", ctx.company.id).select("company_id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Você não tem permissão para alterar as configurações." };
  // novos prazos de validade mudam a classificação dos alertas imediatamente
  await ctx.supabase.rpc("refresh_company_alerts", { p_company: ctx.company.id });
  revalidatePath("/", "layout");
  return { ok: true, message: "Configurações salvas." };
}

export async function setAuthorizationPin(input: { pin: string; confirm: string }): Promise<ActionResult> {
  const parsed = z
    .object({ pin: z.string().regex(/^\d{4,8}$/, "use de 4 a 8 dígitos"), confirm: z.string() })
    .refine((v) => v.pin === v.confirm, { message: "os PINs não conferem", path: ["confirm"] })
    .safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("set_authorization_pin", { p_company: ctx.company.id, p_pin: parsed.data.pin });
  if (error) return dbError(error);
  revalidatePath("/configuracoes");
  return { ok: true, message: "PIN de autorização definido." };
}

const registerName = z.string().trim().min(2, "nome muito curto").max(40);

export async function createRegister(name: string): Promise<ActionResult> {
  const parsed = registerName.safeParse(name);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.from("cash_registers").insert({ company_id: ctx.company.id, name: parsed.data });
  if (error) return dbError(error);
  revalidatePath("/configuracoes");
  return { ok: true, message: "Caixa criado." };
}

export async function updateRegister(input: { id: string; name: string; active: boolean }): Promise<ActionResult> {
  const parsed = z.object({ id: uuid, name: registerName, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.from("cash_registers").update({ name: parsed.data.name, active: parsed.data.active })
    .eq("id", parsed.data.id).eq("company_id", ctx.company.id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Caixa não encontrado ou sem permissão." };
  revalidatePath("/configuracoes");
  return { ok: true, message: "Caixa atualizado." };
}
