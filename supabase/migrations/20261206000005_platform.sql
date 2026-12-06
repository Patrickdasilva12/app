-- =============================================================================
-- Mercado Inteligente — 0005: tempo real, storage, agendamentos e privilégios
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Realtime: as tabelas abaixo emitem eventos (respeitando RLS) para o front
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  alter publication supabase_realtime add table
    public.sales, public.alerts, public.products, public.product_batches, public.stock_movements, public.cash_sessions;
end $$;

-- ---------------------------------------------------------------------------
-- Storage: fotos de produtos. Caminho obrigatório: <company_id>/<arquivo>
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('product-images', 'product-images', true, 2097152, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do nothing;

    execute $p$
      create policy "product images: upload by company" on storage.objects for insert to authenticated
      with check (bucket_id = 'product-images'
                  and public.has_permission(((storage.foldername(name))[1])::uuid, 'products.write'))
    $p$;
    execute $p$
      create policy "product images: update by company" on storage.objects for update to authenticated
      using (bucket_id = 'product-images'
             and public.has_permission(((storage.foldername(name))[1])::uuid, 'products.write'))
    $p$;
    execute $p$
      create policy "product images: delete by company" on storage.objects for delete to authenticated
      using (bucket_id = 'product-images'
             and public.has_permission(((storage.foldername(name))[1])::uuid, 'products.write'))
    $p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Rotina diária: recalcula alertas de validade/estoque de todas as empresas
-- (requer a extensão pg_cron habilitada no projeto Supabase)
-- ---------------------------------------------------------------------------
create or replace function public.refresh_all_alerts()
returns void language plpgsql security definer set search_path = public as $$
declare c record;
begin
  for c in select id from public.companies loop
    perform public._refresh_alerts(c.id, null);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mercado-refresh-alerts', '5 3 * * *', 'select public.refresh_all_alerts()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Privilégios finais de execução
--  * funções públicas de negócio: authenticated
--  * funções internas (prefixo "_", gatilhos, auditoria, rotinas): ninguém via API
-- ---------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.proname like '\_%' or f.proname like 'tg\_%'
       or f.proname in ('write_audit', 'handle_new_user', 'refresh_all_alerts') then
      execute format('revoke execute on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
