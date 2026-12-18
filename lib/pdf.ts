/**
 * Client-facing invoice PDF. Drawn with jsPDF (no server, no extra service).
 * Totals come from priceLines(), the same function as the on-screen preview.
 */
import { jsPDF } from "jspdf";
import autoTableDefault from "jspdf-autotable";

// jspdf-autotable is CJS. Next unwraps the default; a plain Node import keeps it on `.default`.
const autoTable: typeof autoTableDefault =
  typeof autoTableDefault === "function"
    ? autoTableDefault
    : (autoTableDefault as unknown as { default: typeof autoTableDefault }).default;
import {
  cleanText,
  formatLongDate,
  formatMoney,
  formatPercent,
  formatQty,
  formatRate,
  invoiceCopy,
  invoicePdfName,
  priceLines,
  taxRegistration,
  type Currency,
  type InvoiceStatus,
  type Lang,
  type RawLine,
} from "./invoice";

export { invoicePdfName };

type RGB = [number, number, number];

const INK: RGB = [20, 32, 51];
const MUTED: RGB = [90, 99, 112];
const HAIR: RGB = [226, 220, 208];
const PINE: RGB = [28, 92, 69];
const PAPER: RGB = [244, 241, 234];
const WASH: RGB = [232, 242, 236];

export type PdfParty = {
  name?: unknown;
  address?: unknown;
  city?: unknown;
  email?: unknown;
  phone?: unknown;
  bn?: unknown;
  gst?: unknown;
  qst?: unknown;
  interac?: unknown;
};

export type PdfInput = {
  lang: Lang;
  currency: Currency;
  plan: "free" | "pro";
  logo?: string | null;
  company: PdfParty;
  client: PdfParty;
  number: unknown;
  date: unknown;
  dueDate: unknown;
  notes: unknown;
  status: InvoiceStatus;
  items: RawLine[];
  discountPct: unknown;
  taxPreset: string;
  customTaxRate: unknown;
};

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };

function text(doc: jsPDF, value: string, x: number, y: number, size: number, style: "normal" | "bold", color: RGB, font: "helvetica" | "times" = "helvetica") {
  const line = cleanText(value);
  if (!line) return;
  doc.setFont(font, style);
  doc.setFontSize(size);
  doc.setTextColor(...color);
  doc.text(line, x, y);
}

function wrapped(doc: jsPDF, value: unknown, x: number, y: number, width: number, size: number, style: "normal" | "bold", color: RGB, leading: number): number {
  const line = cleanText(value);
  if (!line) return y;
  doc.setFont("helvetica", style);
  doc.setFontSize(size);
  doc.setTextColor(...color);
  const lines = doc.splitTextToSize(line, width) as string[];
  lines.forEach((row, index) => doc.text(row, x, y + index * leading));
  return y + lines.length * leading;
}

