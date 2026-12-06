"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote, CreditCard, Loader2, Minus, PackageSearch, Plus, Printer, QrCode, ScanBarcode, Trash2, Wallet, X,
} from "lucide-react";
import { toast } from "sonner";
import { createSale, posLookup, type LookupItem, type SaleInput } from "@/lib/actions/pos";
import { money, qty as fmtQty, PAYMENT_LABEL, dateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { AuthorizeModal } from "@/components/pos/authorize-modal";
import { CashPanel } from "./cash-panel";

type Line = { product: LookupItem; quantity: number; discount: number };
type Method = "cash" | "pix" | "credit_card" | "debit_card";
type Payment = { method: Method; amount: string };
type Receipt = {
  number: number; total: number; change: number; subtotal: number; discount: number; at: string;
  lines: { name: string; quantity: number; unit: string; price: number; total: number }[];
  payments: { method: Method; amount: number }[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const METHODS: { method: Method; icon: typeof Banknote; key: string }[] = [
  { method: "cash", icon: Banknote, key: "1" },
  { method: "pix", icon: QrCode, key: "2" },
  { method: "debit_card", icon: CreditCard, key: "3" },
  { method: "credit_card", icon: CreditCard, key: "4" },
];

export function Terminal({
  session, company, operator, maxDiscountPct, canAuthorize,
}: {
  session: { id: string; opened_at: string; register: string };
  company: { name: string };
  operator: string;
  maxDiscountPct: number;
  canAuthorize: boolean;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LookupItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [saleDiscount, setSaleDiscount] = useState("");
  const [paying, setPaying] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customerDoc, setCustomerDoc] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const requestId = useRef<string>(crypto.randomUUID());
  const searchRef = useRef<HTMLInputElement>(null);

  const totals = useMemo(() => {
    const subtotal = round2(lines.reduce((s, l) => s + round2(l.quantity * l.product.sale_price), 0));
    const itemDisc = round2(lines.reduce((s, l) => s + (l.discount || 0), 0));
    const sd = round2(Number(saleDiscount) || 0);
    const total = round2(subtotal - itemDisc - sd);
    const discountPct = subtotal > 0 ? ((itemDisc + sd) / subtotal) * 100 : 0;
    const paid = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const cash = round2(payments.filter((p) => p.method === "cash").reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const change = round2(Math.max(0, paid - total));
    return { subtotal, itemDisc, saleDisc: sd, total, discountPct, paid, cash, change, remaining: round2(Math.max(0, total - paid)) };
  }, [lines, saleDiscount, payments]);

  const needsAuth = totals.discountPct > maxDiscountPct + 1e-9 && !canAuthorize;

  const resetSale = useCallback(() => {
    setLines([]); setSaleDiscount(""); setPayments([]); setPaying(false); setCustomerDoc("");
    requestId.current = crypto.randomUUID();
    setTimeout(() => searchRef.current?.focus(), 50);
  }, []);

  const addProduct = useCallback((p: LookupItem, quantity = 1) => {
    if (p.sellable_qty <= 0) {
      toast.error(p.expired_qty > 0 ? `${p.name}: apenas lotes vencidos — venda bloqueada.` : `${p.name}: sem estoque.`);
      return;
    }
    setLines((prev) => {
      const i = prev.findIndex((l) => l.product.id === p.id);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...next[i], quantity: round2(next[i].quantity + quantity) };
        return next;
      }
      return [...prev, { product: p, quantity, discount: 0 }];
    });
    setResults(null);
    setQuery("");
    // qualquer mudança no carrinho gera uma nova venda (nova chave de idempotência)
    requestId.current = crypto.randomUUID();
  }, []);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    let text = query.trim();
    if (!text) return;
    let mult = 1;
    const m = text.match(/^(\d+(?:[.,]\d+)?)\s*[*xX]\s*(.+)$/); // "3*7891000..." ou "0,5x arroz"
    if (m) { mult = Number(m[1].replace(",", ".")); text = m[2]; }
    setSearching(true);
    const r = await posLookup(text);
    setSearching(false);
    if (!r.ok) return toast.error(r.error);
    const items = r.data ?? [];
    const exact = items.find((i) => i.barcode === text || i.sku === text);
    if (exact) return addProduct(exact, mult);
    if (items.length === 1) return addProduct(items[0], mult);
    if (items.length === 0) { toast.error("Produto não encontrado."); setQuery(""); return; }
    setResults(items);
  }

  const updateLine = (id: string, patch: Partial<Line>) => {
    setLines((prev) => prev.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));
    requestId.current = crypto.randomUUID();
  };
  const removeLine = (id: string) => {
    setLines((prev) => prev.filter((l) => l.product.id !== id));
    requestId.current = crypto.randomUUID();
  };

  function startPayment() {
    if (!lines.length) return toast.error("Adicione itens à venda.");
    if (totals.total < 0) return toast.error("Desconto maior que o total.");
    setPaying(true);
    if (!payments.length) setPayments([{ method: "cash", amount: totals.total.toFixed(2) }]);
  }

  function addPayment(method: Method) {
    setPayments((p) => [...p, { method, amount: totals.remaining > 0 ? totals.remaining.toFixed(2) : "" }]);
  }

  async function finalize(auth?: { email: string; pin: string }) {
    if (totals.paid < totals.total) return toast.error(`Falta receber ${money(totals.remaining)}.`);
    const nonCash = payments.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount || 0), 0);
    if (nonCash > totals.total + 1e-9) return toast.error("Cartão/PIX não podem exceder o total (troco só em dinheiro).");
    if (needsAuth && !auth) { setAuthOpen(true); return; }

    const payload: SaleInput = {
      client_request_id: requestId.current,
      session_id: session.id,
      items: lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity, discount: l.discount || 0 })),
      discount: totals.saleDisc,
      payments: payments.filter((p) => Number(p.amount) > 0).map((p) => ({ method: p.method, amount: Number(p.amount) })),
      customer_document: customerDoc.replace(/\D/g, "") || undefined,
      authorizer_email: auth?.email,
      authorizer_pin: auth?.pin,
    };
    setSubmitting(true);
    const r = await createSale(payload).catch(() => ({ ok: false as const, error: "Falha de conexão. Tente finalizar novamente — a venda não será duplicada.", code: "NET" }));
    setSubmitting(false);
    if (!r.ok) {
      if (r.code === "AUTH_REQUIRED" || r.code === "AUTH_INVALID") {
        setAuthOpen(true);
        if (r.code === "AUTH_INVALID") toast.error(r.error);
        return;
      }
      return toast.error(r.error, { duration: 8000 });
    }
    setAuthOpen(false);
    const d = r.data!;
    setReceipt({
      number: d.number, total: d.total, change: d.change, subtotal: totals.subtotal, discount: round2(totals.itemDisc + totals.saleDisc),
      at: new Date().toISOString(),
      lines: lines.map((l) => ({ name: l.product.name, quantity: l.quantity, unit: l.product.unit, price: l.product.sale_price, total: round2(l.quantity * l.product.sale_price - (l.discount || 0)) })),
      payments: payload.payments as { method: Method; amount: number }[],
    });
    if (d.duplicate) toast.info("Esta venda já havia sido registrada (proteção contra duplicidade).");
    resetSale();
  }

  // atalhos de teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F4") { e.preventDefault(); startPayment(); }
      if (e.key === "F8" && paying) { e.preventDefault(); finalize(); }
      if (e.key === "Escape") setResults(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
      <div className="flex min-h-[70vh] flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">{session.register} <span className="ml-1 text-sm font-normal text-gray-500">· {operator} · aberto em {dateTime(session.opened_at)}</span></h1>
            <p className="text-xs text-gray-500">Atalhos: F2 buscar · F4 pagar · F8 finalizar · use 3*código para quantidade</p>
          </div>
          <CashPanel sessionId={session.id} />
        </div>

        <form onSubmit={search} className="relative">
          <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-gray-400" />
          <Input
            ref={searchRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Leia o código de barras ou digite o nome do produto e pressione Enter"
            className="h-12 pl-11 text-base"
            aria-label="Buscar produto"
          />
          {searching && <Loader2 className="absolute right-3 top-1/2 size-5 -translate-y-1/2 animate-spin text-gray-400" />}
          {results && (
            <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg animate-slide-up">
              <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2 text-xs text-gray-500">
                {results.length} produtos encontrados <button type="button" onClick={() => setResults(null)}><X className="size-3.5" /></button>
              </div>
              <ul className="max-h-80 overflow-y-auto">
                {results.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => addProduct(p)} disabled={p.sellable_qty <= 0}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50">
                      <span><span className="font-medium">{p.name}</span><span className="ml-2 text-xs text-gray-500">{p.barcode}</span></span>
                      <span className="shrink-0 text-right">
                        <span className="font-semibold tabular">{money(p.sale_price)}</span>
                        <span className="block text-xs text-gray-500 tabular">{fmtQty(p.sellable_qty)} {p.unit} disp.{p.expired_qty > 0 ? ` · ${fmtQty(p.expired_qty)} vencido` : ""}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>

        <Card className="flex-1 overflow-hidden">
          {lines.length === 0 ? (
            <div className="flex h-full min-h-72 flex-col items-center justify-center text-center text-gray-400">
              <PackageSearch className="size-10" />
              <p className="mt-2 text-sm">Caixa livre. Leia o primeiro produto.</p>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50/60 text-left text-xs text-gray-500">
                <tr><th className="px-4 py-2">#</th><th className="px-2 py-2">Produto</th><th className="px-2 py-2 text-center">Qtd.</th><th className="px-2 py-2 text-right">Unit.</th><th className="px-2 py-2 text-right">Desc. R$</th><th className="px-2 py-2 text-right">Total</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((l, i) => {
                  const over = l.quantity > l.product.sellable_qty;
                  const step = l.product.unit === "un" ? 1 : 0.1;
                  return (
                    <tr key={l.product.id} className={cn(over && "bg-red-50/60")}>
                      <td className="px-4 py-2.5 text-gray-400 tabular">{i + 1}</td>
                      <td className="px-2 py-2.5">
                        <p className="font-medium">{l.product.name}</p>
                        <p className={cn("text-xs", over ? "text-red-600" : "text-gray-500")}>
                          {over ? `Estoque vendável insuficiente (${fmtQty(l.product.sellable_qty)} ${l.product.unit})` : l.product.barcode}
                        </p>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center justify-center gap-1">
                          <button className="rounded-md p-1 hover:bg-gray-100" onClick={() => l.quantity - step > 0 ? updateLine(l.product.id, { quantity: round2(l.quantity - step) }) : removeLine(l.product.id)} aria-label="Diminuir"><Minus className="size-3.5" /></button>
                          <input className="w-16 rounded-md border border-gray-200 px-1 py-1 text-center tabular" type="number" min="0" step={l.product.unit === "un" ? 1 : 0.001}
                            value={l.quantity} onChange={(e) => updateLine(l.product.id, { quantity: Math.max(0, Number(e.target.value)) })} aria-label="Quantidade" />
                          <button className="rounded-md p-1 hover:bg-gray-100" onClick={() => updateLine(l.product.id, { quantity: round2(l.quantity + step) })} aria-label="Aumentar"><Plus className="size-3.5" /></button>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular">{money(l.product.sale_price)}</td>
                      <td className="px-2 py-2.5 text-right">
                        <input className="w-20 rounded-md border border-gray-200 px-1.5 py-1 text-right tabular" type="number" min="0" step="0.01"
                          value={l.discount || ""} placeholder="0,00" onChange={(e) => updateLine(l.product.id, { discount: Math.max(0, Number(e.target.value)) })} aria-label="Desconto do item" />
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold tabular">{money(round2(l.quantity * l.product.sale_price - (l.discount || 0)))}</td>
                      <td className="px-3 py-2.5"><button onClick={() => removeLine(l.product.id)} className="rounded-md p-1 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label="Remover"><Trash2 className="size-4" /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card className="flex h-fit flex-col xl:sticky xl:top-20">
        <div className="space-y-2 p-5 text-sm">
          <Row label="Subtotal" value={money(totals.subtotal)} />
          <Row label="Descontos nos itens" value={`− ${money(totals.itemDisc)}`} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-gray-500">Desconto no total</span>
            <input type="number" min="0" step="0.01" value={saleDiscount} onChange={(e) => { setSaleDiscount(e.target.value); requestId.current = crypto.randomUUID(); }}
              className="w-28 rounded-md border border-gray-200 px-2 py-1 text-right tabular" placeholder="0,00" aria-label="Desconto no total" />
          </div>
          {totals.discountPct > 0 && (
            <p className={cn("text-xs", needsAuth ? "text-amber-700" : "text-gray-500")}>
              Desconto de {totals.discountPct.toFixed(1)}%{needsAuth ? ` — acima de ${maxDiscountPct}%, requer autorização do supervisor.` : ""}
            </p>
          )}
          <div className="flex items-end justify-between border-t border-gray-100 pt-3">
            <span className="font-medium">Total</span>
            <span className="text-3xl font-semibold tracking-tight tabular">{money(totals.total)}</span>
          </div>
        </div>

        {!paying ? (
          <div className="space-y-2 border-t border-gray-100 p-5">
            <Button size="lg" className="w-full" onClick={startPayment} disabled={!lines.length}><Wallet className="size-4" />Receber pagamento (F4)</Button>
            <Button variant="ghost" className="w-full" onClick={resetSale} disabled={!lines.length}>Limpar venda</Button>
          </div>
        ) : (
          <div className="space-y-3 border-t border-gray-100 p-5">
            <div className="grid grid-cols-2 gap-2">
              {METHODS.map(({ method, icon: Icon }) => (
                <button key={method} onClick={() => addPayment(method)} className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm hover:border-brand-300 hover:bg-brand-50">
                  <Icon className="size-4 text-gray-500" />{PAYMENT_LABEL[method]}
                </button>
              ))}
            </div>
            <ul className="space-y-2">
              {payments.map((p, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="w-32 text-sm">{PAYMENT_LABEL[p.method]}</span>
                  <input type="number" min="0" step="0.01" value={p.amount} autoFocus={i === payments.length - 1}
                    onChange={(e) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    className="h-9 flex-1 rounded-md border border-gray-200 px-2 text-right tabular" aria-label={`Valor ${PAYMENT_LABEL[p.method]}`} />
                  <button onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} className="rounded-md p-1 text-gray-400 hover:text-red-600" aria-label="Remover pagamento"><X className="size-4" /></button>
                </li>
              ))}
            </ul>
            <div className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm">
              <Row label="Recebido" value={money(totals.paid)} />
              {totals.remaining > 0 && <Row label="Falta" value={money(totals.remaining)} className="font-semibold text-red-600" />}
              {totals.change > 0 && <Row label="Troco" value={money(totals.change)} className="text-base font-semibold text-emerald-700" />}
            </div>
            <Input value={customerDoc} onChange={(e) => setCustomerDoc(e.target.value)} placeholder="CPF/CNPJ do cliente (opcional)" inputMode="numeric" />
            <Button size="lg" variant="success" className="w-full" loading={submitting} onClick={() => finalize()} disabled={totals.paid < totals.total}>
              Finalizar venda (F8)
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => setPaying(false)}>Voltar aos itens</Button>
          </div>
        )}
      </Card>

      <AuthorizeModal open={authOpen} onClose={() => setAuthOpen(false)} pending={submitting}
        reason={`Desconto de ${totals.discountPct.toFixed(1)}% excede o limite do operador (${maxDiscountPct}%).`}
        onConfirm={(email, pin) => finalize({ email, pin })} />

      <Modal open={!!receipt} onClose={() => setReceipt(null)} title={`Venda nº ${receipt?.number ?? ""} concluída`} size="sm">
        {receipt && (
          <>
            {receipt.change > 0 && <p className="mb-3 rounded-lg bg-emerald-50 p-3 text-center text-emerald-800">Troco: <b className="text-xl tabular">{money(receipt.change)}</b></p>}
            <div id="receipt" className="receipt-print font-mono text-xs leading-relaxed">
              <p className="text-center font-bold">{company.name}</p>
              <p className="text-center">COMPROVANTE DE VENDA — NÃO É DOCUMENTO FISCAL</p>
              <p className="text-center">Venda nº {receipt.number} · {dateTime(receipt.at)}</p>
              <p className="text-center">{session.register} · Operador: {operator}</p>
              <hr className="my-2 border-dashed" />
              {receipt.lines.map((l, i) => (
                <div key={i}>
                  <p>{l.name}</p>
                  <p className="flex justify-between"><span>{fmtQty(l.quantity)} {l.unit} x {money(l.price)}</span><span>{money(l.total)}</span></p>
                </div>
              ))}
              <hr className="my-2 border-dashed" />
              <p className="flex justify-between"><span>Subtotal</span><span>{money(receipt.subtotal)}</span></p>
              {receipt.discount > 0 && <p className="flex justify-between"><span>Descontos</span><span>− {money(receipt.discount)}</span></p>}
              <p className="flex justify-between font-bold"><span>TOTAL</span><span>{money(receipt.total)}</span></p>
              {receipt.payments.map((p, i) => <p key={i} className="flex justify-between"><span>{PAYMENT_LABEL[p.method]}</span><span>{money(p.amount)}</span></p>)}
              {receipt.change > 0 && <p className="flex justify-between"><span>Troco</span><span>{money(receipt.change)}</span></p>}
              <hr className="my-2 border-dashed" />
              <p className="text-center">Obrigado pela preferência!</p>
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => window.print()}><Printer className="size-4" />Imprimir</Button>
              <Button className="flex-1" autoFocus onClick={() => { setReceipt(null); searchRef.current?.focus(); }}>Nova venda</Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between", className)}>
      <span className="text-gray-500">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}
