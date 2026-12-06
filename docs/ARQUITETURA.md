# Mercado Inteligente: arquitetura

## 1. Visão geral

```
Navegador (React 19)
  │  Server Components renderizam os dados; Client Components só para interação
  │  Realtime (postgres_changes filtrado por company_id) → router.refresh()
  ▼
Next.js 16 (servidor)
  ├─ proxy.ts ............ renova a sessão Supabase e protege rotas
  ├─ Server Components ... leem via PostgREST com o JWT do usuário
  ├─ Server Actions ...... validam com zod e chamam funções SQL (RPC)
  └─ /api/assistant ...... Claude + ferramentas que chamam as mesmas RPCs
  ▼
Supabase
  ├─ Auth (e-mail/senha, confirmação obrigatória)
  ├─ PostgreSQL: RLS em todas as tabelas + funções SECURITY DEFINER com checagem explícita
  ├─ Realtime (publicação de vendas, alertas, produtos, lotes, movimentações, caixas)
  ├─ Storage (bucket product-images, pasta por empresa)
  └─ pg_cron (recalcula alertas diariamente)
```

**Princípio central:** o banco é a fonte da verdade e o guardião das regras. O frontend nunca decide preço, estoque, permissão ou plano. Ele só exibe e envia intenções. Mesmo uma chamada direta à API do Supabase com o token de um usuário esbarra nas mesmas regras.

## 2. Multiempresa e isolamento

- Toda tabela de negócio tem `company_id`.
- **RLS** em todas as tabelas, com as funções auxiliares `is_member(company)` e `has_permission(company, perm)`. Ambas consultam `memberships` do usuário autenticado (`auth.uid()`).
- **Chaves estrangeiras compostas** `(company_id, id)` impedem, por exemplo, que uma venda da empresa A referencie um produto da empresa B, mesmo dentro de uma função privilegiada.
- Funções `SECURITY DEFINER` recebem `p_company` e começam com `assert_permission(p_company, ...)`. Funções internas (`_*`, `tg_*`) não são executáveis pelo papel `authenticated`.
- O usuário pode pertencer a várias empresas e alternar entre elas (`profiles.current_company_id`).
- Testes automatizados cobrem leitura, inserção, RPC, FK e painel cruzados entre empresas.

## 3. Funções e permissões

| Permissão | Proprietário | Admin | Gerente | Caixa | Estoquista |
|---|:-:|:-:|:-:|:-:|:-:|
| painel, relatórios, financeiro, IA, auditoria | ✓ | ✓ | ✓ | | |
| produtos: ver | ✓ | ✓ | ✓ | ✓ | ✓ |
| produtos: editar, entrada, ajuste, descarte | ✓ | ✓ | ✓ | | ✓ |
| PDV: vender, operar o próprio caixa | ✓ | ✓ | ✓ | ✓ | |
| autorizar descontos e cancelamentos (PIN) | ✓ | ✓ | ✓ | | |
| fornecedores: ver; pedidos de compra | ✓ | ✓ | ✓ | | ✓ |
| alertas | ✓ | ✓ | ✓ | | ✓ |
| equipe, configurações | ✓ | ✓ | | | |

A matriz vive em `public.role_permissions`. O arquivo `src/lib/permissions.ts` é um espelho usado só para montar menus e botões. Regras adicionais:

- só o proprietário cria ou altera administradores;
- a empresa sempre mantém ao menos um proprietário ativo;
- ninguém altera o próprio acesso.

## 4. Modelo de dados (principais tabelas)

