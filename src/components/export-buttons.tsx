"use client";
import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export type ExportColumn = { key: string; label: string; type?: "money" | "number" | "percent" | "text" | "date" };
export type ExportSheet = { name: string; columns: ExportColumn[]; rows: Record<string, unknown>[] };

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

function cellText(v: unknown, type?: ExportColumn["type"]) {
  if (v === null || v === undefined || v === "") return "—";
  if (type === "money") return brl.format(Number(v));
  if (type === "number") return nf.format(Number(v));
  if (type === "percent") return `${nf.format(Number(v))}%`;
  if (type === "date" && typeof v === "string") return new Date(v.length === 10 ? v + "T12:00:00" : v).toLocaleDateString("pt-BR");
  return String(v);
}

/** Exporta os MESMOS dados exibidos (vindos do banco) para Excel e PDF, no navegador. */
export function ExportButtons({ filename, title, subtitle, summary, sheets }: {
  filename: string; title: string; subtitle: string; summary: [string, string][]; sheets: ExportSheet[];
}) {
  const [busy, setBusy] = useState<null | "xlsx" | "pdf">(null);

  async function toExcel() {
    setBusy("xlsx");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = "Mercado Inteligente";
      const resumo = wb.addWorksheet("Resumo");
      resumo.addRow([title]).font = { bold: true, size: 14 };
      resumo.addRow([subtitle]);
      resumo.addRow([]);
      summary.forEach(([k, v]) => resumo.addRow([k, v]));
      resumo.getColumn(1).width = 34; resumo.getColumn(2).width = 22;
      for (const s of sheets) {
        const ws = wb.addWorksheet(s.name.slice(0, 31));
        ws.columns = s.columns.map((c) => ({
          header: c.label, key: c.key, width: Math.max(12, c.label.length + 4),
          style: c.type === "money" ? { numFmt: '"R$" #,##0.00' } : c.type === "percent" ? { numFmt: '0.00"%"' } : {},
        }));
        ws.getRow(1).font = { bold: true };
        s.rows.forEach((r) => ws.addRow(Object.fromEntries(s.columns.map((c) => [c.key,
          c.type && ["money", "number", "percent"].includes(c.type) && r[c.key] !== null && r[c.key] !== undefined ? Number(r[c.key]) : r[c.key] ?? ""]))));
      }
      const buf = await wb.xlsx.writeBuffer();
      download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${filename}.xlsx`);
    } catch (e) {
      toast.error("Falha ao gerar Excel."); console.error(e);
    } finally { setBusy(null); }
  }

  async function toPdf() {
    setBusy("pdf");
    try {
      const { jsPDF } = await import("jspdf");
      const autoTable = (await import("jspdf-autotable")).default;
      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
      doc.setFontSize(15); doc.text(title, 40, 44);
      doc.setFontSize(9); doc.setTextColor(110); doc.text(subtitle, 40, 60); doc.setTextColor(20);
      autoTable(doc, { startY: 74, head: [["Indicador", "Valor"]], body: summary, theme: "grid", styles: { fontSize: 9 }, headStyles: { fillColor: [91, 54, 242] }, tableWidth: 340 });
      for (const s of sheets) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const y = (doc as any).lastAutoTable.finalY + 26;
        doc.setFontSize(11); doc.text(s.name, 40, y);
        autoTable(doc, {
          startY: y + 8,
          head: [s.columns.map((c) => c.label)],
          body: s.rows.map((r) => s.columns.map((c) => cellText(r[c.key], c.type))),
          styles: { fontSize: 8 }, headStyles: { fillColor: [91, 54, 242] },
          columnStyles: Object.fromEntries(s.columns.map((c, i) => [i, { halign: c.type && c.type !== "text" && c.type !== "date" ? "right" : "left" }])),
        });
      }
      const pages = doc.getNumberOfPages();
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140);
        doc.text(`Mercado Inteligente · gerado em ${new Date().toLocaleString("pt-BR")} · página ${i}/${pages}`, 40, doc.internal.pageSize.getHeight() - 20);
      }
      doc.save(`${filename}.pdf`);
    } catch (e) {
      toast.error("Falha ao gerar PDF."); console.error(e);
    } finally { setBusy(null); }
  }

  return (
    <div className="flex gap-2">
      <Button variant="secondary" onClick={toExcel} loading={busy === "xlsx"}><FileSpreadsheet className="size-4" />Excel</Button>
      <Button variant="secondary" onClick={toPdf} loading={busy === "pdf"}><FileText className="size-4" />PDF</Button>
    </div>
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
