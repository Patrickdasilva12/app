const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const num = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const pct = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const money = (v: number | string | null | undefined) => brl.format(Number(v ?? 0));
export const qty = (v: number | string | null | undefined) => num.format(Number(v ?? 0));
export const percent = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "—" : `${pct.format(Number(v))}%`;

export function date(v: string | Date | null | undefined) {
  if (!v) return "—";
  // datas puras (YYYY-MM-DD) não devem sofrer conversão de fuso
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split("-");
    return `${d}/${m}/${y}`;
  }
  return new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export function dateTime(v: string | Date | null | undefined) {
  if (!v) return "—";
  return new Date(v).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function variation(current: number, previous: number) {
  if (!previous) return current > 0 ? 100 : 0;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export const PAYMENT_LABEL: Record<string, string> = {
  cash: "Dinheiro",
  pix: "PIX",
  credit_card: "Cartão de crédito",
  debit_card: "Cartão de débito",
};

export const MOVEMENT_LABEL: Record<string, string> = {
  entry: "Entrada",
  sale: "Venda",
  sale_cancel: "Estorno de venda",
  adjustment_in: "Ajuste (+)",
  adjustment_out: "Ajuste (−)",
  loss_expiry: "Perda por vencimento",
  loss_damage: "Perda por avaria",
  return_supplier: "Devolução ao fornecedor",
};

export const UNITS = ["un", "kg", "g", "l", "ml", "cx", "pct", "dz"] as const;

export function todayISO(tz = "America/Sao_Paulo") {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
}

export function addDaysISO(iso: string, days: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Instante UTC (ISO) do início do dia `iso` (YYYY-MM-DD) no fuso `tz`. */
export function zonedDayStart(iso: string, tz = "America/Sao_Paulo") {
  const [y, m, d] = iso.split("-").map(Number);
  const noon = new Date(Date.UTC(y, m - 1, d, 12));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(noon);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const offsetMin = (Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - noon.getTime()) / 60000;
  return new Date(Date.UTC(y, m - 1, d) - offsetMin * 60000).toISOString();
}

/** Dias inteiros (arredondados para cima) até uma data; nunca negativo. */
export function daysUntil(iso: string, now: number = Date.now()) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 86_400_000));
}
