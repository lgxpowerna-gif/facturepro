/**
 * Invoice money, copy, validation and accounting export.
 * Shared by the editor, the on-screen preview and the PDF so totals cannot drift.
 */
import { computeTaxes, formatRate, round2, type TaxLine, type TaxResult } from "./tax";

export type Lang = "fr" | "en" | "es";
export type Currency = "CAD" | "USD" | "EUR";
export type InvoiceStatus = "draft" | "sent" | "paid";
export type DisplayStatus = InvoiceStatus | "overdue";

const JUNK = /^(?:null|undefined|\$null|nan|n\/a|none)$/i;

/** Drop PowerShell/JS nulls and blank strings before they reach a client-facing document. */
export function cleanText(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const s = String(value).replace(/\u0000/g, "").trim();
  if (!s || JUNK.test(s)) return "";
  return s;
}

export function finiteNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export function clampNumber(value: unknown, min: number, max: number): number {
  return Math.min(max, Math.max(min, finiteNumber(value, min)));
}

export type RawLine = { description?: unknown; quantity?: unknown; unitPrice?: unknown };
export type PricedLine = { description: string; quantity: number; unitPrice: number; amount: number };

export type PricedInvoice = {
  lines: PricedLine[];
  subtotal: number;
  discountPct: number;
  discountAmount: number;
  taxable: number;
  tax: TaxResult;
  total: number;
};

/** Each line is rounded to the cent, then summed, so the printed rows add up to the subtotal. */
export function priceLines(
  items: RawLine[] | null | undefined,
  discountPct: unknown,
  taxPreset: string,
  lang: Lang,
  customRate: unknown
): PricedInvoice {
  const lines = (Array.isArray(items) ? items : []).map((item) => {
    const quantity = clampNumber(item?.quantity, 0, 1_000_000);
    const unitPrice = clampNumber(item?.unitPrice, 0, 10_000_000);
    return {
      description: cleanText(item?.description),
      quantity,
      unitPrice,
      amount: round2(quantity * unitPrice),
    };
  });
  const subtotal = round2(lines.reduce((sum, line) => sum + line.amount, 0));
  const pct = clampNumber(discountPct, 0, 100);
  const discountAmount = round2((subtotal * pct) / 100);
  const taxable = round2(Math.max(0, subtotal - discountAmount));
  const tax = computeTaxes(taxable, taxPreset || "none", lang, clampNumber(customRate, 0, 100));
  return { lines, subtotal, discountPct: pct, discountAmount, taxable, tax, total: tax.total };
}

export function formatMoney(amount: unknown, currency: Currency, lang: Lang): string {
  const n = round2(finiteNumber(amount, 0));
  const locale = currency === "USD" ? "en-US" : currency === "EUR" ? (lang === "en" ? "en-IE" : "fr-FR") : lang === "en" ? "en-CA" : "fr-CA";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(n)
    .replace(/[\u202f\u00a0]/g, " ");
}

export function formatQty(value: unknown, lang: Lang): string {
  const n = finiteNumber(value, 0);
  return new Intl.NumberFormat(lang === "en" ? "en-CA" : "fr-CA", { maximumFractionDigits: 2 })
    .format(n)
    .replace(/[\u202f\u00a0]/g, " ");
}

export function formatPercent(value: unknown, lang: Lang): string {
  const n = finiteNumber(value, 0);
  const rounded = Math.round(n * 1000) / 1000;
  const body = lang === "en" ? String(rounded) : String(rounded).replace(".", ",");
  return lang === "en" ? `${body}%` : `${body} %`;
}

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(iso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return "";
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(dt.getTime())) return "";
  dt.setDate(dt.getDate() + days);
  return isoDate(dt);
}

/** Long date for the PDF and the preview. Invalid values stay blank, never "Invalid Date". */
export function formatLongDate(iso: unknown, lang: Lang): string {
  const value = cleanText(iso);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "";
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(dt.getTime())) return "";
  const locale = lang === "en" ? "en-CA" : lang === "es" ? "es-ES" : "fr-CA";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(dt);
}

export function defaultNotes(lang: Lang): string {
  if (lang === "en") return "Payment due within 30 days. Thank you for your business.";
  if (lang === "es") return "Pago a 30 días. Gracias por su confianza.";
  return "Paiement à 30 jours. Merci de votre confiance.";
}