| Tabela | Papel |
|---|---|
| `plans`, `companies`, `company_settings` | assinatura, recursos do plano, regras da operação |
| `profiles`, `memberships`, `invitations` | usuários, vínculo com empresa e função, convites |
| `categories`, `brands`, `suppliers`, `products` | cadastros |
| `product_batches` | **lotes**: código, fabricação, validade, quantidade inicial e atual, custo |
| `stock_movements` | **histórico imutável** de toda mudança de estoque (quantidade com sinal, saldo após) |
| `purchase_orders`, `purchase_order_items` | pedidos de compra e recebimento |
| `cash_registers`, `cash_sessions`, `cash_movements` | caixas, abertura/fechamento, sangria/suprimento |
| `sales`, `sale_items`, `sale_item_batches`, `sale_payments` | venda, itens, **de quais lotes saiu cada item**, pagamentos |
| `expenses` | despesas fixas para lucro líquido |
| `alerts` | central de alertas (deduplicados por `dedupe_key`) |
| `audit_logs` | auditoria |

Views com `security_invoker` (respeitam RLS): `products_overview`, `movements_overview`, `sales_overview`.

### Regras de estoque e consistência

- O saldo real está em `product_batches.quantity_current`. `products.stock_qty` é um cache.
- Nenhum dos dois pode ser alterado diretamente: privilégios de coluna bloqueiam. Só as funções `receive_stock`, `count_batch`, `write_off_batch`, `create_sale` e `cancel_sale` mexem no estoque, e **cada alteração grava uma linha em `stock_movements`** com o saldo resultante.
- O custo médio ponderado é recalculado a cada entrada. `cost_price` não é editável após a criação.
- Teste de consistência: soma dos lotes = saldo do produto = soma das movimentações = `balance_after` da última movimentação.

### Venda (`create_sale`)

Tudo acontece em uma transação:

1. Bloqueia a sessão de caixa do operador.
2. Valida itens, preços (sempre do banco) e descontos. Desconto acima de `cashier_max_discount_pct` exige supervisor (e-mail + PIN).
3. **FEFO**: aloca cada item nos lotes de validade mais próxima, **pulando lotes vencidos**. Se só houver saldo vencido, a venda é recusada informando quantas unidades estão vencidas.
4. Grava os itens, a alocação por lote, as movimentações e os pagamentos (dinheiro, PIX, crédito, débito; pagamento dividido). Troco só existe em dinheiro.
5. Idempotência: o mesmo `client_request_id` devolve a venda já criada (clique duplo ou rede instável).

`cancel_sale` exige autorização, devolve exatamente aos lotes de origem, estorna o caixa e gera alerta e auditoria.

### Caixa

Esperado em dinheiro = abertura + recebido em dinheiro − troco + suprimentos − sangrias. No fechamento, a diferença é registrada. Se for relevante, gera alerta de divergência.

### Autorização de supervisor

O PIN é armazenado como hash bcrypt (`pgcrypto`). A coluna não é legível pela API, nem por gestores. Após 5 falhas em 10 minutos, a autorização fica bloqueada. Toda tentativa recusada fica na auditoria.

## 5. Validade

| Status | Regra (configurável por empresa) |
|---|---|
| Verde | vence depois do prazo de atenção (padrão 30 dias) |
| Amarelo | dentro do prazo de atenção |
| Laranja | dentro do prazo crítico (padrão 7 dias) |
| Vermelho | vencido: **bloqueado no PDV** |

`expiry_overview` calcula, por lote:

- giro diário;
- quantidade que deve sobrar no vencimento ao ritmo atual;
- ordem FEFO;
- ação sugerida: vender primeiro, fazer promoção ou retirar e descartar.

O descarte (`write_off_batch`) gera movimentação de perda, que alimenta o relatório de perdas.

## 6. Alertas

- **Calculados** (estoque baixo, zerado, validade em atenção, crítica, vencido): recalculados a cada operação de estoque, pelo pg_cron diário e ao abrir o painel se tiverem mais de 30 minutos. Resolvem-se sozinhos quando a condição deixa de existir.
- **Eventos** (venda cancelada, divergência de estoque ou de caixa): ficam abertos até serem marcados como lidos.
- Chegam em tempo real pelo Supabase Realtime, com o contador no menu.

