"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { TAX_PRESETS, DEFAULT_TAX_PRESET } from "@/lib/tax";
import { FREE_LIMIT, monthKey, countForThisMonth, resolvePro, isValidSubscriptionId, legacyProActive, migrateLegacyPlan } from "@/lib/plan";
import { CheckoutConsent, LegalFooterLinks } from "@/components/LegalLinks";
import { ManageSubscription } from "@/components/LegalClient";
import { TEMPLATES } from "@/lib/templates";
import { translations, type Lang } from "@/lib/i18n";
import { BackupPanel, downloadBackup } from "@/components/BackupPanel";
import { BACKUP_SNOOZE_KEY, FREE_HISTORY_VISIBLE, LAST_EXPORT_KEY, MAX_HISTORY, exportReminderDue, localDate, type ImportPlan } from "@/lib/backup";
import { TradeQuoteLink, TRADEQUOTE_TEXT } from "@/components/TradeQuoteLink";
import { ConnectionStatus, OfflineLock } from "@/components/OfflineStatus";
import { PwaRegister } from "@/components/PwaRegister";
import { InvoiceSheet } from "@/components/InvoiceSheet";
import { buildInvoicePdf } from "@/lib/pdf";
import {
  blockingIssues,
  cleanText,
  csvFileName,
  defaultNotes,
  displayStatus,
  formatLongDate,
  formatMoney,
  invoiceIssues,
  invoicePdfName,
  invoicesToCsv,
  isDefaultNotes,
  isLogoDataUrl,
  isoDate,
  nextInvoiceNumber,
  priceLines,
  sampleInvoice,
  type InvoiceIssue,
  type InvoiceStatus,
} from "@/lib/invoice";
import {
  OFFLINE_KEYS,
  loadOfflineState,
  mergeHistory,
  offlineEntitled,
  offlineMode,
  projectStore,
  saveInvoice,
  syncOutbox,
  type InvoiceRecord,
  type OfflineStore,
} from "@/lib/offline";

/* ───────────────────────── Types ───────────────────────── */
interface LineItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
}

interface SavedInvoice {
  id: string;
  number: string;
  clientName: string;
  total: number;
  date: string;
  createdAt: string;
}

type Plan = "free" | "pro";
type Currency = "CAD" | "USD" | "EUR";
type View = "app" | "pricing" | "history";
const EMPTY_COMPANY = { name: "", address: "", city: "", email: "", phone: "", bn: "", gst: "", qst: "", interac: "" };
const TRADEQUOTE_DISMISSED_KEY = "fp_tradequote_dismissed";

/* ───────────────────────── Tax presets (Canada) ───────────────────────── */

function readLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 640;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("canvas"));
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

