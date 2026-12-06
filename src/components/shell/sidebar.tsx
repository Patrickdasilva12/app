"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeftRight, BarChart3, Bell, CalendarClock, ClipboardList, LayoutDashboard, Menu, Package, Receipt,
  ScanBarcode, Settings, ShieldCheck, ShoppingBasket, Sparkles, Truck, Users, Wallet, X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavItem } from "./nav";

const ICONS = {
  ArrowLeftRight, BarChart3, Bell, CalendarClock, ClipboardList, LayoutDashboard, Package, Receipt,
  ScanBarcode, Settings, ShieldCheck, Sparkles, Truck, Users, Wallet,
} as const;

export function Sidebar({ items, companyName, alertCount }: { items: NavItem[]; companyName: string; alertCount: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const sections = [...new Set(items.map((i) => i.section))];

  const nav = (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {sections.map((section) => (
        <div key={section}>
          <p className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-gray-400">{section}</p>
          <ul className="space-y-0.5">
            {items.filter((i) => i.section === section).map((item) => {
              const Icon = ICONS[item.icon as keyof typeof ICONS];
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors",
                      active ? "bg-brand-50 font-medium text-brand-700" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900",
                    )}
                  >
                    <Icon className={cn("size-4", active ? "text-brand-600" : "text-gray-400 group-hover:text-gray-600")} />
                    <span className="flex-1">{item.label}</span>
                    {item.href === "/alertas" && alertCount > 0 && (
                      <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold leading-4 text-white tabular">{alertCount}</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const brand = (
    <div className="flex h-14 items-center gap-2 border-b border-gray-100 px-4">
      <div className="rounded-lg bg-brand-600 p-1.5 text-white"><ShoppingBasket className="size-4" /></div>
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-tight">Mercado Inteligente</p>
        <p className="truncate text-xs text-gray-500">{companyName}</p>
      </div>
    </div>
  );

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="no-print fixed left-3 top-3 z-30 rounded-lg border border-gray-200 bg-white p-2 shadow-sm lg:hidden"
        aria-label="Abrir menu"
      >
        <Menu className="size-4" />
      </button>
      <aside className="no-print fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-gray-200 bg-white lg:flex">
        {brand}
        {nav}
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-gray-900/40 animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-white shadow-xl animate-slide-up">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-4 text-gray-400" aria-label="Fechar menu"><X className="size-4" /></button>
            {brand}
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
