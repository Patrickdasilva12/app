"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { dbError, isoDate, money, opt, positive, uuid, zodError, type ActionResult } from "./result";

const productSchema = z.object({
  id: opt(uuid),
  name: z.string().trim().min(1, "informe o nome").max(200),
  barcode: opt(z.string().trim().regex(/^[0-9A-Za-z-]{3,32}$/, "código de barras inválido")),
  sku: opt(z.string().trim().max(64)),
  category_id: opt(uuid),
  brand_id: opt(uuid),
  supplier_id: opt(uuid),
  unit: z.enum(["un", "kg", "g", "l", "ml", "cx", "pct", "dz"]),
  cost_price: money,
  sale_price: money,
  min_stock: z.coerce.number().min(0).max(1_000_000),
  location: opt(z.string().trim().max(80)),
  image_url: opt(z.string().url().max(500)),
  track_expiry: z.boolean(),
  active: z.boolean(),
  initial: z
    .object({
      quantity: positive,
      unit_cost: money,
      lot_code: opt(z.string().trim().max(60)),
      manufactured_at: opt(isoDate),
      expires_at: opt(isoDate),
    })
    .optional(),
});

export type ProductInput = z.input<typeof productSchema>;

export async function saveProduct(input: ProductInput): Promise<ActionResult<{ id: string }>> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { id, initial, cost_price, ...fields } = parsed.data;
  const row = {
    ...fields,
    barcode: fields.barcode ?? null,
    sku: fields.sku ?? null,
    category_id: fields.category_id ?? null,
    brand_id: fields.brand_id ?? null,
    supplier_id: fields.supplier_id ?? null,
    location: fields.location ?? null,
    image_url: fields.image_url ?? null,
  };

  let productId = id;
  if (id) {
    // custo médio é mantido pelas entradas; não é editável aqui
    const { error } = await ctx.supabase.from("products").update(row).eq("id", id).eq("company_id", ctx.company.id);
    if (error) return dbError(error);
  } else {
    const { data, error } = await ctx.supabase
      .from("products")
      .insert({ ...row, cost_price, company_id: ctx.company.id })
      .select("id")
      .single();
    if (error) return dbError(error);
    productId = data.id;
    if (initial) {
      const { error: e2 } = await ctx.supabase.rpc("receive_stock", {
        p_company: ctx.company.id,
        p_product: productId,
        p_quantity: initial.quantity,
        p_unit_cost: initial.unit_cost,
        p_lot_code: initial.lot_code ?? null,
        p_manufactured_at: initial.manufactured_at ?? null,
        p_expires_at: initial.expires_at ?? null,
        p_supplier: row.supplier_id,
        p_reason: "Estoque inicial",
      });
      if (e2) {
        revalidatePath("/produtos");
        return { ok: false, error: `Produto criado, mas a entrada inicial falhou: ${e2.message}` };
      }
    }
  }
  revalidatePath("/produtos");
  revalidatePath(`/produtos/${productId}`);
  return { ok: true, data: { id: productId! }, message: id ? "Produto atualizado." : "Produto cadastrado." };
}

export async function quickCreate(kind: "categories" | "brands", name: string): Promise<ActionResult<{ id: string; name: string }>> {
  const parsed = z.string().trim().min(1).max(80).safeParse(name);
  if (!parsed.success) return { ok: false, error: "Nome inválido." };
  const ctx = await getContext();
  const { data, error } = await ctx.supabase
    .from(kind)
    .insert({ company_id: ctx.company.id, name: parsed.data })
    .select("id, name")
    .single();
  if (error) return dbError(error);
  return { ok: true, data, message: kind === "categories" ? "Categoria criada." : "Marca criada." };
}

const receiveSchema = z.object({
  product_id: uuid,
  quantity: positive,
  unit_cost: money,
  lot_code: opt(z.string().trim().max(60)),
  manufactured_at: opt(isoDate),
  expires_at: opt(isoDate),
  supplier_id: opt(uuid),
  po_item_id: opt(uuid),
  reason: opt(z.string().trim().max(200)),
});

export async function receiveStock(input: z.input<typeof receiveSchema>): Promise<ActionResult> {
  const parsed = receiveSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const d = parsed.data;
  const { error } = await ctx.supabase.rpc("receive_stock", {
    p_company: ctx.company.id,
    p_product: d.product_id,
    p_quantity: d.quantity,
    p_unit_cost: d.unit_cost,
    p_lot_code: d.lot_code ?? null,
    p_manufactured_at: d.manufactured_at ?? null,
    p_expires_at: d.expires_at ?? null,
    p_supplier: d.supplier_id ?? null,
    p_po_item: d.po_item_id ?? null,
    p_reason: d.reason ?? null,
  });
  if (error) return dbError(error);
  revalidatePath(`/produtos/${d.product_id}`);
  revalidatePath("/produtos");
  revalidatePath("/validade");
  if (d.po_item_id) revalidatePath("/compras", "layout");
  return { ok: true, message: "Entrada registrada e lote criado." };
}

export async function countBatch(input: { batch_id: string; counted: number; reason: string; product_id: string }): Promise<ActionResult> {
  const parsed = z
    .object({ batch_id: uuid, product_id: uuid, counted: z.coerce.number().min(0), reason: z.string().trim().min(3, "informe o motivo").max(200) })
    .safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("count_batch", {
    p_company: ctx.company.id, p_batch: parsed.data.batch_id, p_counted: parsed.data.counted, p_reason: parsed.data.reason,
  });
  if (error) return dbError(error);
  revalidatePath(`/produtos/${parsed.data.product_id}`);
  return { ok: true, message: "Inventário registrado." };
}

export async function writeOffBatch(input: {
  batch_id: string; product_id: string; quantity?: number | null; type: "loss_expiry" | "loss_damage" | "return_supplier"; reason: string;
}): Promise<ActionResult> {
  const parsed = z
    .object({
      batch_id: uuid, product_id: uuid,
      quantity: z.coerce.number().positive().nullable().optional(),
      type: z.enum(["loss_expiry", "loss_damage", "return_supplier"]),
      reason: z.string().trim().min(3, "informe o motivo").max(200),
    })
    .safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const ctx = await getContext();
  const { error } = await ctx.supabase.rpc("write_off_batch", {
    p_company: ctx.company.id, p_batch: parsed.data.batch_id, p_quantity: parsed.data.quantity ?? null,
    p_type: parsed.data.type, p_reason: parsed.data.reason,
  });
  if (error) return dbError(error);
  revalidatePath(`/produtos/${parsed.data.product_id}`);
  revalidatePath("/validade");
  return { ok: true, message: "Baixa registrada." };
}
