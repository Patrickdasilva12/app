import { cn } from "@/lib/cn";

/** Lista com barras horizontais (magnitude, uma só cor) — legível e acessível. */
export function BarList({
  items, format, className,
}: {
  items: { label: string; value: number; sub?: string }[];
  format: (v: number) => string;
  className?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  return (
    <ul className={cn("space-y-2.5", className)}>
      {items.map((i) => (
        <li key={i.label} className="text-sm">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <span className="truncate text-gray-700">{i.label}</span>
            <span className="shrink-0 font-medium text-gray-900 tabular">
              {format(i.value)} {i.sub && <span className="font-normal text-gray-400">{i.sub}</span>}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-gray-100">
            <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
