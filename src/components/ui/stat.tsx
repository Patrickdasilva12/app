import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/cn";
import { variation } from "@/lib/format";
import { Card } from "./card";

export function StatCard({
  label, value, icon, current, previous, previousLabel, hint, tone = "default",
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  current?: number;
  previous?: number;
  previousLabel?: string;
  hint?: ReactNode;
  tone?: "default" | "warning" | "danger";
}) {
  const hasDelta = current !== undefined && previous !== undefined;
  const delta = hasDelta ? variation(current!, previous!) : 0;
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        {icon && (
          <span className={cn("rounded-lg p-1.5",
            tone === "danger" ? "bg-red-50 text-red-600" : tone === "warning" ? "bg-amber-50 text-amber-600" : "bg-brand-50 text-brand-600")}>
            {icon}
          </span>
        )}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-gray-900 tabular">{value}</p>
      {hasDelta && (
        <p className="mt-1 flex items-center gap-1 text-xs text-gray-500">
          <span className={cn("inline-flex items-center gap-0.5 font-medium tabular",
            delta > 0.5 ? "text-emerald-600" : delta < -0.5 ? "text-red-600" : "text-gray-500")}>
            {delta > 0.5 ? <ArrowUpRight className="size-3.5" /> : delta < -0.5 ? <ArrowDownRight className="size-3.5" /> : <Minus className="size-3.5" />}
            {Math.abs(delta).toFixed(1)}%
          </span>
          vs {previousLabel}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </Card>
  );
}
