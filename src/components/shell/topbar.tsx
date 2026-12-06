"use client";
import Link from "next/link";
import { useState } from "react";
import { Bell, Building2, ChevronDown, LogOut } from "lucide-react";
import { signOut, switchCompany } from "@/lib/actions/auth";
import { ROLE_LABEL, type Role } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";

export function Topbar({
  user, role, companies, currentCompanyId, alertCount, planName, trialDaysLeft, showAlerts,
}: {
  user: { name: string; email: string };
  role: Role;
  companies: { id: string; name: string; role: Role }[];
  currentCompanyId: string;
  alertCount: number;
  planName: string;
  trialDaysLeft: number | null;
  showAlerts: boolean;
}) {
  const [menu, setMenu] = useState(false);
  return (
    <header className="no-print sticky top-0 z-10 flex h-14 items-center justify-end gap-3 border-b border-gray-200 bg-white/80 px-4 backdrop-blur lg:px-8">
      {trialDaysLeft !== null && (
        <Badge tone={trialDaysLeft <= 3 ? "orange" : "brand"} className="hidden sm:inline-flex">
          Teste {planName}: {trialDaysLeft} {trialDaysLeft === 1 ? "dia" : "dias"} restantes
        </Badge>
      )}
      {showAlerts && (
        <Link href="/alertas" className="relative rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800" aria-label="Alertas">
          <Bell className="size-4" />
          {alertCount > 0 && <span className="absolute right-1 top-1 size-2 rounded-full bg-red-500 ring-2 ring-white" />}
        </Link>
      )}
      <div className="relative">
        <button onClick={() => setMenu((v) => !v)} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-gray-100">
          <div className="flex size-7 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="hidden text-left sm:block">
            <p className="text-xs font-medium leading-tight">{user.name}</p>
            <p className="text-[11px] leading-tight text-gray-500">{ROLE_LABEL[role]}</p>
          </div>
          <ChevronDown className="size-3.5 text-gray-400" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
            <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg animate-slide-up">
              <p className="truncate px-2.5 py-1.5 text-xs text-gray-500">{user.email}</p>
              {companies.length > 1 && (
                <div className="border-t border-gray-100 py-1">
                  <p className="px-2.5 py-1 text-[11px] uppercase tracking-wider text-gray-400">Empresas</p>
                  {companies.map((c) => (
                    <button
                      key={c.id}
                      disabled={c.id === currentCompanyId}
                      onClick={() => switchCompany(c.id)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-gray-100 disabled:bg-brand-50 disabled:text-brand-700"
                    >
                      <Building2 className="size-3.5" />
                      <span className="truncate">{c.name}</span>
                    </button>
                  ))}
                </div>
              )}
              <button onClick={() => signOut()} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-red-600 hover:bg-red-50">
                <LogOut className="size-3.5" /> Sair
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
