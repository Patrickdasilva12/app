import { Badge, type Tone } from "@/components/ui/badge";

const MAP: Record<string, [string, Tone]> = {
  draft: ["Rascunho", "gray"],
  sent: ["Enviado", "blue"],
  partial: ["Recebido parcial", "yellow"],
  received: ["Recebido", "green"],
  cancelled: ["Cancelado", "red"],
};

export function PoStatusBadge({ status }: { status: string }) {
  const [label, tone] = MAP[status] ?? [status, "gray"];
  return <Badge tone={tone}>{label}</Badge>;
}
