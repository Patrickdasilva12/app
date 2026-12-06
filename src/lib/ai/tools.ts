import "server-only";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { AppContext } from "@/lib/auth";

/**
 * Ferramentas do assistente. Cada uma chama uma função do PostgreSQL COM A
 * SESSÃO DO USUÁRIO: as mesmas regras de RLS, permissão e plano valem para a IA.
 * O modelo nunca recebe acesso livre ao banco — só estas consultas, só desta empresa.
 */
export function buildTools(ctx: AppContext) {
  const cid = ctx.company.id;
  const db = ctx.supabase;
  const out = (data: unknown, limit = 60) => {
    const rows = Array.isArray(data) ? data.slice(0, limit) : data;
    const note = Array.isArray(data) && data.length > limit ? { aviso: `mostrando ${limit} de ${data.length} linhas` } : {};
    return JSON.stringify({ ...note, dados: rows });
  };
  const fail = (msg: string) => JSON.stringify({ erro: msg });
  const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Data no formato AAAA-MM-DD");

  return [
    betaZodTool({
      name: "resumo_painel",
      description: "Faturamento, lucro estimado e nº de vendas de hoje, ontem, semana e mês (com períodos anteriores para comparação), contagens de estoque baixo/zerado, lotes a vencer/vencidos, valor em risco, mais vendidos e menor saída (30 dias), série diária de 30 dias e formas de pagamento do mês.",
      inputSchema: z.object({}),
      run: async () => {
        const { data, error } = await db.rpc("dashboard_summary", { p_company: cid });
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "validade_lotes",
      description: "Lotes com validade: produto, lote, dias para vencer, quantidade, status (green/yellow/orange/red), giro diário, quantidade que deve sobrar no vencimento pelo giro atual e ação recomendada (promoção, vender primeiro, retirar). Use para vencimento, risco de perda e promoções.",
      inputSchema: z.object({ apenas_em_risco: z.boolean().describe("true para omitir lotes dentro do prazo (green)") }),
      run: async ({ apenas_em_risco }) => {
        const { data, error } = await db.rpc("expiry_overview", { p_company: cid });
        if (error) return fail(error.message);
        return out(apenas_em_risco ? (data ?? []).filter((r: { status: string }) => r.status !== "green") : data, 80);
      },
    }),
    betaZodTool({
      name: "sugestao_reposicao",
      description: "Previsão de reposição: estoque vendável, vendas 7 e 30 dias, média diária ponderada, dias de cobertura, quantidade já pedida e quantidade sugerida de compra com custo estimado e prioridade (urgente/alta/média/baixa).",
      inputSchema: z.object({ dias_cobertura: z.number().int().min(1).max(180).optional().describe("Dias de estoque desejados; padrão da empresa se omitido") }),
      run: async ({ dias_cobertura }) => {
        const { data, error } = await db.rpc("replenishment_suggestions", { p_company: cid, p_cover_days: dias_cobertura ?? null });
        return error ? fail(error.message) : out(data, 80);
      },
    }),
    betaZodTool({
      name: "produtos_parados",
      description: "Produtos com estoque e sem vendas há N dias, com valor imobilizado a custo.",
      inputSchema: z.object({ dias: z.number().int().min(1).max(365) }),
      run: async ({ dias }) => {
        const { data, error } = await db.rpc("stagnant_products", { p_company: cid, p_days: dias });
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "produtos_com_prejuizo",
      description: "Produtos com preço de venda abaixo do custo médio, ou vendidos abaixo do custo (descontos) nos últimos N dias, com receita, custo e lucro.",
      inputSchema: z.object({ dias: z.number().int().min(1).max(365) }),
      run: async ({ dias }) => {
        const { data, error } = await db.rpc("loss_making_products", { p_company: cid, p_days: dias });
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "relatorio_financeiro",
      description: "Faturamento, CMV, lucro bruto, margem, despesas, perdas, lucro líquido estimado, ticket médio, cancelamentos, formas de pagamento e série diária num período.",
      inputSchema: z.object({ de: dateArg, ate: dateArg }),
      run: async ({ de, ate }) => {
        const { data, error } = await db.rpc("report_financial", { p_company: cid, p_from: de, p_to: ate });
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "desempenho_produtos",
      description: "Por produto, num período: quantidade vendida, receita, custo, lucro e margem. Ordenado por receita.",
      inputSchema: z.object({ de: dateArg, ate: dateArg, limite: z.number().int().min(1).max(200).optional() }),
      run: async ({ de, ate, limite }) => {
        const { data, error } = await db.rpc("report_products", { p_company: cid, p_from: de, p_to: ate });
        return error ? fail(error.message) : out(data, limite ?? 40);
      },
    }),
    betaZodTool({
      name: "padroes_de_venda",
      description: "Padrões de venda por dia da semana (1=segunda … 7=domingo), por hora e por categoria nos últimos N dias.",
      inputSchema: z.object({ dias: z.number().int().min(7).max(365) }),
      run: async ({ dias }) => {
        const { data, error } = await db.rpc("sales_patterns", { p_company: cid, p_days: dias });
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "atividades_incomuns",
      description: "Detecção de anomalias: grandes ajustes/perdas de estoque, taxa de cancelamento por operador, diferenças de caixa, dias com faturamento fora do padrão (z-score) e vendas com desconto acima de 15%.",
      inputSchema: z.object({ dias: z.number().int().min(1).max(365) }),
      run: async ({ dias }) => {
        const { data, error } = await db.rpc("unusual_activity", { p_company: cid, p_days: dias });
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "buscar_produtos",
      description: "Busca produtos por nome, código de barras ou SKU: estoque, mínimo, custo médio, preço, margem, próxima validade e quantidade vencida.",
      inputSchema: z.object({ termo: z.string().min(1).max(80) }),
      run: async ({ termo }) => {
        const safe = termo.replace(/[%,()*]/g, " ").trim();
        const { data, error } = await db.from("products_overview")
          .select("id, name, barcode, sku, unit, stock_qty, min_stock, cost_price, sale_price, margin_pct, stock_status, next_expiry, expired_qty, category_name, supplier_name, location")
          .eq("company_id", cid).or(`name.ilike.%${safe}%,barcode.eq.${safe},sku.eq.${safe}`).limit(25);
        return error ? fail(error.message) : out(data);
      },
    }),
    betaZodTool({
      name: "alertas_abertos",
      description: "Alertas abertos (estoque baixo/zerado, validade, cancelamentos, divergências).",
      inputSchema: z.object({}),
      run: async () => {
        const { data, error } = await db.from("alerts").select("type, severity, title, message, created_at")
          .eq("company_id", cid).is("resolved_at", null).order("created_at", { ascending: false }).limit(60);
        return error ? fail(error.message) : out(data);
      },
    }),
  ];
}
