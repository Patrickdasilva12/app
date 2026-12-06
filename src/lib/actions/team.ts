"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { dbError, uuid, zodError, type ActionResult } from "./result";

const role = z.enum(["admin", "manager", "cashier", "stockist", "owner"]);

export async function inviteMember(input: { email: string; role: string }): Promise<ActionResult> {
  const parsed = z.object({ email: z.string().trim().toLowerCase().email("e-mail inválido"), role: role.exclude(["owner"]) }).safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("invite_member", { p_company: ctx.company.id, p_email: parsed.data.email, p_role: parsed.data.role });
  if (error) return dbError(error);
  revalidatePath("/equipe");
  return { ok: true, message: "Convite registrado. A pessoa deve criar a conta com este e-mail e confirmá-lo." };
}

export async function revokeInvitation(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Convite inválido." };
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("revoke_invitation", { p_company: ctx.company.id, p_invitation: id });
  if (error) return dbError(error);
  revalidatePath("/equipe");
  return { ok: true, message: "Convite cancelado." };
}

export async function updateMember(input: { userId: string; role: string; active: boolean }): Promise<ActionResult> {
  const parsed = z.object({ userId: uuid, role, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("update_member", {
    p_company: ctx.company.id, p_user: parsed.data.userId, p_role: parsed.data.role, p_active: parsed.data.active,
  });
  if (error) return dbError(error);
  revalidatePath("/equipe");
  return { ok: true, message: "Acesso atualizado." };
}