/* ───────────────────────── Component ───────────────────────── */
export default function Home() {
  const [view, setView] = useState<View>("app");
  const [plan, setPlan] = useState<Plan>("free");
  const [legacyPro, setLegacyPro] = useState(false);
  const [lang, setLang] = useState<Lang>("fr");
  const [currency, setCurrency] = useState<Currency>("CAD");
  const [invoicesThisMonth, setInvoicesThisMonth] = useState(0);
  const [savedInvoices, setSavedInvoices] = useState<SavedInvoice[]>([]);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [loadingCheckout, setLoadingCheckout] = useState(false);
  const [taxPreset, setTaxPreset] = useState(DEFAULT_TAX_PRESET);
  const [customTaxRate, setCustomTaxRate] = useState(0);
  const [discountPct, setDiscountPct] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [docStatus, setDocStatus] = useState<InvoiceStatus>("draft");
  const [logo, setLogo] = useState<string | null>(null);
  const [issues, setIssues] = useState<InvoiceIssue[]>([]);
  const [welcomeOff, setWelcomeOff] = useState(false);

  const t = translations[lang];

  const [company, setCompany] = useState(EMPTY_COMPANY);
  const [lastExport, setLastExport] = useState<number | null>(null);
  const [reminder, setReminder] = useState(false);
  const [showTradeQuote, setShowTradeQuote] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [docs, setDocs] = useState<InvoiceRecord[]>([]);
  const [clients, setClients] = useState<OfflineStore["clients"]>([]);
  const [products, setProducts] = useState<OfflineStore["products"]>([]);
  const [outbox, setOutbox] = useState<OfflineStore["outbox"]>([]);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [connReady, setConnReady] = useState(false);
  const [offlineOk, setOfflineOk] = useState(false);
  const [syncNote, setSyncNote] = useState<"synced" | "conflict" | null>(null);
  const storeRef = useRef<OfflineStore>({ invoices: [], clients: [], products: [], outbox: [] });
  storeRef.current = { invoices: docs, clients, products, outbox };

  const refreshOfflineFlag = useCallback(() => {
    try {
      setOfflineOk(offlineEntitled((k) => localStorage.getItem(k)));
    } catch {
      setOfflineOk(false);
    }
  }, []);

  const applyStore = useCallback((next: OfflineStore) => {
    storeRef.current = next;
    setDocs(next.invoices);
    setClients(next.clients);
    setProducts(next.products);
    setOutbox(next.outbox);
    const view = projectStore(next);
    setSavedInvoices((prev) => mergeHistory(view.invoices, prev));
  }, []);

  const [client, setClient] = useState({
    name: "",
    address: "",
    city: "",
    email: "",
  });

  const [invoiceMeta, setInvoiceMeta] = useState({
    // Filled in after the first render (random number + local date) so server and browser HTML match.
    number: "",
    date: "",
    dueDate: "",
    notes: defaultNotes("fr"),
  });

  const [items, setItems] = useState<LineItem[]>([
    { id: 1, description: "", quantity: 1, unitPrice: 0 },
  ]);

  /* ─── Persist ─── */
  useEffect(() => {
    try {
      const sc = countForThisMonth(localStorage.getItem("fp_count_month"), localStorage.getItem("fp_count"));
      const si = localStorage.getItem("fp_invoices");
      const loaded = loadOfflineState((k) => localStorage.getItem(k));
      const sco = localStorage.getItem("fp_company");
      const sl = localStorage.getItem("fp_lang") as Lang | null;
      const scu = localStorage.getItem("fp_currency") as Currency | null;
      setInvoicesThisMonth(sc);
      const legacy = si ? JSON.parse(si) : [];
      applyStore(loaded);
      setSavedInvoices(mergeHistory(projectStore(loaded).invoices, Array.isArray(legacy) ? legacy : []));
      if (sco) setCompany((prev) => ({ ...prev, ...JSON.parse(sco) }));
      // Old versions saved "en" for every visitor; only honour a language the user explicitly picked.
      if (localStorage.getItem("fp_lang_choice") === "1" && sl && ["en", "fr", "es"].includes(sl)) setLang(sl);
      if (scu && ["CAD", "USD", "EUR"].includes(scu)) setCurrency(scu);
      const qv = new URLSearchParams(window.location.search).get("view");
      if (qv === "pricing" || qv === "history") setView(qv);
      const le = parseInt(localStorage.getItem(LAST_EXPORT_KEY) || "", 10);
      if (le > 0) setLastExport(le);
      setReminder(exportReminderDue({ lastExport: localStorage.getItem(LAST_EXPORT_KEY), snoozedAt: localStorage.getItem(BACKUP_SNOOZE_KEY), invoices: si ? JSON.parse(si) : [] }));
      setShowTradeQuote(localStorage.getItem(TRADEQUOTE_DISMISSED_KEY) !== "1");
      const storedLogo = localStorage.getItem("fp_logo");
      if (isLogoDataUrl(storedLogo)) setLogo(storedLogo);
      setWelcomeOff(localStorage.getItem("fp_welcome") === "1");
      setHydrated(true);
    } catch {
      setHydrated(true);
    }
    setInvoiceMeta((prev) => ({
      ...prev,
      number: prev.number || `FAC-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
      date: prev.date || localDate(),
    }));
  }, []);

  /* Pro is confirmed server-side with Stripe on every load (localStorage "fp_plan" is ignored). */
  const checkSubscription = useCallback(async (subId: string) => {
    let serverPro: boolean | null = null;
    try {
      const r = await fetch("/api/subscription-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId: subId }),
      });
      const d = await r.json();
      serverPro = typeof d.pro === "boolean" ? d.pro : null;
    } catch {
      serverPro = null;
    }
    const last = parseInt(localStorage.getItem("fp_pro_confirmed_at") || "", 10) || null;
    const pro = resolvePro(serverPro, last);
    if (serverPro === true) localStorage.setItem("fp_pro_confirmed_at", String(Date.now()));
    if (serverPro === false) {
      localStorage.removeItem("fp_sub");
      localStorage.removeItem("fp_pro_confirmed_at");
    }
    setPlan(pro || legacyProActive(localStorage.getItem("fp_legacy_pro")) ? "pro" : "free");
    if (pro) localStorage.removeItem("fp_legacy_pro");
    refreshOfflineFlag();
  }, [refreshOfflineFlag]);

  useEffect(() => {
    try {
      // Restore link sent by email: /?restore=sub_…
      const restore = new URLSearchParams(window.location.search).get("restore");
      if (isValidSubscriptionId(restore)) {
        localStorage.setItem("fp_sub", restore);
        window.history.replaceState({}, "", window.location.pathname);
      }
      // One-time migration of the old browser-only Pro flag (kept until LEGACY_PRO_UNTIL).
      if (migrateLegacyPlan(localStorage.getItem("fp_plan"), localStorage.getItem("fp_sub")) === "legacy") {
        localStorage.setItem("fp_legacy_pro", "1");
      }
      localStorage.removeItem("fp_plan");
      const sub = localStorage.getItem("fp_sub");
      if (isValidSubscriptionId(sub)) {
        checkSubscription(sub);
      } else if (legacyProActive(localStorage.getItem("fp_legacy_pro"))) {
        setLegacyPro(true);
        setPlan("pro");
      }
      refreshOfflineFlag();
    } catch {
      /* ignore */
    }
  }, [checkSubscription, refreshOfflineFlag]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem("fp_count", String(invoicesThisMonth));
      localStorage.setItem("fp_count_month", monthKey());
      localStorage.setItem("fp_invoices", JSON.stringify(savedInvoices));
      localStorage.setItem("fp_company", JSON.stringify(company));
      localStorage.setItem("fp_lang", lang);
      localStorage.setItem("fp_currency", currency);
      localStorage.setItem(OFFLINE_KEYS.invoices, JSON.stringify(docs));
      localStorage.setItem(OFFLINE_KEYS.clients, JSON.stringify(clients));
      localStorage.setItem(OFFLINE_KEYS.products, JSON.stringify(products));
      localStorage.setItem(OFFLINE_KEYS.outbox, JSON.stringify(outbox));
      if (logo && isLogoDataUrl(logo)) localStorage.setItem("fp_logo", logo);
      else localStorage.removeItem("fp_logo");
    } catch {
      /* ignore */
    }
  }, [hydrated, invoicesThisMonth, savedInvoices, company, lang, currency, docs, clients, products, outbox, logo]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      try {
        const sub = localStorage.getItem("fp_sub");
        if (isValidSubscriptionId(sub)) checkSubscription(sub);
      } catch {
        /* ignore */
      }
    };
    const onOffline = () => {
      setOnline(false);
      setSyncNote(null);
    };
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    setConnReady(true);
    refreshOfflineFlag();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [checkSubscription, refreshOfflineFlag]);

  useEffect(() => {
    if (!hydrated || !online) return;
    if (storeRef.current.outbox.length === 0) return;
    const report = syncOutbox(storeRef.current);
    applyStore(report.store);
    const lost = report.conflicts.some((c) => c.resolution === "kept-stored");
    setSyncNote(lost ? "conflict" : "synced");
    setToast(lost ? translations[lang].offlineConflict : translations[lang].offlineSynced);
    const timer = window.setTimeout(() => {
      setToast(null);
      setSyncNote(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [hydrated, online, applyStore, lang]);

  /* Success return from Stripe — unlock only after verify-session */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("success") !== "true") return;
    const sessionId = params.get("session_id");
    const clear = () => window.history.replaceState({}, "", window.location.pathname);
    if (!sessionId || !sessionId.startsWith("cs_")) {
      clear();
      return;
    }
    (async () => {
      try {
        const r = await fetch("/api/verify-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
        const d = await r.json();
        if (d.valid) {
          if (isValidSubscriptionId(d.subscription)) {
            localStorage.setItem("fp_sub", d.subscription);
            localStorage.setItem("fp_pro_confirmed_at", String(Date.now()));
          }
          setPlan("pro");
          setShowUpgrade(false);
          refreshOfflineFlag();
        }
      } catch {
        /* ignore */
      } finally {
        clear();
      }
    })();
  }, []);

  /* Default notes follow the language until the user writes their own. */
  useEffect(() => {
    setInvoiceMeta((prev) => (isDefaultNotes(prev.notes) ? { ...prev, notes: defaultNotes(lang) } : prev));
  }, [lang]);

  const isLimitReached = plan === "free" && invoicesThisMonth >= FREE_LIMIT;
  const proNow = plan === "pro" || offlineOk;
  const locked = connReady && offlineMode({ online, pro: proNow }) === "locked";
  const directory = useMemo(
    () => projectStore({ invoices: docs, clients, products, outbox }),
    [docs, clients, products, outbox]
  );
  const pendingInvoiceIds = useMemo(
    () => new Set(outbox.filter((op) => op.entity === "invoice").map((op) => op.entityId)),
    [outbox]
  );

  const formatCurrency = useCallback(
    (amount: unknown) => formatMoney(amount, currency, lang),
    [currency, lang]
  );

  const priced = useMemo(
    () => priceLines(items, discountPct, taxPreset, lang, customTaxRate),
    [items, discountPct, taxPreset, lang, customTaxRate]
  );
  const { total } = priced;
  const todayIso = isoDate(new Date());

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      { id: Date.now(), description: "", quantity: 1, unitPrice: 0 },
    ]);
  };

  const removeItem = (id: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((i) => i.id !== id) : prev));
  };

  const updateItem = (id: number, field: keyof LineItem, value: string | number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === "quantity" || field === "unitPrice") {
          const n = typeof value === "number" ? value : Number(value);
          return { ...item, [field]: Number.isFinite(n) ? Math.min(1_000_000, Math.max(0, n)) : 0 };
        }
        return { ...item, [field]: value };
      })
    );
  };

  const applyTemplate = (templateId: string) => {
    const tpl = TEMPLATES.find((x) => x.id === templateId);
    if (!tpl) return;
    setItems(
      tpl.items.map((it, idx) => ({
        id: Date.now() + idx,
        description: typeof it.description === "string" ? it.description : it.description[lang],
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      }))
    );
  };

  const persistInvoice = (keepDraft: boolean, status: InvoiceStatus): string => {
    const now = new Date().toISOString();
    const existing = keepDraft && draftId ? directory.invoices.find((d) => d.id === draftId) : undefined;
    const id = existing?.id ?? `doc_${Date.now()}`;
    const doc: InvoiceRecord = {
      id,
      number: cleanText(invoiceMeta.number) || nextInvoiceNumber(new Date().getFullYear(), lang),
      clientName: cleanText(client.name),
      clientAddress: cleanText(client.address),
      clientCity: cleanText(client.city),
      clientEmail: cleanText(client.email),
      date: invoiceMeta.date,
      dueDate: invoiceMeta.dueDate,
      notes: invoiceMeta.notes,
      items: items.map((item) => ({
        id: String(item.id),
        description: cleanText(item.description),
        quantity: Number.isFinite(item.quantity) ? item.quantity : 0,
        unitPrice: Number.isFinite(item.unitPrice) ? item.unitPrice : 0,
      })),
      total,
      taxPreset,
      customTaxRate,
      discountPct,
      currency,
      status,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const onlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
    const saved = saveInvoice(storeRef.current, doc, now, onlineNow);
    applyStore(saved.store);
    return id;
  };

  const loadDocument = (doc: InvoiceRecord, mode: "edit" | "copy") => {
    setDraftId(mode === "edit" ? doc.id : null);
    setDocStatus(mode === "copy" ? "draft" : doc.status === "draft" || doc.status === "paid" || doc.status === "sent" ? doc.status : "sent");
    setClient({
      name: cleanText(doc.clientName),
      address: cleanText(doc.clientAddress),
      city: cleanText(doc.clientCity),
      email: cleanText(doc.clientEmail),
    });
    setInvoiceMeta({
      number: mode === "copy" ? nextInvoiceNumber(new Date().getFullYear(), lang) : doc.number,
      date: mode === "copy" ? isoDate(new Date()) : doc.date,
      dueDate: mode === "copy" ? "" : doc.dueDate,
      notes: doc.notes,
    });
    setItems(
      doc.items.length
        ? doc.items.map((it, i) => ({
            id: Date.now() + i,
            description: cleanText(it.description),
            quantity: Number.isFinite(it.quantity) ? it.quantity : 0,
            unitPrice: Number.isFinite(it.unitPrice) ? it.unitPrice : 0,
          }))
        : [{ id: Date.now(), description: "", quantity: 1, unitPrice: 0 }]
    );
    if (doc.taxPreset) setTaxPreset(doc.taxPreset);
    setCustomTaxRate(Number.isFinite(doc.customTaxRate) ? doc.customTaxRate : 0);
    setDiscountPct(Number.isFinite(doc.discountPct) ? Math.min(100, Math.max(0, doc.discountPct)) : 0);
    if (doc.currency === "CAD" || doc.currency === "USD" || doc.currency === "EUR") setCurrency(doc.currency);
    setIssues([]);
    setWelcomeOff(true);
    setView("app");
    window.scrollTo({ top: 0 });
  };

  const openInvoice = (id: string) => {
    const doc = directory.invoices.find((d) => d.id === id);
    if (doc) {
      loadDocument(doc, "edit");
      return;
    }
    const sum = savedInvoices.find((d) => d.id === id);
    if (!sum) return;
    setDraftId(null);
    setDocStatus("sent");
    setClient({ name: cleanText(sum.clientName), address: "", city: "", email: "" });
    setInvoiceMeta((prev) => ({ ...prev, number: sum.number, date: sum.date }));
    setIssues([]);
    setView("app");
    window.scrollTo({ top: 0 });
  };

  const duplicateInvoice = (id: string) => {
    const doc = directory.invoices.find((d) => d.id === id);
    if (!doc) return;
    loadDocument(doc, "copy");
    flash(t.duplicated);
  };

  const startBlank = () => {
    setDraftId(null);
    setDocStatus("draft");
    setClient({ name: "", address: "", city: "", email: "" });
    setItems([{ id: Date.now(), description: "", quantity: 1, unitPrice: 0 }]);
    setInvoiceMeta({
      number: nextInvoiceNumber(new Date().getFullYear(), lang),
      date: isoDate(new Date()),
      dueDate: "",
      notes: defaultNotes(lang),
    });
    setDiscountPct(0);
    setIssues([]);
    setWelcomeOff(true);
    try { localStorage.setItem("fp_welcome", "1"); } catch { /* ignore */ }
    setView("app");
  };

  const loadSample = () => {
    const sample = sampleInvoice(lang);
    if (!cleanText(company.name)) setCompany(sample.company);
    setClient(sample.client);
    setItems(sample.items.map((item, index) => ({ id: index + 1, ...item })));
    setInvoiceMeta({ number: sample.number, date: sample.date, dueDate: sample.dueDate, notes: sample.notes });
    setTaxPreset(sample.taxPreset);
    setCustomTaxRate(0);
    setDiscountPct(0);
    setCurrency("CAD");
    setDocStatus("draft");
    setDraftId(null);
    setIssues([]);
    setWelcomeOff(true);
    try { localStorage.setItem("fp_welcome", "1"); } catch { /* ignore */ }
    setView("app");
    flash(t.sampleLoaded, 3200);
  };

  const chooseStatus = (status: InvoiceStatus) => {
    setDocStatus(status);
    if (draftId) persistInvoice(true, status);
  };

  const setStoredStatus = (id: string, status: InvoiceStatus) => {
    const doc = directory.invoices.find((d) => d.id === id);
    if (!doc) return;
    const now = new Date().toISOString();
    const onlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
    const saved = saveInvoice(storeRef.current, { ...doc, status, updatedAt: now }, now, onlineNow);
    applyStore(saved.store);
    if (draftId === id) setDocStatus(status);
    flash(t.statusSaved);
  };

  const handleGenerate = () => {
    if (!connReady || locked) return;
    if (isLimitReached) {
      setShowUpgrade(true);
      return;
    }
    const found = invoiceIssues({
      clientName: client.name,
      clientEmail: client.email,
      companyEmail: company.email,
      lines: priced.lines,
      date: invoiceMeta.date,
      dueDate: invoiceMeta.dueDate,
    });
    setIssues(found);
    const blocking = blockingIssues(found);
    if (blocking.length) {
      const message = blocking[0] === "client" ? t.errClient : blocking[0] === "lines" ? t.errLines : blocking[0] === "clientEmail" ? t.errClientEmail : t.errCompanyEmail;
      flash(message);
      return;
    }
    const issued: InvoiceStatus = docStatus === "draft" ? "sent" : docStatus;
    buildInvoicePdf({
      lang,
      currency,
      plan,
      logo,
      company,
      client,
      number: invoiceMeta.number,
      date: invoiceMeta.date,
      dueDate: invoiceMeta.dueDate,
      notes: invoiceMeta.notes,
      status: issued,
      items,
      discountPct,
      taxPreset,
      customTaxRate,
    }).save(invoicePdfName(invoiceMeta.number, lang));
    setDocStatus(issued);
    const keepDraft = !!draftId;
    persistInvoice(keepDraft, issued);
    flash(docStatus === "draft" ? t.issued : lang === "fr" ? "PDF téléchargé." : lang === "es" ? "PDF descargado." : "PDF downloaded.");
    if (!keepDraft) {
      setDraftId(null);
      setInvoicesThisMonth(invoicesThisMonth + 1);
      setInvoiceMeta((prev) => ({ ...prev, number: nextInvoiceNumber(new Date().getFullYear(), lang) }));
    }
  };

  const onLogoFile = async (file: File | undefined) => {
    if (!file || plan !== "pro") return;
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 4_000_000) {
      flash(t.logoBad);
      return;
    }
    try {
      const dataUrl = await readLogoFile(file);
      if (!isLogoDataUrl(dataUrl)) {
        flash(t.logoBad);
        return;
      }
      setLogo(dataUrl);
    } catch {
      flash(t.logoBad);
    }
  };

  /* ─── Local backup (export / import) ─── */
  const flash = (msg: string, ms = 2500) => {
    setToast(msg);
    setTimeout(() => setToast(null), ms);
  };
  const handleSave = () => {
    if (!connReady || plan !== "pro" || locked) return;
    const id = persistInvoice(true, docStatus);
    setDraftId(id);
    flash(typeof navigator !== "undefined" && navigator.onLine ? t.offlineSaved : t.offlineQueued);
  };
  const exportCsv = () => {
    if (directory.invoices.length === 0) {
      flash(t.csvEmpty);
      return;
    }
    const csv = invoicesToCsv(directory.invoices, lang);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = csvFileName(lang);
    anchor.click();
    URL.revokeObjectURL(url);
    flash(t.csvExported);
  };

  const exportData = () => {
    try {
      setLastExport(downloadBackup(lang));
      setReminder(false);
      flash(t.backupExported);
    } catch {
      flash(t.errRead);
    }
  };
  const snoozeReminder = () => {
    try { localStorage.setItem(BACKUP_SNOOZE_KEY, String(Date.now())); } catch { /* ignore */ }
    setReminder(false);
  };
  const onImported = (p: ImportPlan, summary: string) => {
    const numbers = new Set(p.invoices.map((i) => i.number.trim().toLowerCase()).filter(Boolean));
    const ids = new Set(p.invoices.map((i) => i.id));
    const next = {
      ...storeRef.current,
      invoices: storeRef.current.invoices.filter((d) => ids.has(d.id) || numbers.has(d.number.trim().toLowerCase())),
    };
    storeRef.current = next;
    setDocs(next.invoices);
    setClients(next.clients);
    setProducts(next.products);
    setOutbox(next.outbox);
    setSavedInvoices(p.invoices);
    setCompany({ ...EMPTY_COMPANY, ...p.company });
    setInvoicesThisMonth(p.count);
    if (p.lang) setLang(p.lang);
    if (p.currency) setCurrency(p.currency);
    if (p.subChanged) {
      const sub = localStorage.getItem("fp_sub");
      if (isValidSubscriptionId(sub)) {
        setLegacyPro(false);
        checkSubscription(sub);
      }
    }
    flash(summary, 4000);
  };
  const visibleInvoices = plan === "pro" ? savedInvoices : savedInvoices.slice(0, FREE_HISTORY_VISIBLE);
  const hiddenInvoices = savedInvoices.length - visibleInvoices.length;
  const showWelcome = hydrated && !welcomeOff && !cleanText(company.name) && savedInvoices.length === 0 && !cleanText(client.name);
  const previewBlank = priced.lines.every((line) => !line.description && line.amount === 0) && !cleanText(client.name) && !cleanText(company.name);
  const shownStatus = displayStatus(docStatus, invoiceMeta.dueDate, todayIso);
  const field = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-ink-faint";
  const statusOf = (id: string, due: string) => {
    const doc = directory.invoices.find((d) => d.id === id);
    return displayStatus(doc?.status, doc?.dueDate || due, todayIso);
  };

  const handleUpgrade = async (selected: "monthly" | "yearly") => {
    setLoadingCheckout(true);
    try {
      const res = await fetch("/api/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: selected }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        alert(data.error || "Checkout error. Check Stripe configuration.");
        setLoadingCheckout(false);
      }
    } catch {
      alert("Network error. Please try again.");
      setLoadingCheckout(false);
    }
  };

  /* ───────────────────────── Render ───────────────────────── */
  return (
    <div className="min-h-screen bg-paper pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            className="flex items-center gap-2.5 shrink-0 text-left"
            onClick={() => setView("app")}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-ink">
              <span className="font-serif text-sm text-white">F</span>
            </div>
            <div className="hidden sm:block">
              <div className="font-serif text-base leading-tight text-ink">{t.brand}</div>
              <p className="text-[10px] text-ink-faint">
                {plan === "pro" ? (
                  <span className="font-semibold text-pine">{t.proBadge}</span>
                ) : (
                  t.free
                )}
              </p>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-0.5">
            {(["app", "history", "pricing"] as View[]).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                  view === v
                    ? "bg-white text-ink shadow-sm"
                    : "text-ink-soft hover:bg-white/70"
                }`}
              >
                {v === "app" ? t.create : v === "history" ? t.history : t.pricing}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <select
              value={lang}
              onChange={(e) => {
                try { localStorage.setItem("fp_lang_choice", "1"); } catch { /* ignore */ }
                setLang(e.target.value as Lang);
              }}
              className="text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
              aria-label={t.language}
            >
              <option value="fr">FR</option>
              <option value="en">EN</option>
              <option value="es">ES</option>
            </select>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
              aria-label={t.currency}
            >
              <option value="CAD">CAD $</option>
              <option value="USD">USD $</option>
              <option value="EUR">EUR €</option>
            </select>

            {plan === "free" && (
              <span className="hidden text-xs text-ink-faint lg:inline" title={t.usedThisMonth}>
                {invoicesThisMonth}/{FREE_LIMIT}
              </span>
            )}

            <PwaRegister showInstall={plan === "pro" && online} label={t.installApp} />
            {plan === "free" ? (
              <button
                onClick={() => setView("pricing")}
                className="rounded-lg bg-ink px-3 py-1.5 text-sm font-semibold text-white hover:bg-pine-dark"
              >
                <span className="sm:hidden">{t.upgradeShort}</span>
                <span className="hidden sm:inline">{t.upgrade}</span>
              </button>
            ) : (
              <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold px-2.5 py-1 rounded-full border border-emerald-100">
                {t.proAccount}
              </span>
            )}
          </div>
        </div>
      </header>

      {connReady && (
        <ConnectionStatus
          online={online}
          pending={proNow ? pendingInvoiceIds.size : 0}
          note={syncNote}
          labelOnline={t.offlineOnline}
          labelOffline={t.offlineOffline}
          banner={proNow ? t.offlineBanner : t.offlineLockedBanner}
          pendingText={(pendingInvoiceIds.size > 1 ? t.offlinePendingMany : t.offlinePendingOne).replace("{n}", String(pendingInvoiceIds.size))}
          syncedText={t.offlineSynced}
          conflictText={t.offlineConflict}
        />
      )}

      {/* Upgrade modal */}
      {showUpgrade && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-slate-900 mb-2">{t.limitReachedTitle}</h3>
            <p className="text-slate-600 text-sm mb-6">
              {t.limitReachedText.replace("{limit}", String(FREE_LIMIT))}
            </p>
            <div className="space-y-3">
              <button
                disabled={loadingCheckout}
                onClick={() => handleUpgrade("monthly")}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-3 rounded-xl font-semibold"
              >
                {loadingCheckout ? t.loading : t.monthly}
              </button>
              <button
                disabled={loadingCheckout}
                onClick={() => handleUpgrade("yearly")}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white py-3 rounded-xl font-semibold"
              >
                {loadingCheckout ? t.loading : t.yearly}{" "}
                <span className="text-indigo-200 text-sm">{t.yearlyBonus}</span>
              </button>
              <button
                onClick={() => setShowUpgrade(false)}
                className="w-full text-slate-500 py-2 text-sm hover:text-slate-700"
              >
                {t.continueFree}
              </button>
              <CheckoutConsent lang={lang} className="text-center" />
            </div>
          </div>
        </div>
      )}
      {legacyPro && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-xs px-4 py-2 text-center">
          {lang === "fr"
            ? "Votre accès Pro est conservé jusqu'au 31 décembre 2026. Pour le lier à votre abonnement Stripe, écrivez à "
            : "Your Pro access is kept until December 31, 2026. To link it to your Stripe subscription, email "}
          <a href="mailto:lgxpowerna@gmail.com" className="underline">lgxpowerna@gmail.com</a>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 py-6">
        {locked ? (
          <OfflineLock title={t.offlineLockedTitle} body={t.offlineLockedBody} hint={t.offlineLockedHint} />
        ) : (
        <>
        {/* ───── PRICING ───── */}
        {view === "pricing" && (
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-10">
              <h2 className="text-3xl font-bold text-slate-900 mb-2">{t.pricingTitle}</h2>
              <p className="text-slate-600">{t.pricingSub}</p>
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <div className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-1">
                  {t.freePlan}
                </div>
                <div className="text-4xl font-bold text-slate-900 mb-1">{t.freePrice}</div>
                <p className="text-slate-500 text-sm mb-6">{t.freeDesc}</p>
                <ul className="space-y-2.5 text-sm text-slate-700 mb-8">
                  {[t.feature5, t.featureTax, t.featurePdf, t.featureInterac].map((f) => (
                    <li key={f} className="flex gap-2">
                      <span className="text-emerald-500">✓</span> {f}
                    </li>
                  ))}
                  {[t.featureWatermark, t.featureLogo, t.featureOffline].map((f) => (
                    <li key={f} className="flex gap-2 text-slate-400">
                      <span>✗</span> {f}
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => setView("app")}
                  className="w-full border border-slate-300 text-slate-700 py-2.5 rounded-xl font-medium hover:bg-slate-50"
                >
                  {t.continueFree}
                </button>
              </div>

              <div className="relative rounded-2xl bg-ink p-6 text-white shadow-paper">
                <div className="absolute top-4 right-4 bg-amber-400 text-amber-900 text-xs font-bold px-2.5 py-1 rounded-full">
                  {t.popular}
                </div>
                <div className="mb-1 text-sm font-semibold uppercase tracking-wide text-white/70">
                  {t.proPlan}
                </div>
                <div className="flex items-end gap-1 mb-1">
                  <span className="text-4xl font-bold">{t.proPrice}</span>
                  <span className="mb-1 text-white/70">{t.perMonth}</span>
                </div>
                <p className="mb-1 text-sm text-white/80">{t.orYearly}</p>
                <p className="mb-6 text-xs text-white/60">{t.cancelAnytime}</p>
                <ul className="space-y-2.5 text-sm mb-8">
                  {[
                    t.featureUnlimited,
                    t.featureNoWatermark,
                    t.featureOffline,
                    t.featureLogoColors,
                    t.feature3Templates,
                    t.featureHistory,
                    t.featureSupport,
                  ].map((f) => (
                    <li key={f} className="flex gap-2">
                      <span className="text-emerald-300">✓</span> {f}
                    </li>
                  ))}
                </ul>
                <div className="space-y-2">
                  <button
                    disabled={loadingCheckout}
                    onClick={() => handleUpgrade("monthly")}
                    className="w-full rounded-xl bg-white py-2.5 font-semibold text-ink hover:bg-paper disabled:opacity-60"
                  >
                    {t.startMonthly}
                  </button>
                  <button
                    disabled={loadingCheckout}
                    onClick={() => handleUpgrade("yearly")}
                    className="w-full rounded-xl border border-white/20 bg-white/10 py-2.5 font-medium text-white hover:bg-white/15 disabled:opacity-60"
                  >
                    {t.startYearly}
                  </button>
                  <CheckoutConsent lang={lang} dark className="pt-1" />
                </div>
              </div>
            </div>
            <div className="mt-10 text-center text-xs text-slate-400 flex flex-wrap justify-center gap-6">
              <span>🔒 {t.secure}</span>
              
              <span>📄 {t.compliant}</span>
            </div>
          </div>
        )}

        {/* ───── HISTORY ───── */}
        {view === "history" && (
          <div>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl text-ink">{t.historyTitle}</h2>
                {plan === "free" && <p className="mt-1 text-xs text-ink-faint">{t.historyLimit}</p>}
              </div>
              <button type="button" onClick={exportCsv} data-testid="export-csv" className="rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink hover:border-pine">
                {t.exportCsv}
              </button>
            </div>
            <BackupPanel lang={lang} t={t} lastExport={lastExport} onExport={exportData} onImported={onImported} />
            {savedInvoices.length === 0 ? (
              <div className="rounded-2xl border border-line bg-paper-card px-6 py-12 text-center shadow-paper">
                <p className="font-serif text-xl text-ink">{t.noInvoices}</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">{t.emptyPreviewBody}</p>
                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  <button type="button" onClick={loadSample} className="rounded-full bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark">{t.welcomeSample}</button>
                  <button type="button" onClick={startBlank} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink">{t.createFirst}</button>
                </div>
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-line bg-paper-card shadow-paper">
                <ul>
                  {visibleInvoices.map((inv) => {
                    const status = statusOf(inv.id, inv.date);
                    const statusLabel = status === "draft" ? t.statusDraft : status === "paid" ? t.statusPaid : status === "overdue" ? t.statusOverdue : t.statusSent;
                    const statusClass = status === "paid" ? "bg-pine-soft text-pine" : status === "overdue" ? "bg-amber-50 text-brass" : status === "draft" ? "bg-paper text-ink-soft" : "bg-white text-ink";
                    return (
                      <li key={inv.id} className="border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-medium text-ink">
                              {cleanText(inv.number) || "—"}
                              {pendingInvoiceIds.has(inv.id) && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-brass">{t.pendingBadge}</span>}
                            </p>
                            <p className="truncate text-sm text-ink-soft">{cleanText(inv.clientName) || "—"}</p>
                            <p className="text-xs text-ink-faint">{formatLongDate(inv.date, lang) || cleanText(inv.date) || "—"}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-medium text-ink">{formatCurrency(inv.total)}</p>
                            <span className={`mt-1 inline-block rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusClass}`}>{statusLabel}</span>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          <button type="button" onClick={() => openInvoice(inv.id)} className="font-medium text-pine hover:underline">{t.editInvoice}</button>
                          {directory.invoices.some((d) => d.id === inv.id) && (
                            <>
                              <button type="button" onClick={() => duplicateInvoice(inv.id)} data-testid="duplicate-invoice" className="font-medium text-ink-soft hover:text-ink">{t.duplicate}</button>
                              <button type="button" onClick={() => setStoredStatus(inv.id, "sent")} className="text-ink-soft hover:text-ink">{t.markSent}</button>
                              <button type="button" onClick={() => setStoredStatus(inv.id, "paid")} className="text-ink-soft hover:text-ink">{t.markPaid}</button>
                              <button type="button" onClick={() => setStoredStatus(inv.id, "draft")} className="text-ink-faint hover:text-ink">{t.markDraft}</button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {hiddenInvoices > 0 && (
                  <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">
                    +{hiddenInvoices} {t.historyHidden}{" "}
                    <button onClick={() => setView("pricing")} className="font-medium text-pine hover:underline">{t.upgrade}</button>
                  </p>
                )}
              </div>
            )}
            <div className="grid md:grid-cols-2 gap-4 mt-6">
              <section data-testid="client-list" className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="font-semibold text-slate-900 mb-3">{t.clientsTitle}</h3>
                {directory.clients.length === 0 ? (
                  <p className="text-sm text-ink-soft">{t.noClients} {t.clientsHint}</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {directory.clients.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setClient({ name: c.name, address: c.address, city: c.city, email: c.email });
                            setView("app");
                            window.scrollTo({ top: 0 });
                          }}
                          className="text-left text-slate-800 hover:text-blue-700"
                        >
                          <span className="font-medium">{c.name}</span>
                          {(c.city || c.email) && <span className="block text-xs text-slate-500">{[c.city, c.email].filter(Boolean).join(" · ")}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section data-testid="product-list" className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="font-semibold text-slate-900 mb-3">{t.productsTitle}</h3>
                {directory.products.length === 0 ? (
                  <p className="text-sm text-ink-soft">{t.noProducts} {t.productsHint}</p>
                ) : (
                  <ul className="space-y-2 text-sm text-ink">
                    {directory.products.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate">{cleanText(p.name)}</span>
                        <span className="flex items-center gap-3">
                          <span className="text-ink-soft">{formatCurrency(p.unitPrice)}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setItems((prev) => [...prev, { id: Date.now(), description: p.name, quantity: 1, unitPrice: p.unitPrice }]);
                              setView("app");
                              window.scrollTo({ top: 0 });
                            }}
                            className="text-xs font-medium text-pine hover:underline"
                          >
                            {t.addToInvoice}
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ───── APP ───── */}
        {view === "app" && (
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
            {showWelcome ? (
              <section className="order-0 xl:col-span-5 rounded-2xl border border-line bg-paper-card px-5 py-6 shadow-paper sm:px-8 sm:py-8">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pine">{t.welcomeKicker}</p>
                <h1 className="mt-2 max-w-xl font-serif text-3xl leading-tight text-ink sm:text-4xl">{t.welcomeTitle}</h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-base">{t.welcomeBody}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button type="button" onClick={loadSample} data-testid="load-sample-hero" className="rounded-full bg-pine px-4 py-2.5 text-sm font-semibold text-white hover:bg-pine-dark">{t.welcomeSample}</button>
                  <button type="button" onClick={startBlank} className="rounded-full border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink">{t.welcomeStart}</button>
                </div>
                <ul className="mt-5 flex flex-col gap-1.5 text-sm text-ink-soft sm:flex-row sm:gap-6">
                  <li>{t.pointTax}</li>
                  <li>{t.pointLocal}</li>
                  <li>{t.pointPrice}</li>
                </ul>
              </section>
            ) : plan === "free" ? (
              <div className="order-0 xl:col-span-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-paper-card px-4 py-3 text-sm text-ink">
                <h1 className="text-sm font-normal">{t.hero}</h1>
                <button type="button" onClick={() => setView("pricing")} className="whitespace-nowrap font-semibold text-pine hover:underline">{t.seePricing} →</button>
              </div>
            ) : null}
            {showTradeQuote && (
              <div
                role="region"
                aria-label="TradeQuote"
                className="xl:col-span-5 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-sm text-slate-700 flex items-center justify-between gap-3"
              >
                <a
                  href="https://tradequote.faitle.net"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-blue-700 hover:text-blue-800 hover:underline"
                >
                  {TRADEQUOTE_TEXT}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    try { localStorage.setItem(TRADEQUOTE_DISMISSED_KEY, "1"); } catch { /* ignore */ }
                    setShowTradeQuote(false);
                  }}
                  aria-label="Fermer la suggestion TradeQuote"
                  className="shrink-0 text-slate-400 hover:text-slate-600 text-lg leading-none p-1"
                >
                  ×
                </button>
              </div>
            )}
            {reminder && (
              <div role="status" className="xl:col-span-5 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 text-sm text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>💾 {t.backupReminder}</span>
                <span className="flex gap-3 whitespace-nowrap">
                  <button onClick={exportData} className="font-semibold underline">{t.backupNow}</button>
                  <button onClick={snoozeReminder} className="text-amber-700">{t.backupLater}</button>
                </span>
              </div>
            )}
            <div className="order-2 space-y-5 xl:order-none xl:col-span-3">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={loadSample} data-testid="load-sample" className="rounded-full bg-pine px-3 py-1.5 text-sm font-semibold text-white hover:bg-pine-dark">{t.welcomeSample}</button>
                <button type="button" onClick={startBlank} className="rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink">{t.newInvoice}</button>
                <div className="ml-auto flex items-center gap-2 text-xs">
                  {(["draft", "sent", "paid"] as InvoiceStatus[]).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => chooseStatus(status)}
                      className={`rounded-full border px-2.5 py-1 font-medium ${docStatus === status ? "border-pine bg-pine-soft text-pine" : "border-line bg-white text-ink-soft"}`}
                    >
                      {status === "draft" ? t.statusDraft : status === "sent" ? t.statusSent : t.statusPaid}
                    </button>
                  ))}
                  {shownStatus === "overdue" && <span className="font-semibold text-brass">{t.statusOverdue}</span>}
                </div>
              </div>
              <div className="rounded-xl border border-line bg-paper-card p-4 shadow-paper">
                <h2 className="text-sm font-semibold text-slate-700 mb-3">{t.template}</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      onClick={() => applyTemplate(tpl.id)}
                      className="text-left border border-slate-200 hover:border-blue-400 hover:bg-blue-50 rounded-lg p-3 transition"
                    >
                      <div className="font-medium text-sm text-slate-800">
                        {tpl.label[lang]}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{tpl.desc[lang]}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Company + Client */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                  <h2 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-pine-soft text-xs font-bold text-pine">
                      1
                    </span>
                    {t.yourCompany}
                  </h2>
                  <div className="space-y-2.5">
                    <input
                      placeholder={t.companyName}
                      value={company.name}
                      onChange={(e) => setCompany({ ...company, name: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                    <input
                      placeholder={t.address}
                      value={company.address}
                      onChange={(e) => setCompany({ ...company, address: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                    <input
                      placeholder={t.city}
                      value={company.city}
                      onChange={(e) => setCompany({ ...company, city: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        placeholder={t.email}
                        value={company.email}
                        onChange={(e) => setCompany({ ...company, email: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                      <input
                        placeholder={t.phone}
                        value={company.phone}
                        onChange={(e) => setCompany({ ...company, phone: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        placeholder={t.siret}
                        value={company.bn}
                        onChange={(e) => setCompany({ ...company, bn: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                      <input
                        placeholder={t.gstNumber}
                        value={company.gst}
                        onChange={(e) => setCompany({ ...company, gst: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                    </div>
                    <input
                      placeholder={t.qstNumber}
                      value={company.qst}
                      onChange={(e) => setCompany({ ...company, qst: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                    <input
                      placeholder={t.interac}
                      aria-label={t.interac}
                      value={company.interac}
                      onChange={(e) => setCompany({ ...company, interac: e.target.value })}
                      className={field}
                    />
                    {plan === "pro" ? (
                      <div className="flex items-center gap-3 pt-1">
                        <label className="cursor-pointer text-xs font-medium text-pine hover:underline">
                          {t.logoAdd}
                          <input
                            type="file"
                            accept="image/png,image/jpeg"
                            className="sr-only"
                            onChange={(e) => {
                              onLogoFile(e.target.files?.[0]);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        {logo && (
                          <button type="button" onClick={() => setLogo(null)} className="text-xs text-ink-faint hover:text-ink">{t.logoRemove}</button>
                        )}
                        <span className="text-[11px] text-ink-faint">{t.logoHint}</span>
                      </div>
                    ) : (
                      <p className="pt-1 text-[11px] text-ink-faint">{t.logoLocked}</p>
                    )}
                    {issues.includes("companyEmail") && <p className="text-xs text-brass">{t.errCompanyEmail}</p>}
                    <button
                      type="button"
                      onClick={() => { setView("history"); window.scrollTo({ top: 0 }); }}
                      className="text-xs text-blue-600 hover:underline pt-1"
                    >
                      💾 {t.backupLink} →
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                  <h2 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-pine-soft text-xs font-bold text-pine">
                      2
                    </span>
                    {t.clientSection}
                  </h2>
                  <div className="space-y-2.5">
                    {directory.clients.length > 0 && (
                      <select
                        aria-label={t.pickClient}
                        data-testid="client-select"
                        value=""
                        onChange={(e) => {
                          const picked = directory.clients.find((c) => c.id === e.target.value);
                          if (!picked) return;
                          setClient({ name: picked.name, address: picked.address, city: picked.city, email: picked.email });
                        }}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                      >
                        <option value="">{t.pickClient}</option>
                        {directory.clients.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    )}
                    <input
                      placeholder={t.clientName}
                      aria-label={t.clientName}
                      aria-invalid={issues.includes("client")}
                      value={client.name}
                      onChange={(e) => setClient({ ...client, name: e.target.value })}
                      className={field}
                    />
                    {issues.includes("client") && <p className="text-xs text-brass">{t.errClient}</p>}
                    {issues.includes("clientEmail") && <p className="text-xs text-brass">{t.errClientEmail}</p>}
                    <input
                      placeholder={t.address}
                      value={client.address}
                      onChange={(e) => setClient({ ...client, address: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                    <input
                      placeholder={t.city}
                      value={client.city}
                      onChange={(e) => setClient({ ...client, city: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                    <input
                      placeholder={t.email}
                      value={client.email}
                      onChange={(e) => setClient({ ...client, email: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Invoice meta */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <h2 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-pine-soft text-xs font-bold text-pine">
                    3
                  </span>
                  {t.invoiceSection}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-slate-500 mb-1 block">{t.invoiceNumber}</label>
                    <input
                      value={invoiceMeta.number}
                      onChange={(e) =>
                        setInvoiceMeta({ ...invoiceMeta, number: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 mb-1 block">{t.date}</label>
                    <input
                      type="date"
                      value={invoiceMeta.date}
                      onChange={(e) =>
                        setInvoiceMeta({ ...invoiceMeta, date: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 mb-1 block">{t.dueDate}</label>
                    <input
                      type="date"
                      value={invoiceMeta.dueDate}
                      onChange={(e) =>
                        setInvoiceMeta({ ...invoiceMeta, dueDate: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Line items */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-slate-800 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-pine-soft text-xs font-bold text-pine">
                      4
                    </span>
                    {t.items}
                  </h2>
                  <div className="flex items-center gap-3">
                    {directory.products.length > 0 && (
                      <select
                        aria-label={t.pickProduct}
                        data-testid="product-select"
                        value=""
                        onChange={(e) => {
                          const picked = directory.products.find((p) => p.id === e.target.value);
                          if (!picked) return;
                          setItems((prev) => [
                            ...prev,
                            { id: Date.now(), description: picked.name, quantity: 1, unitPrice: picked.unitPrice },
                          ]);
                        }}
                        className="text-sm border border-slate-200 rounded-lg px-2 py-1.5 bg-white max-w-[14rem]"
                      >
                        <option value="">{t.pickProduct}</option>
                        {directory.products.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    )}
                    <button
                      onClick={addItem}
                      className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                    >
                      {t.addLine}
                    </button>
                  </div>
                </div>
                {issues.includes("lines") && <p className="mb-2 text-xs text-brass">{t.errLines}</p>}
                {issues.includes("dueBefore") && <p className="mb-2 text-xs text-brass">{t.dueBefore}</p>}
                <div className="mb-1 hidden grid-cols-[1fr_5rem_7rem_6rem_2rem] gap-2 text-[10px] uppercase tracking-wide text-ink-faint sm:grid">
                  <span>{t.description}</span>
                  <span>{t.qty}</span>
                  <span>{t.unitPrice}</span>
                  <span className="text-right">{t.totalHT}</span>
                  <span />
                </div>
                <div className="space-y-2.5">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_5rem_7rem_6rem_2rem] sm:items-center"
                    >
                      <input
                        placeholder={t.description}
                        value={item.description}
                        onChange={(e) =>
                          updateItem(item.id, "description", e.target.value)
                        }
                        className="col-span-2 w-full rounded-lg border border-line px-3 py-2 text-sm sm:col-span-1"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.quantity}
                        onChange={(e) =>
                          updateItem(item.id, "quantity", parseFloat(e.target.value) || 0)
                        }
                        className="w-20 px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(e) =>
                          updateItem(item.id, "unitPrice", parseFloat(e.target.value) || 0)
                        }
                        className="w-28 px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                      <div className="w-24 text-right text-sm font-medium text-slate-700 py-2">
                        {formatCurrency(item.quantity * item.unitPrice)}
                      </div>
                      <button
                        onClick={() => removeItem(item.id)}
                        className="text-slate-400 hover:text-red-500 p-1 text-sm"
                        title={t.remove}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Notes */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <h2 className="font-semibold text-slate-800 mb-3">{t.notes}</h2>
                <textarea
                  rows={3}
                  value={invoiceMeta.notes}
                  onChange={(e) =>
                    setInvoiceMeta({ ...invoiceMeta, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm resize-none"
                />
              </div>
            </div>

            <div className="order-1 space-y-5 xl:order-none xl:col-span-2">
              <div className="overflow-hidden rounded-xl border border-line bg-paper-card shadow-paper xl:sticky xl:top-20">
                <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-xs font-medium text-ink-soft">
                  <span>{t.livePreview}</span>
                  <span>{t.previewNote}</span>
                </div>
                <div id="invoice-sheet" className="max-h-[52vh] overflow-y-auto bg-white text-sm xl:max-h-[calc(100vh-18rem)]">
                  <InvoiceSheet
                    lang={lang}
                    currency={currency}
                    company={company}
                    client={client}
                    number={invoiceMeta.number}
                    date={invoiceMeta.date}
                    dueDate={invoiceMeta.dueDate}
                    notes={invoiceMeta.notes}
                    priced={priced}
                    logo={logo}
                    showLogo={plan === "pro"}
                    status={shownStatus}
                    blank={previewBlank}
                    blankTitle={t.emptyPreviewTitle}
                    blankBody={t.emptyPreviewBody}
                    onSample={loadSample}
                    sampleLabel={t.welcomeSample}
                  />
                </div>

                {/* Actions */}
                <div className="border-t border-slate-100 p-4 space-y-3">
                  <div>
                    <label className="text-xs text-slate-500 mb-1 block">{t.taxRate}</label>
                    <select
                      value={taxPreset}
                      onChange={(e) => setTaxPreset(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    >
                      {TAX_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label[lang]}
                        </option>
                      ))}
                    </select>
                    {taxPreset === "custom" && (
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={customTaxRate}
                        onChange={(e) =>
                          setCustomTaxRate(() => {
                            const n = parseFloat(e.target.value);
                            return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
                          })
                        }
                        placeholder={lang === "fr" ? "Taux %" : "Custom %"}
                        className="w-full mt-2 px-3 py-2 border border-slate-200 rounded-lg text-sm"
                      />
                    )}
                  </div>

                  <div>
                    <label className="text-xs text-slate-500 mb-1 block">
                      {lang === "fr" ? "Remise %" : lang === "es" ? "Descuento %" : "Discount %"}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={discountPct}
                      onChange={(e) => {
                        const n = parseFloat(e.target.value);
                        setDiscountPct(Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                  </div>

                  {plan === "free" && (
                    <div className="text-xs text-center text-slate-500 bg-slate-50 rounded-lg py-1.5">
                      {invoicesThisMonth}/{FREE_LIMIT} {t.usedThisMonth}
                    </div>
                  )}

                  {plan === "pro" && (
                    <button
                      type="button"
                      data-testid="save-invoice"
                      onClick={handleSave}
                      className="w-full rounded-xl border border-pine/30 py-3 font-semibold text-pine hover:bg-pine-soft"
                    >
                      {t.saveDraft}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="download-pdf"
                    onClick={handleGenerate}
                    className={`w-full rounded-xl py-3 font-semibold text-white ${
                      isLimitReached ? "bg-brass hover:opacity-90" : "bg-ink hover:bg-pine-dark"
                    }`}
                  >
                    {isLimitReached ? t.upgradeToContinue : t.downloadPdf}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    disabled={previewBlank}
                    className="w-full rounded-xl border border-line py-2.5 text-sm font-medium text-ink hover:border-pine disabled:opacity-40"
                  >
                    {t.printInvoice}
                  </button>

                  {plan === "free" && (
                    <p className="text-[11px] text-slate-400 text-center">
                      {t.freeWatermark}
                    </p>
                  )}
                </div>
              </div>

              {plan === "free" && (
                <div className="rounded-xl bg-ink p-5 text-white shadow-paper">
                  <h3 className="font-serif text-lg">{t.goPro}</h3>
                  <p className="mb-3 mt-1 text-sm text-white/75">{t.goProDesc}</p>
                  <div className="mb-3 font-serif text-2xl">
                    {t.proPrice}<span className="text-base font-sans font-normal text-white/70">{t.perMonth}</span>
                  </div>
                  <button
                    onClick={() => setView("pricing")}
                    className="w-full rounded-lg bg-white py-2.5 text-sm font-semibold text-ink hover:bg-paper"
                  >
                    {t.seePricing}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        </>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 backdrop-blur md:hidden" aria-label={t.brand}>
        <div className="grid grid-cols-3">
          {(["app", "history", "pricing"] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`py-3 text-sm font-medium ${view === v ? "text-pine" : "text-ink-faint"}`}
            >
              {v === "app" ? t.create : v === "history" ? t.history : t.pricing}
            </button>
          ))}
        </div>
      </nav>

      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-ink px-5 py-3 text-sm font-medium text-white shadow-lg animate-fade-in md:bottom-6">
          {toast}
        </div>
      )}

      <footer className="mt-12 border-t border-line py-8 text-center text-sm text-ink-soft">
        <p className="mb-1 font-serif text-ink">{t.brand}</p>
        <p>{t.footerTagline}</p>
        <TradeQuoteLink className="mt-3" />
        <LegalFooterLinks lang={lang} className="mt-3" />
        {plan === "pro" && (
          <div className="mt-2">
            <ManageSubscription lang={lang === "en" ? "en" : "fr"} compact />
          </div>
        )}
        <p className="mt-3 text-xs text-slate-400">
          © {new Date().getFullYear()} {t.brand} – Mont-Laurier (QC) – {t.rights}
        </p>
      </footer>
    </div>
  );
}
