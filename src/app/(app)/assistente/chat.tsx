"use client";
import { useEffect, useRef, useState } from "react";
import { Send, Sparkles, RotateCcw, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Markdown } from "./markdown";

type Msg = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Quanto vendi hoje e como está comparado a ontem?",
  "Quais produtos preciso comprar esta semana e em que quantidade?",
  "Quais lotes correm risco de vencer sem vender? Sugira promoções.",
  "Quais produtos estão parados há mais de 30 dias?",
  "Algum produto está dando prejuízo?",
  "Houve alguma movimentação incomum nos últimos 30 dias?",
  "Gere um relatório do mês passado: faturamento, lucro e despesas.",
  "Em quais dias e horários eu mais vendo?",
];

export function Chat({ configured }: { configured: boolean }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), [messages, loading]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || loading) return;
    const next = [...messages, { role: "user" as const, content: q }];
    setMessages(next);
    setInput("");
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-20) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.answer) throw new Error(body.error ?? "Não foi possível obter resposta.");
      setMessages([...next, { role: "assistant", content: body.answer }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro de comunicação.");
      setMessages(messages);
      setInput(q);
    } finally {
      setLoading(false);
    }
  }

  if (!configured) {
    return (
      <Card className="p-6 text-sm text-gray-600">
        O assistente ainda não foi configurado neste servidor. O administrador do sistema deve definir a variável de ambiente
        <code className="mx-1 rounded bg-gray-100 px-1">ANTHROPIC_API_KEY</code> (nunca no navegador) e reiniciar a aplicação.
      </Card>
    );
  }

  return (
    <Card className="flex h-[calc(100vh-13rem)] min-h-[28rem] flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {messages.length === 0 && (
          <div className="mx-auto max-w-2xl py-6 text-center">
            <div className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><Sparkles className="size-5" /></div>
            <p className="font-medium text-gray-900">Como posso ajudar na gestão hoje?</p>
            <p className="mt-1 text-sm text-gray-500">Os números vêm direto do banco de dados da sua empresa. Quando não houver dados, o assistente dirá isso.</p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-left text-sm text-gray-700 transition hover:border-brand-300 hover:bg-brand-50/50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end"><div className="max-w-[80%] rounded-2xl rounded-br-sm bg-brand-600 px-4 py-2 text-sm text-white whitespace-pre-wrap">{m.content}</div></div>
          ) : (
            <div key={i} className="flex gap-3">
              <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600"><Sparkles className="size-4" /></div>
              <div className="min-w-0 max-w-[90%] rounded-2xl rounded-tl-sm border border-gray-100 bg-gray-50 px-4 py-2"><Markdown text={m.content} /></div>
            </div>
          ),
        )}
        {loading && (
          <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="size-4 animate-spin" /> Consultando os dados do mercado…</div>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(input); }} className="flex items-end gap-2 border-t border-gray-100 p-3">
        {messages.length > 0 && (
          <Button type="button" variant="ghost" size="md" onClick={() => { setMessages([]); setError(null); }} disabled={loading} title="Nova conversa"><RotateCcw className="size-4" /></Button>
        )}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input); } }}
          rows={1}
          maxLength={4000}
          placeholder="Pergunte algo sobre o seu mercado…"
          className="max-h-32 min-h-9 flex-1 resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
        <Button type="submit" loading={loading} disabled={!input.trim()}><Send className="size-4" /> Enviar</Button>
      </form>
    </Card>
  );
}