## 7. Planos

| Plano | Preço | Recursos | Usuários |
|---|---|---|---|
| Básico | R$ 99/mês | produtos, estoque, validade | 3 |
| Profissional | R$ 199/mês | + PDV, fornecedores e compras, relatórios, alertas automáticos | 10 |
| Premium | R$ 349/mês | + assistente de IA, previsão de reposição, análises avançadas | ilimitado |

- Os recursos ficam em `plans.features`.
- As funções do banco chamam `assert_feature`, que gera o erro `P0402`. A interface mostra o aviso de upgrade.
- Novas empresas começam com 14 dias de teste no Premium.
- As colunas `billing_*` estão reservadas para integrar um gateway de cobrança recorrente.

## 8. Assistente de IA

- Rota `POST /api/assistant`, só no servidor. A chave `ANTHROPIC_API_KEY` nunca vai ao navegador.
- Verifica a permissão `ai.use`, o recurso `ai` do plano e um limite de 12 perguntas por minuto por usuário.
- Usa o Tool Runner do SDK `@anthropic-ai/sdk` com ferramentas tipadas por zod (`src/lib/ai/tools.ts`):
  - resumo do painel;
  - validade por lote;
  - sugestão de reposição;
  - produtos parados;
  - produtos com prejuízo;
  - relatório financeiro por período;
  - desempenho por produto;
  - padrões de venda;
  - atividades incomuns;
  - busca de produtos;
  - alertas abertos.
- **Cada ferramenta chama o banco com a sessão do próprio usuário.** O modelo só vê o que aquele usuário poderia ver, da empresa ativa.
- O prompt de sistema proíbe números que não vieram das ferramentas e informa a data de hoje no fuso da empresa.
- Configuração:
  - modelo `claude-opus-5-5` (pode ser trocado em `ANTHROPIC_MODEL`);
  - pensamento adaptativo;
  - esforço médio;
  - **fallback de servidor ativado** (`fallbacks: "default"`): se o modelo principal estiver sobrecarregado, a própria API atende com um modelo alternativo em vez de falhar.
- Recusas do modelo e erros (limite de taxa, autenticação, indisponibilidade) viram mensagens claras para o usuário.

## 9. Segurança: resumo

- RLS em 100% das tabelas; privilégios de coluna para saldo e custo; `anon` sem acesso a tabelas.
- Sem `service_role` na aplicação. Nenhuma chave secreta com prefixo `NEXT_PUBLIC_`.
- Validação dupla: zod nas Server Actions e regras no banco (checks, FKs, funções).
- Cabeçalhos de segurança no `next.config.ts` (X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy).
- Auditoria automática por trigger para:
  - produtos, fornecedores, despesas, lotes, configurações e caixas;
  - eventos de venda, caixa, equipe e autorizações.

## 10. Paleta dos gráficos

Validada para daltonismo e contraste sobre fundo branco:

- faturamento: `#5b36f2` (roxo da marca);
- lucro: `#0a8f6c` (verde).

Cores de status (verde, amarelo, laranja, vermelho) aparecem sempre com rótulo de texto, nunca só pela cor.

## 11. Próximas etapas sugeridas

1. Emissão fiscal (NFC-e/SAT) via provedor homologado, integrada ao `create_sale`.
2. Gateway de cobrança recorrente (Stripe, Pagar.me ou Asaas) preenchendo `billing_*` e `subscription_status` por webhook.
3. Envio de e-mail de convite (Supabase Auth `inviteUserByEmail` numa Edge Function com `service_role`, isolada da aplicação).
4. Tipos gerados do banco (`supabase gen types typescript`) para tipar todas as consultas.
5. Testes end-to-end (Playwright) dos fluxos de PDV e estoque.
6. Leitor de balança e etiquetas de peso variável (EAN-13 com prefixo 2).
7. Modo offline do PDV com fila de vendas idempotentes (já suportado pelo `client_request_id`).
