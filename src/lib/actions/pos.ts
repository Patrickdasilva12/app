"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { dbError, money, positive, uuid, zodError, type ActionResult } from "./result";

export type LookupItem = {
  id: string; name: string; barcode: string | null; sku: string | null; unit: string; sale_price: number;
  sellable_qty: number; expired_qty: number; image_url: string | null;
};

export async function posLookup(query: string): Promise<ActionResult<LookupItem[]>> {
  const q = z.string().trim().min(1).max(100).safeParse(query);
  if (!q.success) return { ok: true, data: [] };
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.rpc("pos_lookup", { p_company: ctx.company.id, p_query: q.data });
  if (error) return dbError(error);
  return { ok: true, data: (data ?? []).map((r: LookupItem) => ({ ...r, sale_price: Number(r.sale_price), sellable_qty: Number(r.sellable_qty), expired_qty: Number(r.expired_qty) })) };
}

export async function openCash(input: { register_id: string; opening_amount: number }): Promise<ActionResult> {
  const parsed = z.object({ register_id: uuid, opening_amount: money }).safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("open_cash_session", {
    p_company: ctx.company.id, p_register: parsed.data.register_id, p_opening_amount: parsed.data.opening_amount,
  });
  if (error) return dbError(error);
  revalidatePath("/pdv");
  return { ok: true, message: "Caixa aberto. Boas vendas!" };
}

export async function cashMovement(input: { session_id: string; type: "sangria" | "suprimento"; amount: number; reason: string }): Promise<ActionResult> {
  const parsed = z.object({ session_id: uuid, type: z.enum(["sangria", "suprimento"]), amount: positive, reason: z.string().trim().max(200) }).safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("cash_movement", {
    p_company: ctx.company.id, p_session: parsed.data.session_id, p_type: parsed.data.type,
    p_amount: parsed.data.amount, p_reason: parsed.data.reason || null,
  });
  if (error) return dbError(error);
  return { ok: true, message: parsed.data.type === "sangria" ? "Sangria registrada." : "Suprimento registrado." };
}

export type SessionSummary = {
  session: { id: string; opened_at: string; opening_amount: number; status: string; counted_amount: number | null; expected_amount: number | null; difference: number | null };
  expected_cash: number; sales_count: number; sales_total: number; cancelled_count: number;
  by_method: Record<string, number>; change_total: number; suprimentos: number; sangrias: number;
};

export async function sessionSummary(sessionId: string): Promise<ActionResult<SessionSummary>> {
  if (!uuid.safeParse(sessionId).success) return { ok: false, error: "Sessão inválida." };
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.rpc("cash_session_summary", { p_company: ctx.company.id, p_session: sessionId });
  if (error) return dbError(error);
  return { ok: true, data };
}

export async function closeCash(input: { session_id: string; counted: number; notes?: string }): Promise<ActionResult<SessionSummary>> {
  const parsed = z.object({ session_id: uuid, counted: money, notes: z.string().trim().max(300).optional() }).safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.rpc("close_cash_session", {
    p_company: ctx.company.id, p_session: parsed.data.session_id, p_counted: parsed.data.counted, p_notes: parsed.data.notes || null,
  });
  if (error) return dbError(error);
  revalidatePath("/pdv");
  return { ok: true, data, message: "Caixa fechado." };
}

const saleSchema = z.object({
  client_request_id: uuid,
  session_id: uuid,
  items: z.array(z.object({ product_id: uuid, quantity: positive, discount: z.coerce.number().min(0).default(0) })).min(1).max(500),
  discount: z.coerce.number().min(0).default(0),
  payments: z.array(z.object({ method: z.enum(["cash", "pix", "credit_card", "debit_card"]), amount: positive })).min(1).max(10),
  customer_document: z.string().trim().max(20).optional(),
  authorizer_email: z.string().trim().email().optional(),
  authorizer_pin: z.string().regex(/^\d{4,8}$/).optional(),
});

export type SaleInput = z.input<typeof saleSchema>;

export async function createSale(input: SaleInput): Promise<ActionResult<{ sale_id: string; number: number; total: number; change: number; duplicate: boolean }>> {
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.rpc("create_sale", { p_company: ctx.company.id, p_payload: parsed.data });
  if (error) return dbError(error);
  if (data?.error) return { ok: false, error: data.error, code: data.code };
  revalidatePath("/vendas");
  return { ok: true, data: { ...data, total: Number(data.total), change: Number(data.change) } };
}

export async function cancelSale(input: { sale_id: string; reason: string; authorizer_email?: string; authorizer_pin?: string }): Promise<ActionResult> {
  const parsed = z
    .object({
      sale_id: uuid,
      reason: z.string().trim().min(3, "informe o motivo").max(200),
      authorizer_email: z.string().trim().email().optional().or(z.literal("").transform(() => undefined)),
      authorizer_pin: z.string().regex(/^\d{4,8}$/).optional().or(z.literal("").transform(() => undefined)),
    })
    .safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { data, error } = await ctx.supabase.rpc("cancel_sale", {
    p_company: ctx.company.id, p_sale: parsed.data.sale_id, p_reason: parsed.data.reason,
    p_authorizer_email: parsed.data.authorizer_email ?? null, p_authorizer_pin: parsed.data.authorizer_pin ?? null,
  });
  if (error) return dbError(error);
  if (data?.error) return { ok: false, error: data.error, code: data.code };
  revalidatePath("/vendas");
  return { ok: true, message: "Venda cancelada e estoque estornado." };
}

export type SaleDetail = {
  id: string; number: number; status: string; created_at: string; subtotal: number; discount: number; total: number;
  change_amount: number; cancel_reason: string | null; user_id: string;
  items: { product_name: string; quantity: number; unit_price: number; discount: number; total: number }[];
  payments: { method: string; amount: number }[];
};

export async function getSaleDetail(saleId: string): Promise<ActionResult<SaleDetail>> {
  if (!uuid.safeParse(saleId).success) return { ok: false, error: "Venda inválida." };
  const ctx = await getContext();
  const { data, error } = await ctx.supabase
    .from("sales")
    .select("id, number, status, created_at, subtotal, discount, total, change_amount, cancel_reason, user_id, items:sale_items(product_name, quantity, unit_price, discount, total), payments:sale_payments(method, amount)")
    .eq("id", saleId)
    .eq("company_id", ctx.company.id)
    .maybeSingle();
  if (error) return dbError(error);
  if (!data) return { ok: false, error: "Venda não encontrada." };
  return { ok: true, data: data as unknown as SaleDetail };
}
