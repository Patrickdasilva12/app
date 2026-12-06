"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { dbError, isoDate, opt, positive, uuid, zodError, type ActionResult } from "./result";

const schema = z.object({
  description: z.string().trim().min(2).max(200),
  category: z.string().trim().min(1).max(60),
  amount: positive,
  due_date: isoDate,
  paid_at: opt(isoDate),
});

export async function createExpense(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.from("expenses").insert({ ...parsed.data, paid_at: parsed.data.paid_at ?? null, company_id: ctx.company.id, created_by: ctx.user.id });
  if (error) return dbError(error);
  revalidatePath("/despesas");
  return { ok: true, message: "Despesa registrada." };
}

export async function markExpensePaid(id: string, paid: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Despesa inválida." };
  const ctx = await getContext();
  const { error } = await ctx.supabase.from("expenses").update({ paid_at: paid ? new Date().toISOString().slice(0, 10) : null }).eq("id", id).eq("company_id", ctx.company.id);
  if (error) return dbError(error);
  revalidatePath("/despesas");
  return { ok: true };
}

export async function deleteExpense(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Despesa inválida." };
  const ctx = await getContext();
  const { error } = await ctx.supabase.from("expenses").delete().eq("id", id).eq("company_id", ctx.company.id);
  if (error) return dbError(error);
  revalidatePath("/despesas");
  return { ok: true, message: "Despesa excluída." };
}
