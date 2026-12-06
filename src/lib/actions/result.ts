import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";

export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; code?: string };

/** Converte erros do Postgres/PostgREST em mensagens claras para o usuário. */
export function dbError(error: PostgrestError | null | undefined): ActionResult<never> {
  const msg = error?.message ?? "Erro inesperado.";
  if (error?.code === "42501") return { ok: false, error: "Você não tem permissão para esta operação." };
  if (error?.code === "23505") return { ok: false, error: "Já existe um registro com esses dados (código de barras, SKU ou nome duplicado)." };
  if (error?.code === "23503") return { ok: false, error: "Registro relacionado inválido ou em uso." };
  if (error?.code === "23514") return { ok: false, error: "Valor fora das regras permitidas." };
  if (error?.code === "P0402") return { ok: false, error: msg, code: "PLAN" };
  if (error?.code === "P0401") return { ok: false, error: msg, code: "AUTH_REQUIRED" };
  if (error?.code === "P0409") return { ok: false, error: msg, code: "STOCK" };
  return { ok: false, error: msg };
}

export function zodError(e: z.ZodError): ActionResult<never> {
  const first = e.issues[0];
  return { ok: false, error: first ? `${first.path.join(".") || "Dados"}: ${first.message}` : "Dados inválidos." };
}

/** Converte "" em undefined antes de validar campos opcionais de formulário. */
export const opt = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), schema.optional());

export const money = z.coerce.number().min(0, "não pode ser negativo").max(10_000_000);
export const positive = z.coerce.number().positive("deve ser maior que zero").max(10_000_000);
export const uuid = z.string().uuid("identificador inválido");
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data inválida");
