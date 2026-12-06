# Mercado Inteligente

SaaS multiempresa de gestão para supermercados, mercados, mercearias e minimercados: estoque com lotes e validade, frente de caixa (PDV), fornecedores e compras, relatórios financeiros, central de alertas em tempo real, equipe com permissões, auditoria e assistente de IA que responde com os dados reais do mercado.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Supabase (Auth, PostgreSQL, RLS, Realtime, Storage) · Anthropic Claude API.

A arquitetura, o modelo de dados e as decisões de segurança estão em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

---

## 1. Pré-requisitos

- Node.js 20.9+ e npm
- Uma conta no [Supabase](https://supabase.com) (o plano gratuito serve para desenvolvimento)
- Uma chave da API da Anthropic, para o assistente de IA (opcional; o restante do sistema funciona sem ela)
- Opcional, para os testes do banco: PostgreSQL 15+ com `psql` (ou a Supabase CLI)

## 2. Configurar o Supabase

1. Crie um projeto em <https://supabase.com/dashboard>.
2. **Extensões** (Database › Extensions): habilite `pg_cron` **antes** de aplicar as migrations. Ele agenda a atualização diária dos alertas de validade. Sem ele o sistema funciona, mas os alertas só são recalculados quando alguém abre o painel ou faz uma operação. `pgcrypto` já vem habilitada.
3. **Aplique as migrations** de `supabase/migrations/`, em ordem (`0001` → `0006`). Escolha um caminho:
   - Supabase CLI:
     ```bash
     npx supabase link --project-ref SEU_PROJECT_REF
     ```
     ```bash
     npx supabase db push
     ```
   - Ou cole cada arquivo, na ordem, no **SQL Editor** do painel e execute.
4. **Auth** (Authentication › URL Configuration):
   - *Site URL*: `http://localhost:3000` em desenvolvimento, o domínio real em produção.
   - *Redirect URLs*: adicione `http://localhost:3000/auth/callback` e `https://SEU-DOMINIO/auth/callback`.
   - Mantenha a **confirmação de e-mail ativada**: convites de equipe só são aceitos para e-mails confirmados.
5. **Realtime**: a migration `0005` já adiciona as tabelas à publicação `supabase_realtime`. Confira em Database › Publications.
6. **Storage**: a migration `0005` cria o bucket `product-images` com políticas por empresa.

## 3. Variáveis de ambiente

```bash
cp .env.example .env.local
```

| Variável | Onde obter | Exposta ao navegador? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase › Project Settings › API | sim (é pública) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase › Project Settings › API (`anon`/publishable) | sim (é pública; a segurança está no RLS) |
| `ANTHROPIC_API_KEY` | <https://console.anthropic.com> › API Keys | **não**: usada só na rota `/api/assistant` |
| `ANTHROPIC_MODEL` | opcional; padrão `claude-opus-5-5` | não |

> A aplicação **não usa** a `service_role` key. Toda operação roda com a sessão do usuário, e o banco aplica as regras de acesso. Nunca coloque chaves secretas em variáveis `NEXT_PUBLIC_*`.

## 4. Rodar

```bash
npm install
```
```bash
npm run dev
```

Abra <http://localhost:3000>, crie uma conta, confirme o e-mail e cadastre o mercado. A empresa começa com **14 dias de teste no plano Premium**, com todos os recursos liberados.

Produção:

```bash
npm run build && npm start
```

Na Vercel, importe o repositório e cadastre as mesmas variáveis de ambiente. A rota do assistente usa `maxDuration = 120`.

## 5. Testes do banco de dados

Os testes de integração aplicam todas as migrations num PostgreSQL limpo, sem Supabase, usando um stub de `auth`. Eles verificam:

- isolamento entre empresas;
- permissões por função;
- FEFO e bloqueio de lotes vencidos;
- idempotência de vendas;
- descontos e cancelamentos com PIN de supervisor;
- fechamento de caixa;
- auditoria;
- consistência entre estoque, lotes e movimentações.

```bash
PGHOST=localhost PGPORT=5432 PGUSER=postgres ./supabase/tests/run.sh
```

A saída termina com `>>> TODOS OS TESTES PASSARAM`. O script cria e recria o banco `mercado_test`. Para usar outro nome, defina `TEST_DB`.

## 6. Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | build de produção (inclui checagem de tipos) |
| `npm run lint` | ESLint |
| `npx next typegen` | gera os tipos de rotas (`PageProps<"/rota">`), útil antes de `npx tsc --noEmit` |

## 7. Estrutura

```
src/
  app/
    (auth)/            login e cadastro
    (app)/             área logada: painel, pdv, produtos, validade, movimentações, alertas,
                       vendas, fornecedores, compras, relatórios, despesas, assistente,
                       equipe, auditoria, configurações
    api/assistant/     rota do assistente de IA (server-only)
    auth/callback/     troca do código de confirmação de e-mail
    onboarding/        criação da empresa / aceite de convites
  components/          UI, gráficos, shell (menu, topo, realtime), PDV
  lib/
    actions/           Server Actions (validação com zod → funções do banco)
    ai/                ferramentas do assistente
    supabase/          clientes do servidor, do navegador e do proxy
    auth.ts            contexto da requisição (usuário, empresa, função, plano)
  proxy.ts             renovação de sessão e proteção de rotas
supabase/
  migrations/          esquema, segurança/RLS, regras de negócio, análises, plataforma, views
  tests/               testes de integração do banco
docs/ARQUITETURA.md
```
