import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Executado sempre que o usuário entra (login, cadastro sem confirmação ou
 * retorno do link de e-mail): libera convites pendentes e, no primeiro acesso
 * de quem se cadastrou como cliente, cria o mercado informado no cadastro.
 */
export async function finishAuth(supabase: SupabaseClient) {
  await supabase.rpc("accept_invitations");
  await supabase.rpc("complete_signup");
}
