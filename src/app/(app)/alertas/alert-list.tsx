"use client";
import Link from "next/link";
import { AlertOctagon, AlertTriangle, CheckCheck, Info, RefreshCw } from "lucide-react";
import { markAlertsRead, refreshAlerts } from "@/lib/actions/alerts";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/ui/use-action";

type Alert = { id: string; type: string; severity: "info" | "warning" | "critical"; title: string; message: string; product_id: string | null; read_at: string | null; created_at: string };

const ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info };
const COLOR = { critical: "text-red-600 bg-red-50", warning: "text-amber-600 bg-amber-50", info: "text-sky-600 bg-sky-50" };
const SEV_LABEL = { critical: "Crítico", warning: "Atenção", info: "Informativo" };

export function AlertList({ alerts }: { alerts: Alert[] }) {
  const read = useAction(markAlertsRead);
  const refresh = useAction(refreshAlerts);
  const unread = alerts.filter((a) => !a.read_at).map((a) => a.id);
  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 p-3">
        <p className="text-xs text-gray-500">Estoque e validade se resolvem sozinhos quando a situação é corrigida. Eventos (cancelamentos, divergências) somem ao marcar como lidos.</p>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="secondary" onClick={() => refresh.run()} loading={refresh.pending}><RefreshCw className="size-3.5" />Recalcular</Button>
          <Button size="sm" variant="secondary" disabled={!unread.length} onClick={() => read.run(unread)} loading={read.pending}><CheckCheck className="size-3.5" />Marcar todos como lidos</Button>
        </div>
      </div>
      <ul className="divide-y divide-gray-100">
        {alerts.length === 0 && <li className="py-14 text-center text-sm text-gray-500">Nenhum alerta aberto.</li>}
        {alerts.map((a) => {
          const Icon = ICON[a.severity];
          return (
            <li key={a.id} className={cn("flex items-start gap-3 px-5 py-3.5", !a.read_at && "bg-brand-50/30")}>
              <span className={cn("rounded-lg p-1.5", COLOR[a.severity])}><Icon className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900">
                  {a.title} <span className="ml-1 text-xs font-normal text-gray-500">· {SEV_LABEL[a.severity]}</span>
                  {!a.read_at && <span className="ml-2 inline-block size-1.5 rounded-full bg-brand-500 align-middle" />}
                </p>
                <p className="text-sm text-gray-600">{a.message}</p>
                <p className="mt-0.5 text-xs text-gray-400">{dateTime(a.created_at)}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                {a.product_id && <Link href={`/produtos/${a.product_id}`} className="rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50">Ver produto</Link>}
                {!a.read_at && <button onClick={() => read.run([a.id])} className="rounded-md px-2 py-1 text-xs text-gray-500 hover:bg-gray-100">Marcar como lido</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
