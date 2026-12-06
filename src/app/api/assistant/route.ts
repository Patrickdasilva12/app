import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { buildTools } from "@/lib/ai/tools";
import { todayISO } from "@/lib/format";

export const maxDuration = 120;

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) }))
    .min(1)
    .max(20)
    .refine((m) => m[m.length - 1].role === "user", "a última mensagem deve ser do usuário"),
});

// limite simples por usuário (por instância). Em produção use Redis/Upstash.
const hits = new Map<string, number[]>();
function rateLimited(userId: string) {
  const now = Date.now();
  const list = (hits.get(userId) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(userId, list);
  return list.length > 12;
}

export async function POST(req: Request) {
  const ctx = await getContext();
  if (!ctx.can("ai.use")) return NextResponse.json({ error: "Seu perfil não tem acesso ao assistente." }, { status: 403 });
  if (!ctx.hasFeature("ai")) return NextResponse.json({ error: "O assistente de IA faz parte do plano Premium." }, { status: 402 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "Assistente não configurado: defina ANTHROPIC_API_KEY no servidor." }, { status: 503 });
  if (rateLimited(ctx.user.id)) return NextResponse.json({ error: "Muitas perguntas em sequência. Aguarde um minuto." }, { status: 429 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requisição inválida." }, { status: 400 });

  const today = todayISO(ctx.timezone);
  const system = `Você é o assistente de gestão do "Mercado Inteligente" para o mercado "${ctx.company.name}".
Hoje é ${today} (fuso ${ctx.timezone}). Responda sempre em português do Brasil.

Regras invioláveis:
- Todo número que você citar deve vir de uma ferramenta chamada nesta conversa. Nunca estime, invente ou "arredonde para dar exemplo". Se os dados não existirem ou a ferramenta retornar vazio/erro, diga isso claramente.
- Use as ferramentas sempre que a pergunta envolver números do mercado. Para períodos ("hoje", "esta semana", "mês passado") calcule as datas a partir de hoje.
- Lucro é sempre "lucro estimado": receita menos custo dos lotes vendidos; o líquido também desconta despesas e perdas registradas.
- Ao recomendar promoções, compras ou ações, explique a base (ex.: giro diário, dias para vencer, cobertura) e deixe claro que é uma sugestão para o gestor decidir.
- Formato: direto, com listas ou tabelas curtas em Markdown, valores em R$ no padrão brasileiro. Comece pela resposta; detalhes depois.`;

  const client = new Anthropic();
  try {
    const final = await client.beta.messages.toolRunner({
      model: MODEL,
      max_tokens: 16000,
      max_iterations: 10,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      system,
      tools: buildTools(ctx),
      messages: parsed.data.messages,
    });

    if (final.stop_reason === "refusal") {
      return NextResponse.json({ error: "O assistente não pôde responder a esta solicitação. Reformule a pergunta." }, { status: 422 });
    }
    const text = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    return NextResponse.json({ answer: text || "Não consegui gerar uma resposta. Tente reformular a pergunta." });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "Limite da API de IA atingido. Tente em instantes." }, { status: 429 });
    if (error instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: "Chave da API de IA inválida no servidor." }, { status: 503 });
    if (error instanceof Anthropic.APIError) {
      console.error("assistant api error", error.status, error.message);
      return NextResponse.json({ error: "Serviço de IA indisponível no momento." }, { status: 502 });
    }
    console.error("assistant error", error);
    return NextResponse.json({ error: "Erro inesperado no assistente." }, { status: 500 });
  }
}
