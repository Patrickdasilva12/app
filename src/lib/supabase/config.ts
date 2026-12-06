import "server-only";

/** Retorna uma mensagem se as variáveis do Supabase estiverem ausentes ou com os valores de exemplo. */
export function supabaseConfigError(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!url || !key)
    return "Supabase não configurado: crie o arquivo .env.local (copie do .env.example) com NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY e reinicie o npm run dev.";
  if (url.includes("SEU-PROJETO") || key.includes("sua-anon-key"))
    return "O .env.local ainda tem os valores de exemplo. Cole a URL e a chave anon do seu projeto (Supabase › Project Settings › API) e reinicie o npm run dev.";
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(url))
    return `NEXT_PUBLIC_SUPABASE_URL parece inválida ("${url}"). O formato é https://xxxx.supabase.co, sem /rest/v1 no final.`;
  return null;
}

type AuthErr = { message: string; code?: string; status?: number; name?: string };

/** Traduz erros do Supabase Auth para mensagens claras em português. */
export function authErrorMessage(e: AuthErr): string {
  const code = e.code ?? "";
  const msg = e.message ?? "";
  if (e.name === "AuthRetryableFetchError" || e.status === 0 || /fetch failed|ENOTFOUND|ECONNREFUSED/i.test(msg))
    return "Não foi possível conectar ao Supabase. Confira NEXT_PUBLIC_SUPABASE_URL no .env.local e sua internet.";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos.";
  if (code === "email_not_confirmed" || /email not confirmed/i.test(msg))
    return "Seu e-mail ainda não foi confirmado. Abra o link que enviamos (veja também a caixa de spam).";
  if (code === "user_already_exists" || /already registered/i.test(msg)) return "Este e-mail já tem cadastro. Use Entrar.";
  if (code === "over_email_send_rate_limit" || /rate limit/i.test(msg))
    return "Limite de envio de e-mails do Supabase atingido (o servidor de e-mail gratuito envia poucos por hora). Aguarde, ou desative “Confirm email” em Authentication › Sign In / Providers › Email para testar.";
  if (code === "signup_disabled" || /signups not allowed/i.test(msg)) return "Novos cadastros estão desativados no Supabase (Authentication › Sign In / Providers).";
  if (code === "weak_password") return "Senha fraca: use ao menos 8 caracteres, misturando letras e números.";
  if (code === "email_address_invalid") return "E-mail inválido ou não aceito pelo Supabase.";
  if (/invalid api key|no api key/i.test(msg)) return "Chave do Supabase inválida: confira NEXT_PUBLIC_SUPABASE_ANON_KEY no .env.local.";
  if (/database error/i.test(msg))
    return "Erro no banco ao criar o usuário: as migrations de supabase/migrations provavelmente não foram aplicadas (todas, em ordem).";
  return `Erro do Supabase: ${msg}`;
}
