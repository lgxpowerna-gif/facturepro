"use client";

import {
  cleanText,
  formatLongDate,
  formatMoney,
  formatPercent,
  formatQty,
  formatRate,
  invoiceCopy,
  taxRegistration,
  type Currency,
  type DisplayStatus,
  type Lang,
  type PricedInvoice,
} from "@/lib/invoice";

type Party = {
  name: string;
  address: string;
  city: string;
  email: string;
  phone?: string;
  bn?: string;
  gst?: string;
  qst?: string;
  interac?: string;
};

export function InvoiceSheet({
  lang,
  currency,
  company,
  client,
  number,
  date,
  dueDate,
  notes,
  priced,
  logo,
  showLogo,
  status,
  blank,
  blankTitle,
  blankBody,
  onSample,
  sampleLabel,
}: {
  lang: Lang;
  currency: Currency;
  company: Party;
  client: { name: string; address: string; city: string; email: string };
  number: string;
  date: string;
  dueDate: string;
  notes: string;
  priced: PricedInvoice;
  logo: string | null;
  showLogo: boolean;
  status: DisplayStatus;
  blank: boolean;
  blankTitle: string;
  blankBody: string;
  onSample: () => void;
  sampleLabel: string;
}) {
  const copy = invoiceCopy(lang);
  const companyName = cleanText(company.name);
  const clientName = cleanText(client.name);
  const dateLabel = formatLongDate(date, lang);
  const dueLabel = formatLongDate(dueDate, lang);
  const interac = cleanText(company.interac);
  const mark = companyName ? companyName.slice(0, 1).toLocaleUpperCase("fr-CA") : "F";

  if (blank) {
    return (
      <div className="px-6 py-10 text-center">
        <p className="font-serif text-2xl text-ink">{blankTitle}</p>
        <p className="mt-2 text-sm text-ink-soft leading-relaxed">{blankBody}</p>
        <button
          type="button"
          onClick={onSample}
          data-testid="load-sample"
          className="mt-5 inline-flex items-center justify-center rounded-full bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
        >
          {sampleLabel}
        </button>
      </div>
    );
  }

  return (
    <article className="px-5 py-5 sm:px-6 text-ink">
      <div className="h-1 -mx-5 sm:-mx-6 -mt-5 mb-4 bg-pine" />
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex gap-3">
          {showLogo && logo ? (
            // The logo is a local data URL chosen by the business; it is not remote content.
            <img src={logo} alt="" className="h-12 w-24 object-contain object-left" />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-pine text-lg font-serif text-white">{mark}</div>
          )}
          <div className="min-w-0">
            <p className="font-serif text-lg leading-tight truncate">{companyName || copy.yourCompany}</p>
            <p className="truncate text-[11px] text-ink-soft">{cleanText(company.city)}</p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="font-serif text-xl tracking-wide text-ink">{copy.title}</p>
          {(status === "draft" || status === "paid" || status === "overdue") && (
            <p className={`mt-1 text-[10px] font-semibold uppercase tracking-wider ${status === "overdue" ? "text-brass" : "text-pine"}`}>
              {status === "paid" ? copy.paid : status === "draft" ? copy.draft : lang === "en" ? "OVERDUE" : lang === "es" ? "VENCIDA" : "EN RETARD"}
            </p>
          )}
        </div>
      </header>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <dt className="text-ink-faint uppercase tracking-wide">{copy.number}</dt>
          <dd className="font-medium">{cleanText(number) || "—"}</dd>
        </div>
        <div>
          <dt className="text-ink-faint uppercase tracking-wide">{copy.date}</dt>
          <dd className="font-medium">{dateLabel || "—"}</dd>
        </div>
        <div>
          <dt className="text-ink-faint uppercase tracking-wide">{copy.due}</dt>
          <dd className="font-medium">{dueLabel || "—"}</dd>
        </div>
      </dl>

      <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-3">
        <section>
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-pine">{copy.from}</h3>
          <p className="mt-1 text-sm font-medium">{companyName || copy.yourCompany}</p>
          <p className="whitespace-pre-line text-[11px] leading-snug text-ink-soft">
            {[cleanText(company.address), cleanText(company.city), cleanText(company.email), cleanText(company.phone)].filter(Boolean).join("\n")}
          </p>
          <p className="mt-1 text-[10px] text-ink-faint leading-snug">
            {[
              cleanText(company.bn) && `${copy.bn} ${cleanText(company.bn)}`,
              cleanText(company.gst) && `${copy.gst} ${cleanText(company.gst)}`,
              cleanText(company.qst) && `${copy.qst} ${cleanText(company.qst)}`,
            ].filter(Boolean).join(" · ")}
          </p>
        </section>
        <section>
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-pine">{copy.to}</h3>
          <p className="mt-1 text-sm font-medium">{clientName || "—"}</p>
          <p className="whitespace-pre-line text-[11px] leading-snug text-ink-soft">
            {[cleanText(client.address), cleanText(client.city), cleanText(client.email)].filter(Boolean).join("\n")}
          </p>
        </section>
      </div>

      <table className="mt-4 w-full text-xs">
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-wide text-ink-faint">
            <th className="py-1.5 text-left font-semibold">{copy.description}</th>
            <th className="py-1.5 text-right font-semibold">{copy.qty}</th>
            <th className="py-1.5 text-right font-semibold">{copy.amount}</th>
          </tr>
        </thead>
        <tbody>
          {priced.lines.map((line, index) => (
            <tr key={`${line.description}-${index}`} className="border-b border-line/70">
              <td className="py-1.5 pr-2 text-ink">{line.description || "—"}</td>
              <td className="py-1.5 text-right text-ink-soft">{formatQty(line.quantity, lang)}</td>
              <td className="py-1.5 text-right font-medium">{formatMoney(line.amount, currency, lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 ml-auto w-full max-w-[15rem] space-y-1 text-xs">
        <div className="flex justify-between text-ink-soft">
          <span>{copy.sub}</span>
          <span>{formatMoney(priced.subtotal, currency, lang)}</span>
        </div>
        {priced.discountPct > 0 && (
          <div className="flex justify-between text-pine">
            <span>{copy.discount} ({formatPercent(priced.discountPct, lang)})</span>
            <span>-{formatMoney(priced.discountAmount, currency, lang)}</span>
          </div>
        )}
        {priced.tax.lines.map((line) => {
          const reg = taxRegistration(line.code, company.gst, company.qst);
          return (
            <div key={line.code}>
              <div className="flex justify-between text-ink-soft">
                <span>{line.label} ({formatRate(line.rate, lang)})</span>
                <span>{formatMoney(line.amount, currency, lang)}</span>
              </div>
              {reg && <p className="text-[10px] text-ink-faint">{reg}</p>}
            </div>
          );
        })}
        <div className="flex justify-between border-t border-line pt-1.5 font-serif text-base text-pine">
          <span>{copy.total}</span>
          <span data-testid="invoice-total">{formatMoney(priced.total, currency, lang)}</span>
        </div>
      </div>

      {interac && (
        <div className="mt-4 rounded-md bg-pine-soft px-3 py-2 text-[11px]">
          <p className="font-semibold uppercase tracking-wide text-pine">{copy.payment}</p>
          <p className="mt-0.5 text-ink">{copy.interac} {interac}</p>
          <p className="text-ink-soft">{copy.interacHint}</p>
        </div>
      )}
      {cleanText(notes) && (
        <p className="mt-3 text-[11px] leading-relaxed text-ink-soft whitespace-pre-wrap">{cleanText(notes)}</p>
      )}
    </article>
  );
}
