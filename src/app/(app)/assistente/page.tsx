import { getContext } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Forbidden, UpgradeRequired } from "@/components/ui/forbidden";
import { Chat } from "./chat";

export const metadata = { title: "Assistente IA" };

export default async function AssistantPage() {
  const ctx = await getContext();
  if (!ctx.can("ai.use")) return <Forbidden />;
  if (!ctx.hasFeature("ai")) return <UpgradeRequired feature="Assistente de IA" />;
  const configured = Boolean(process.env.ANTHROPIC_API_KEY);
  return (
    <>
      <PageHeader
        title="Assistente de IA"
        description="Pergunte sobre vendas, estoque, validade e finanças. As respostas usam somente dados reais do seu mercado, consultados no momento da pergunta."
      />
      <Chat configured={configured} />
    </>
  );
}
