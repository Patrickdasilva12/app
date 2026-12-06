"use client";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money } from "@/lib/format";

// paleta validada (CVD + contraste) — ver docs/ARQUITETURA.md
export const SERIES = { revenue: "#5b36f2", profit: "#0a8f6c" };

type Point = { date: string; revenue: number; profit: number; count: number };

export function RevenueChart({ data, height = 260 }: { data: Point[]; height?: number }) {
  const rows = data.map((d) => ({ ...d, revenue: Number(d.revenue), profit: Number(d.profit), label: d.date.slice(8, 10) + "/" + d.date.slice(5, 7) }));
  return (
    <div>
      <div className="mb-3 flex gap-4 text-xs text-gray-600">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: SERIES.revenue }} />Faturamento</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: SERIES.profit }} />Lucro estimado</span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={rows} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES.revenue} stopOpacity={0.18} />
              <stop offset="100%" stopColor={SERIES.revenue} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#f1f1f4" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#6b7280" }} interval="preserveStartEnd" minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: "#6b7280" }}
            tickFormatter={(v: number) => (v >= 1000 ? `R$ ${(v / 1000).toFixed(1)}k` : `R$ ${v}`)} />
          <Tooltip
            cursor={{ stroke: "#d1d5db" }}
            contentStyle={{ borderRadius: 10, border: "1px solid #e5e7eb", fontSize: 12, boxShadow: "0 4px 12px rgb(0 0 0 / 0.06)" }}
            formatter={(v, name) => [money(Number(v)), name === "revenue" ? "Faturamento" : "Lucro estimado"]}
            labelFormatter={(l, p) => `${l} · ${p?.[0]?.payload?.count ?? 0} vendas`}
          />
          <Area type="monotone" dataKey="revenue" stroke={SERIES.revenue} strokeWidth={2} fill="url(#gRev)" activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} />
          <Area type="monotone" dataKey="profit" stroke={SERIES.profit} strokeWidth={2} fill="transparent" activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
