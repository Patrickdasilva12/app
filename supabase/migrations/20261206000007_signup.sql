-- =============================================================================
-- Cadastro em uma etapa: o formulário de cadastro envia o nome do mercado e o
-- CNPJ nos metadados do usuário (Supabase Auth). Na primeira entrada (logo após
-- o cadastro ou após confirmar o e-mail) esta função cria a empresa.
-- Idempotente e segura contra chamadas concorrentes.
-- =============================================================================
create or replace function public.complete_signup()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_meta jsonb;
  v_name text;
  v_cnpj text;
begin
  if v_uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;

  -- serializa chamadas simultâneas do mesmo usuário (duas abas, clique duplo)
  perform 1 from public.profiles where user_id = v_uid for update;

  select raw_user_meta_data into v_meta from auth.users where id = v_uid for update;
  v_name := nullif(trim(coalesce(v_meta->>'company_name', '')), '');
  v_cnpj := nullif(regexp_replace(coalesce(v_meta->>'company_cnpj', ''), '\D', '', 'g'), '');
  if v_cnpj is not null and length(v_cnpj) <> 14 then v_cnpj := null; end if;

  if v_name is null then return null; end if;

  -- os dados do mercado são usados uma única vez
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'company_name' - 'company_cnpj' where id = v_uid;

  -- quem já entrou numa empresa (ex.: por convite) não ganha outra automaticamente
  if exists (select 1 from public.memberships where user_id = v_uid and active) then return null; end if;
  if length(v_name) < 2 or length(v_name) > 160 then return null; end if;

  return public.create_company(v_name, v_cnpj);
end $$;

revoke execute on function public.complete_signup() from public, anon;
grant execute on function public.complete_signup() to authenticated;