export function isDefaultNotes(notes: string): boolean {
  const value = notes.trim();
  return value === "" || (["fr", "en", "es"] as const).some((lang) => defaultNotes(lang) === value);
}

export function nextInvoiceNumber(year: number, lang: Lang): string {
  const prefix = lang === "en" ? "INV" : "FAC";
  const n = 1000 + Math.floor(Math.random() * 9000);
  return `${prefix}-${year}-${n}`;
}

export function invoicePdfName(number: unknown, lang: Lang): string {
  const stem = lang === "en" ? "invoice" : lang === "es" ? "factura" : "facture";
  const safe = cleanText(number).replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${stem}-${safe || "brouillon"}.pdf`;
}

export type InvoiceIssue = "client" | "lines" | "clientEmail" | "companyEmail" | "dueBefore";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isEmail(value: unknown): boolean {
  const s = cleanText(value);
  if (!s) return true;
  return s.length <= 200 && EMAIL.test(s);
}

export function invoiceIssues(input: {
  clientName: unknown;
  clientEmail: unknown;
  companyEmail: unknown;
  lines: PricedLine[];
  date: string;
  dueDate: string;
}): InvoiceIssue[] {
  const issues: InvoiceIssue[] = [];
  if (!cleanText(input.clientName)) issues.push("client");
  const billable = input.lines.some((line) => line.description && line.quantity > 0 && line.amount > 0);
  if (!billable) issues.push("lines");
  if (!isEmail(input.clientEmail)) issues.push("clientEmail");
  if (!isEmail(input.companyEmail)) issues.push("companyEmail");
  if (input.date && input.dueDate && input.dueDate < input.date) issues.push("dueBefore");
  return issues;
}

export function blockingIssues(issues: InvoiceIssue[]): InvoiceIssue[] {
  return issues.filter((issue) => issue !== "dueBefore");
}

export function normalizeStatus(value: unknown): InvoiceStatus {
  return value === "draft" || value === "sent" || value === "paid" ? value : "sent";
}

/** Overdue is derived: a sent invoice whose due date is before today. Paid and draft stay put. */
export function displayStatus(status: unknown, dueDate: unknown, todayIso: string): DisplayStatus {
  const current = valueIsStatus(status) ? status : "sent";
  const due = cleanText(dueDate);
  if (current === "sent" && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < todayIso) return "overdue";
  return current;
}

function valueIsStatus(value: unknown): value is InvoiceStatus {
  return value === "draft" || value === "sent" || value === "paid";
}

export function taxRegistration(code: string, gst: unknown, qst: unknown): string {
  if (code === "gst" || code === "hst") return cleanText(gst);
  if (code === "qst") return cleanText(qst);
  return "";
}

export function isLogoDataUrl(value: unknown): value is string {
  return typeof value === "string" && /^data:image\/png;base64,[a-z0-9+/=\s]+$/i.test(value) && value.length < 500_000;
}

export type SampleInvoice = {
  company: { name: string; address: string; city: string; email: string; phone: string; bn: string; gst: string; qst: string; interac: string };
  client: { name: string; address: string; city: string; email: string };
  items: { description: string; quantity: number; unitPrice: number }[];
  notes: string;
  number: string;
  date: string;
  dueDate: string;
  taxPreset: "gst-qst-qc";
};

/** A realistic Québec freelance invoice. Tax numbers and the .example domain are obviously fictional. */
export function sampleInvoice(lang: Lang, today = new Date()): SampleInvoice {
  const date = isoDate(today);
  const year = today.getFullYear();
  const shared = {
    company: {
      name: "Studio Boréal",
      address: "1200, rue des Forges",
      city: "Trois-Rivières (Québec)  G8Z 1T2",
      email: "bonjour@studioboreal.example",
      phone: "819 555-0148",
      bn: "1144223301",
      gst: "123456789 RT0001",
      qst: "1234567890 TQ0001",
      interac: "paiement@studioboreal.example",
    },
    client: {
      name: "Café des Érables",
      address: "88, avenue de la Gare",
      city: "Gatineau (Québec)  J8T 2B2",
      email: "comptes@cafedeserables.example",
    },
    date,
    dueDate: addDays(date, 15),
    taxPreset: "gst-qst-qc" as const,
  };
  if (lang === "en") {
    return {
      ...shared,
      number: `INV-${year}-1842`,
      notes: "Due within 15 days by Interac e-Transfer. Thank you.",
      items: [
        { description: "Visual identity and stationery", quantity: 1, unitPrice: 850 },
        { description: "Six-page marketing site", quantity: 1, unitPrice: 2400 },
        { description: "Consulting, hourly", quantity: 6, unitPrice: 95 },
      ],
    };
  }
  if (lang === "es") {
    return {
      ...shared,
      number: `FAC-${year}-1842`,
      notes: "Pago en 15 días por Interac e-Transfer. Gracias.",
      items: [
        { description: "Identidad visual y papelería", quantity: 1, unitPrice: 850 },
        { description: "Sitio web de seis páginas", quantity: 1, unitPrice: 2400 },
        { description: "Acompañamiento, tarifa por hora", quantity: 6, unitPrice: 95 },
      ],
    };
  }
  return {
    ...shared,
    number: `FAC-${year}-1842`,
    notes: "Payable dans les 15 jours par virement Interac. Merci de votre confiance.",
    items: [
      { description: "Identité visuelle et papeterie", quantity: 1, unitPrice: 850 },
      { description: "Site vitrine, six pages", quantity: 1, unitPrice: 2400 },
      { description: "Accompagnement, taux horaire", quantity: 6, unitPrice: 95 },
    ],
  };
}

export type InvoiceCopy = {
  title: string;
  from: string;
  to: string;
  description: string;
  qty: string;
  price: string;
  amount: string;
  sub: string;
  discount: string;
  total: string;
  due: string;
  date: string;
  number: string;
  terms: string;
  payment: string;
  interac: string;
  interacHint: string;
  page: string;
  footerFree: string;
  footerPro: string;
  bn: string;
  gst: string;
  qst: string;
  draft: string;
  paid: string;
  yourCompany: string;
  yourClient: string;
};

export function invoiceCopy(lang: Lang): InvoiceCopy {
  if (lang === "en") {
    return {
      title: "INVOICE",
      from: "From",
      to: "Bill to",
      description: "Description",
      qty: "Qty",
      price: "Rate",
      amount: "Amount",
      sub: "Subtotal",
      discount: "Discount",
      total: "Amount due",
      due: "Due",
      date: "Date",
      number: "No.",
      terms: "Notes",
      payment: "Payment",
      interac: "Interac e-Transfer to",
      interacHint: "Please quote the invoice number in the message.",
      page: "Page",
      footerFree: "FacturePro Free · facturepro.faitle.net",
      footerPro: "FacturePro",
      bn: "BN",
      gst: "GST/HST",
      qst: "QST",
      draft: "DRAFT",
      paid: "PAID",
      yourCompany: "Your business",
      yourClient: "Client",
    };
  }
  if (lang === "es") {
    return {
      title: "FACTURA",
      from: "De",
      to: "Facturar a",
      description: "Descripción",
      qty: "Cant.",
      price: "Precio",
      amount: "Importe",
      sub: "Subtotal",
      discount: "Descuento",
      total: "Total a pagar",
      due: "Vencimiento",
      date: "Fecha",
      number: "N.º",
      terms: "Notas",
      payment: "Pago",
      interac: "Interac e-Transfer a",
      interacHint: "Indique el número de factura en el mensaje.",
      page: "Página",
      footerFree: "FacturePro Gratis · facturepro.faitle.net",
      footerPro: "FacturePro",
      bn: "NE",
      gst: "GST/HST",
      qst: "QST",
      draft: "BORRADOR",
      paid: "PAGADA",
      yourCompany: "Su empresa",
      yourClient: "Cliente",
    };
  }
  return {
    title: "FACTURE",
    from: "De",
    to: "Facturer à",
    description: "Description",
    qty: "Qté",
    price: "Prix",
    amount: "Montant",
    sub: "Sous-total",
    discount: "Remise",
    total: "Montant dû",
    due: "Échéance",
    date: "Date",
    number: "N°",
    terms: "Notes",
    payment: "Paiement",
    interac: "Virement Interac à",
    interacHint: "Inscrivez le numéro de facture dans le message.",
    page: "Page",
    footerFree: "FacturePro Gratuit · facturepro.faitle.net",
    footerPro: "FacturePro",
    bn: "NEQ",
    gst: "TPS/TVH",
    qst: "TVQ",
    draft: "BROUILLON",
    paid: "PAYÉE",
    yourCompany: "Votre entreprise",
    yourClient: "Client",
  };
}

export type CsvInvoice = {
  number: unknown;
  clientName: unknown;
  clientEmail?: unknown;
  date: unknown;
  dueDate?: unknown;
  notes?: unknown;
  status?: unknown;
  currency?: unknown;
  items?: RawLine[] | null;
  discountPct?: unknown;
  taxPreset?: unknown;
  customTaxRate?: unknown;
};

function csvCell(value: unknown, sep: string): string {
  const s = cleanText(value);
  if (s.includes('"') || s.includes("\n") || s.includes("\r") || s.includes(sep)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function moneyPlain(amount: number, lang: Lang): string {
  const s = round2(amount).toFixed(2);
  return lang === "en" ? s : s.replace(".", ",");
}

function taxOf(lines: TaxLine[], code: string): number {
  return round2(lines.filter((line) => line.code === code).reduce((sum, line) => sum + line.amount, 0));
}

/** Semicolon + decimal comma in French, the way Excel opens a file in Québec. */
export function invoicesToCsv(docs: CsvInvoice[], lang: Lang): string {
  const sep = lang === "en" ? "," : ";";
  const headers = lang === "en"
    ? ["Date", "Number", "Client", "Email", "Status", "Subtotal", "Discount", "GST", "QST", "HST", "Other tax", "Total", "Currency", "Due", "Notes"]
    : lang === "es"
      ? ["Fecha", "Número", "Cliente", "Correo", "Estado", "Subtotal", "Descuento", "GST", "QST", "HST", "Otros impuestos", "Total", "Moneda", "Vencimiento", "Notas"]
      : ["Date", "Numéro", "Client", "Courriel", "Statut", "Sous-total", "Remise", "TPS", "TVQ", "TVH", "Autres taxes", "Total", "Devise", "Échéance", "Notes"];
  const statusLabel = (status: unknown, due: unknown): string => {
    const shown = displayStatus(status, due, isoDate(new Date()));
    if (shown === "draft") return lang === "en" ? "Draft" : lang === "es" ? "Borrador" : "Brouillon";
    if (shown === "paid") return lang === "en" ? "Paid" : lang === "es" ? "Pagada" : "Payée";
    if (shown === "overdue") return lang === "en" ? "Overdue" : lang === "es" ? "Vencida" : "En retard";
    return lang === "en" ? "Sent" : lang === "es" ? "Enviada" : "Envoyée";
  };
  const rows = docs.map((doc) => {
    const currency: Currency = doc.currency === "USD" || doc.currency === "EUR" ? doc.currency : "CAD";
    const priced = priceLines(doc.items, doc.discountPct, cleanText(doc.taxPreset) || "none", lang, doc.customTaxRate);
    const other = round2(priced.tax.totalTax - taxOf(priced.tax.lines, "gst") - taxOf(priced.tax.lines, "qst") - taxOf(priced.tax.lines, "hst"));
    const cells = [
      cleanText(doc.date),
      cleanText(doc.number),
      cleanText(doc.clientName),
      cleanText(doc.clientEmail),
      statusLabel(doc.status, doc.dueDate),
      moneyPlain(priced.subtotal, lang),
      moneyPlain(priced.discountAmount, lang),
      moneyPlain(taxOf(priced.tax.lines, "gst"), lang),
      moneyPlain(taxOf(priced.tax.lines, "qst"), lang),
      moneyPlain(taxOf(priced.tax.lines, "hst"), lang),
      moneyPlain(Math.max(0, other), lang),
      moneyPlain(priced.total, lang),
      currency,
      cleanText(doc.dueDate),
      cleanText(doc.notes),
    ];
    return cells.map((cell) => csvCell(cell, sep)).join(sep);
  });
  return `\uFEFF${headers.join(sep)}\r\n${rows.join("\r\n")}`;
}

export function csvFileName(lang: Lang, today = new Date()): string {
  const word = lang === "en" ? "invoices" : lang === "es" ? "facturas" : "factures";
  return `facturepro-${word}-${isoDate(today)}.csv`;
}

export { formatRate };
