"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { finishAuth } from "@/lib/supabase/finish-auth";
import { authErrorMessage, supabaseConfigError } from "@/lib/supabase/config";
import { dbError, zodError, type ActionResult } from "./result";

const credentials = z.object({
  email: z.string().trim().toLowerCase().email("e-mail inválido"),
  password: z.string().min(8, "mínimo de 8 caracteres").max(72),
});

export async function signIn(input: { email: string; password: string }): Promise<ActionResult> {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const cfg = supabaseConfigError();
  if (cfg) return { ok: false, error: cfg };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { ok: false, error: authErrorMessage(error) };
  await finishAuth(supabase);
  redirect("/dashboard");
}

const cnpjField = z
  .string()
  .transform((v) => v.replace(/\D/g, ""))
  .refine((v) => v === "" || v.length === 14, "CNPJ deve ter 14 dígitos");

const signUpSchema = credentials
  .extend({
    name: z.string().trim().min(2, "informe seu nome").max(120),
    invited: z.boolean(),
    companyName: z.string().trim().max(160),
    cnpj: cnpjField,
  })
  .refine((v) => v.invited || v.companyName.length >= 2, { message: "informe o nome do mercado", path: ["companyName"] });

export async function signUp(input: z.input<typeof signUpSchema>): Promise<ActionResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const { email, password, name, invited, companyName, cnpj } = parsed.data;
  const cfg = supabaseConfigError();
  if (cfg) return { ok: false, error: cfg };
  const supabase = await createClient();
  const origin = (await headers()).get("origin") ?? "";
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: invited ? { full_name: name } : { full_name: name, company_name: companyName, company_cnpj: cnpj || null },
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });
  if (error) return { ok: false, error: authErrorMessage(error) };
  // com "Confirm email" ligado, o Supabase não revela e-mails já cadastrados: devolve usuário sem identidades
  if (data.user && data.user.identities?.length === 0) return { ok: false, error: "Este e-mail já tem cadastro. Use Entrar." };
  if (!data.session) {
    return { ok: true, message: "Conta criada! Confirme seu e-mail pelo link enviado para entrar." };
  }
  await finishAuth(supabase);
  redirect("/dashboard");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function createCompany(input: { name: string; cnpj?: string }): Promise<ActionResult> {
  const parsed = z
    .object({
      name: z.string().trim().min(2, "informe o nome do mercado").max(160),
      cnpj: z
        .string()
        .transform((v) => v.replace(/\D/g, ""))
        .refine((v) => v === "" || v.length === 14, "CNPJ deve ter 14 dígitos")
        .optional(),
    })
    .safeParse(input);
  if (!parsed.success) return zodError(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_company", { p_name: parsed.data.name, p_cnpj: parsed.data.cnpj || null });
  if (error) return dbError(error);
  redirect("/dashboard");
}

export async function switchCompany(companyId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_current_company", { p_company: companyId });
  if (error) return dbError(error);
  redirect("/dashboard");
}
