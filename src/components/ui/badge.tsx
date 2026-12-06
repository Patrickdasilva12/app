import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Tone = "gray" | "green" | "yellow" | "orange" | "red" | "brand" | "blue";

const tones: Record<Tone, string> = {
  gray: "bg-gray-100 text-gray-700 ring-gray-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  yellow: "bg-amber-50 text-amber-700 ring-amber-200",
  orange: "bg-orange-50 text-orange-700 ring-orange-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  brand: "bg-brand-50 text-brand-700 ring-brand-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
};

export function Badge({ tone = "gray", children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export const EXPIRY_TONE: Record<string, Tone> = { green: "green", yellow: "yellow", orange: "orange", red: "red" };
export const EXPIRY_LABEL: Record<string, string> = {
  green: "No prazo",
  yellow: "Próximo do vencimento",
  orange: "Vencimento muito próximo",
  red: "Vencido",
};
