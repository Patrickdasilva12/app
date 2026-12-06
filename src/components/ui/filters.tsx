"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Input, Select } from "./input";

/** Barra de filtros sincronizada com a URL (compartilhável e com voltar/avançar). */
export function useQueryState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!("pagina" in patch)) next.delete("pagina");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  return { params, set };
}

export function SearchInput({ param = "q", placeholder }: { param?: string; placeholder: string }) {
  const { params, set } = useQueryState();
  const [value, setValue] = useState(params.get(param) ?? "");
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get(param) ?? "") !== value) set({ [param]: value });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} className="pl-8" />
    </div>
  );
}

export function FilterSelect({ param, children, className }: { param: string; children: ReactNode; className?: string }) {
  const { params, set } = useQueryState();
  return (
    <Select value={params.get(param) ?? ""} onChange={(e) => set({ [param]: e.target.value })} className={className ?? "w-auto"}>
      {children}
    </Select>
  );
}

export function DateRange({ from, to }: { from: string; to: string }) {
  const { set } = useQueryState();
  return (
    <div className="flex items-center gap-2">
      <Input type="date" defaultValue={from} onChange={(e) => e.target.value && set({ de: e.target.value })} className="w-auto" aria-label="Data inicial" />
      <span className="text-xs text-gray-400">até</span>
      <Input type="date" defaultValue={to} onChange={(e) => e.target.value && set({ ate: e.target.value })} className="w-auto" aria-label="Data final" />
    </div>
  );
}

export function Pagination({ page, pageSize, total }: { page: number; pageSize: number; total: number }) {
  const { set } = useQueryState();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-xs text-gray-500">
      <span className="tabular">{total} registros</span>
      <div className="flex items-center gap-2">
        <button disabled={page <= 1} onClick={() => set({ pagina: String(page - 1) })} className="rounded-md border border-gray-200 px-2 py-1 disabled:opacity-40">Anterior</button>
        <span className="tabular">{page} / {pages}</span>
        <button disabled={page >= pages} onClick={() => set({ pagina: String(page + 1) })} className="rounded-md border border-gray-200 px-2 py-1 disabled:opacity-40">Próxima</button>
      </div>
    </div>
  );
}
