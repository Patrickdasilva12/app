"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { dbError, isoDate, money, opt, positive, uuid, zodError, type ActionResult } from "./result";

const supplierSchema = z.object({
  id: opt(uuid),
  name: z.string().trim().min(2, "informe o nome").max(160),
  cnpj: opt(z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v.length === 14, "CNPJ deve ter 14 dígitos")),
  phone: opt(z.string().trim().max(30)),
  email: opt(z.string().trim().email("e-mail inválido")),
  address: opt(z.string().trim().max(300)),
  payment_terms_days: z.coerce.number().int().min(0).max(365),
  notes: opt(z.string().trim().max(1000)),
  active: z.boolean().default(true),
});

export async function saveSupplier(input: z.input<typeof supplierSchema>): Promise<ActionResult<{ id: string }>> {
  const parsed = supplierSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { id, ...f } = parsed.data;
  const row = { ...f, cnpj: f.cnpj ?? null, phone: f.phone ?? null, email: f.email ?? null, address: f.address ?? null, notes: f.notes ?? null };
  const res = id
    ? await ctx.supabase.from("suppliers").update(row).eq("id", id).eq("company_id", ctx.company.id).select("id").single()
    : await ctx.supabase.from("suppliers").insert({ ...row, company_id: ctx.company.id }).select("id").single();
  if (res.error) return dbError(res.error);
  revalidatePath("/fornecedores", "layout");
  return { ok: true, data: { id: res.data.id }, message: id ? "Fornecedor atualizado." : "Fornecedor cadastrado." };
}

const poSchema = z.object({
  supplier_id: uuid,
  expected_at: opt(isoDate),
  notes: opt(z.string().trim().max(500)),
  items: z.array(z.object({ product_id: uuid, quantity: positive, unit_cost: money })).min(1, "adicione itens").max(300),
});

export async function createPurchaseOrder(input: z.input<typeof poSchema>): Promise<ActionResult> {
  const parsed = poSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.rpc("create_purchase_order", {
    p_company: ctx.company.id, p_supplier: parsed.data.supplier_id, p_expected_at: parsed.data.expected_at ?? null,
    p_notes: parsed.data.notes ?? null, p_items: parsed.data.items,
  });
  if (error) return dbError(error);
  revalidatePath("/compras");
  redirect(`/compras/${data}`);
}

export async function setPurchaseOrderStatus(poId: string, status: "sent" | "cancelled"): Promise<ActionResult> {
  if (!uuid.safeParse(poId).success) return { ok: false, error: "Pedido inválido." };
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("set_purchase_order_status", { p_company: ctx.company.id, p_po: poId, p_status: status });
  if (error) return dbError(error);
  revalidatePath(`/compras/${poId}`);
  revalidatePath("/compras");
  return { ok: true, message: status === "sent" ? "Pedido marcado como enviado." : "Pedido cancelado." };
}