export function buildInvoicePdf(input: PdfInput): jsPDF {
  const lang = input.lang;
  const copy = invoiceCopy(lang);
  const priced = priceLines(input.items, input.discountPct, input.taxPreset, lang, input.customTaxRate);
  const doc = new jsPDF({ unit: "mm", format: "a4" }) as Doc;
  const pageWidth = doc.internal.pageSize.getWidth();
  const left = 16;
  const right = pageWidth - 16;
  const number = cleanText(input.number) || "—";
  const companyName = cleanText(input.company.name) || copy.yourCompany;
  const clientName = cleanText(input.client.name) || copy.yourClient;
  const interac = cleanText(input.company.interac);
  const gst = cleanText(input.company.gst);
  const qst = cleanText(input.company.qst);

  doc.setProperties({
    title: `${copy.title} ${number}`,
    creator: "FacturePro",
    subject: copy.title,
  });

  doc.setFillColor(...PINE);
  doc.rect(0, 0, pageWidth, 2.6, "F");

  const logo = typeof input.logo === "string" && input.logo.startsWith("data:image/png") ? input.logo : "";
  let logoOk = false;
  if (input.plan === "pro" && logo) {
    try {
      doc.addImage(logo, "PNG", left, 10, 28, 14);
      logoOk = true;
    } catch {
      logoOk = false;
    }
  }

  const nameX = logoOk ? 48 : left;
  text(doc, companyName, nameX, 16, 15, "bold", INK, "times");
  let ly = 21;
  for (const row of [input.company.address, input.company.city, [input.company.email, input.company.phone].map(cleanText).filter(Boolean).join("  ·  ")]) {
    const before = ly;
    ly = wrapped(doc, row, nameX, ly, logoOk ? 70 : 96, 8.5, "normal", MUTED, 3.8);
    if (ly === before) continue;
  }

  doc.setFont("times", "bold");
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text(copy.title, right, 16, { align: "right" });
  if (input.status === "draft" || input.status === "paid") {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...PINE);
    doc.text(input.status === "paid" ? copy.paid : copy.draft, right, 21, { align: "right" });
  }

  const meta: [string, string][] = [
    [copy.number, number],
    [copy.date, formatLongDate(input.date, lang)],
  ];
  const due = formatLongDate(input.dueDate, lang);
  if (due) meta.push([copy.due, due]);
  let ry = input.status === "draft" || input.status === "paid" ? 27 : 24;
  for (const [label, value] of meta) {
    if (!value) continue;
    text(doc, label, 128, ry, 8, "normal", MUTED);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(value, right, ry, { align: "right" });
    ry += 5;
  }

  let y = Math.max(ly, ry, logoOk ? 28 : 16) + 6;
  doc.setDrawColor(...HAIR);
  doc.setLineWidth(0.3);
  doc.line(left, y, right, y);
  y += 8;

  const colW = (right - left - 8) / 2;
  const rightCol = left + colW + 8;
  text(doc, copy.from.toUpperCase(), left, y, 7.5, "bold", PINE);
  text(doc, copy.to.toUpperCase(), rightCol, y, 7.5, "bold", PINE);
  y += 5;

  const issuer = [
    companyName,
    cleanText(input.company.address),
    cleanText(input.company.city),
    cleanText(input.company.email),
    cleanText(input.company.phone),
    cleanText(input.company.bn) ? `${copy.bn}  ${cleanText(input.company.bn)}` : "",
    gst ? `${copy.gst}  ${gst}` : "",
    qst ? `${copy.qst}  ${qst}` : "",
  ].filter(Boolean);
  const recipient = [clientName, cleanText(input.client.address), cleanText(input.client.city), cleanText(input.client.email)].filter(Boolean);

  let leftY = y;
  let rightY = y;
  for (let index = 0; index < issuer.length; index += 1) {
    const row = issuer[index];
    leftY = wrapped(doc, row, left, leftY, colW, index === 0 ? 10.5 : 8.5, index === 0 ? "bold" : "normal", index === 0 ? INK : MUTED, index === 0 ? 4.6 : 3.8);
    leftY += 0.4;
  }
  for (let index = 0; index < recipient.length; index += 1) {
    const row = recipient[index];
    rightY = wrapped(doc, row, rightCol, rightY, colW, index === 0 ? 10.5 : 8.5, index === 0 ? "bold" : "normal", index === 0 ? INK : MUTED, index === 0 ? 4.6 : 3.8);
    rightY += 0.4;
  }

  const tableStart = Math.max(leftY, rightY) + 6;
  const body = priced.lines.map((line) => [
    line.description || "—",
    formatQty(line.quantity, lang),
    formatMoney(line.unitPrice, input.currency, lang),
    formatMoney(line.amount, input.currency, lang),
  ]);

  autoTable(doc, {
    startY: tableStart,
    margin: { top: 16, bottom: 18, left, right: 16 },
    head: [[copy.description, copy.qty, copy.price, copy.amount]],
    body: body.length ? body : [["—", "—", "—", "—"]],
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, cellPadding: { top: 2.4, bottom: 2.4, left: 1.5, right: 1.5 }, overflow: "linebreak" },
    headStyles: { fontStyle: "bold", fontSize: 8, textColor: MUTED, fillColor: PAPER },
    columnStyles: {
      0: { cellWidth: 92 },
      1: { cellWidth: 18, halign: "right" },
      2: { cellWidth: 34, halign: "right" },
      3: { cellWidth: 34, halign: "right" },
    },
    didParseCell: (hook) => {
      if (hook.section === "body") hook.cell.styles.fillColor = hook.row.index % 2 === 0 ? [255, 255, 255] : [250, 248, 244];
    },
  });

  y = (doc.lastAutoTable?.finalY ?? tableStart) + 8;

  const ensure = (needed: number) => {
    if (y + needed <= 280) return;
    doc.addPage();
    y = 18;
  };

  const totalRows = 1 + (priced.discountPct > 0 ? 1 : 0) + priced.tax.lines.reduce((n, line) => n + (taxRegistration(line.code, gst, qst) ? 2 : 1), 0) + 2;
  ensure(totalRows * 5 + 4);
  const totalsTop = y;
  const labelX = 118;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text(copy.sub, labelX, y);
  doc.setTextColor(...INK);
  doc.text(formatMoney(priced.subtotal, input.currency, lang), right, y, { align: "right" });
  y += 5;
  if (priced.discountPct > 0) {
    doc.setTextColor(...MUTED);
    doc.text(`${copy.discount} (${formatPercent(priced.discountPct, lang)})`, labelX, y);
    doc.setTextColor(...PINE);
    doc.text(`-${formatMoney(priced.discountAmount, input.currency, lang)}`, right, y, { align: "right" });
    y += 5;
  }
  for (const line of priced.tax.lines) {
    const reg = taxRegistration(line.code, gst, qst);
    doc.setTextColor(...MUTED);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`${line.label} (${formatRate(line.rate, lang)})`, labelX, y);
    doc.setTextColor(...INK);
    doc.text(formatMoney(line.amount, input.currency, lang), right, y, { align: "right" });
    y += 4.4;
    if (reg) {
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(reg, labelX, y);
      y += 4.2;
    }
  }
  y += 1.5;
  doc.setDrawColor(...HAIR);
  doc.setLineWidth(0.3);
  doc.line(labelX, y - 1, right, y - 1);
  doc.setFont("times", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...PINE);
  doc.text(copy.total, labelX, y + 5);
  doc.text(formatMoney(priced.total, input.currency, lang), right, y + 5, { align: "right" });
  y = Math.max(y + 12, totalsTop + 12);

  if (interac) {
    ensure(24);
    doc.setFillColor(...WASH);
    doc.roundedRect(left, y, right - left, 18, 1.4, 1.4, "F");
    text(doc, copy.payment.toUpperCase(), left + 4, y + 6, 7.5, "bold", PINE);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(`${copy.interac}  ${interac}`, left + 4, y + 11.5);
    text(doc, `${copy.interacHint}  ${number}`, left + 4, y + 15.5, 8, "normal", MUTED);
    y += 24;
  }

  const notes = cleanText(input.notes);
  if (notes) {
    ensure(16);
    text(doc, copy.terms.toUpperCase(), left, y, 7.5, "bold", PINE);
    y += 4.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(notes, right - left) as string[];
    for (const row of lines) {
      ensure(5);
      doc.text(row, left, y);
      y += 4.2;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    if (input.plan !== "pro") {
      try {
        doc.saveGraphicsState();
        doc.setGState(doc.GState({ opacity: 0.05 }));
        doc.setFont("times", "bold");
        doc.setFontSize(42);
        doc.setTextColor(...INK);
        doc.text("FacturePro", pageWidth / 2, 168, { align: "center", angle: 32 });
        doc.restoreGraphicsState();
      } catch {
        /* a missing opacity state must not block the download */
      }
    }
    if (page > 1) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(`${copy.title}  ${number}`, left, 10);
      doc.text(companyName, right, 10, { align: "right" });
    }
    doc.setDrawColor(...HAIR);
    doc.setLineWidth(0.2);
    doc.line(left, 284, right, 284);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(130, 136, 146);
    doc.text(input.plan === "pro" ? copy.footerPro : copy.footerFree, left, 289);
    doc.text(`${copy.page} ${page} / ${pages}`, right, 289, { align: "right" });
  }

  return doc;
}
