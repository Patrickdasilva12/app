"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getBrowserClient } from "@/lib/supabase/client";

const TABLES = ["sales", "products", "product_batches", "stock_movements", "alerts", "cash_sessions"] as const;

/**
 * Assina as mudanças da empresa no Supabase Realtime (RLS aplicado) e
 * recarrega os dados do servidor da tela atual. Assim o painel, estoque e
 * alertas refletem vendas de outros caixas em segundos.
 */
export function RealtimeRefresh({ companyId, notifyAlerts }: { companyId: string; notifyAlerts: boolean }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const supabase = getBrowserClient();
    const channel = supabase.channel(`company:${companyId}`);
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      // agrupa rajadas (uma venda gera vários eventos) em um único refresh
      timer.current = setTimeout(() => router.refresh(), 700);
    };
    for (const table of TABLES) {
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `company_id=eq.${companyId}` }, (payload: { eventType: string; new: unknown }) => {
        if (notifyAlerts && table === "alerts" && payload.eventType === "INSERT") {
          const a = payload.new as { title: string; message: string; severity: string };
          if (a.severity !== "info") toast.warning(a.title, { description: a.message });
        }
        schedule();
      });
    }
    channel.subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [companyId, notifyAlerts, router]);

  return null;
}
