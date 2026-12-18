import Link from "next/link";
import { FREE_LIMIT } from "@/lib/plan";
import { CheckoutConsent, LegalFooterLinks } from "@/components/LegalLinks";
import { TradeQuoteLink } from "@/components/TradeQuoteLink";

/** Display prices — must match the Stripe prices behind STRIPE_PRICE_MONTHLY / STRIPE_PRICE_YEARLY. */
export const PRICE_MONTHLY = 9;
export const PRICE_YEARLY = 79;

type PLang = "fr" | "en";

const COPY = {
  fr: {
    title: "Tarifs",
    sub: "Pour les travailleurs autonomes et les petites entreprises du Québec. Cinq factures par mois pour essayer. Pro, à 9 $ par mois ou 79 $ par année, retire la mention gratuite et débloque le logo et le hors ligne.",
    free: "Gratuit",
    pro: "Pro",
    perMonth: "/mois",
    perYear: "/an",
    yearlyNote: `ou ${PRICE_YEARLY} $/an — 2 mois gratuits`,
    taxNote: "Prix en dollars canadiens. Taxes en sus. Paiement sécurisé par Stripe.",
    startFree: "Commencer gratuitement",
    goPro: "Passer à Pro",
    best: "Recommandé",
    freeFeatures: [`${FREE_LIMIT} documents par mois`, ...["PDF en français, avec TPS et TVQ", "Virement Interac et numéros de taxes", "Clients, services et export CSV"]],
    freeMissing: ["Mention « Gratuit » au pied du PDF", "Logo sur le PDF", "Mode hors ligne"],
    proFeatures: ["Factures illimitées", "PDF sans mention gratuite", "Logo de votre entreprise", "Mode hors ligne", "Historique complet", "Abonnement vérifié par Stripe"],
    faqTitle: "Questions fréquentes",
    faq: [["La TPS et la TVQ sont-elles calculées correctement ?", "Oui : TPS 5 % et TVQ 9,975 % calculées séparément sur le montant avant taxes, chacune arrondie au cent, avec vos numéros TPS et TVQ imprimés sur le PDF."], ["Le mode hors ligne est-il inclus ?", "Oui, avec l'abonnement Pro. L'application s'installe sur votre appareil. Vos factures, clients et produits restent consultables sans réseau, et les changements se synchronisent au retour de la connexion. Sans abonnement Pro, FacturePro est verrouillé hors ligne."], ["Faut-il créer un compte ?", "Non. Vos documents et coordonnées restent dans votre navigateur. Votre abonnement Pro est vérifié auprès de Stripe à chaque ouverture et est lié à ce navigateur pour l'instant."], ["Puis-je annuler ?", "Oui, en tout temps, sans engagement : bouton « Gérer / annuler mon abonnement » ou par courriel (page Contact). L'accès Pro reste actif jusqu'à la fin de la période payée ; aucun remboursement pour une période entamée, sauf si la loi l'exige."]],
    other: { href: "/pricing", label: "English" },
    back: "← Retour à l'application",
  },
  en: {
    title: "FacturePro pricing",
    sub: "For freelancers and small businesses in Canada. Five invoices a month to try it. Pro, at $9 a month or $79 a year, removes the free footer and unlocks your logo and offline mode.",
    free: "Free",
    pro: "Pro",
    perMonth: "/mo",
    perYear: "/yr",
    yearlyNote: `or $${PRICE_YEARLY}/yr — 2 months free`,
    taxNote: "Prices in Canadian dollars. Plus applicable taxes. Secure payment by Stripe.",
    startFree: "Start free",
    goPro: "Go Pro",
    best: "Recommended",
    freeFeatures: [`${FREE_LIMIT} documents per month`, ...["French or English PDF with GST and QST", "Interac e-Transfer and tax numbers", "Clients, services and CSV export"]],
    freeMissing: ["“Free” line in the PDF footer", "Logo on the PDF", "Offline mode"],
    proFeatures: ["Unlimited invoices", "PDF without the free line", "Your company logo", "Offline mode", "Full history", "Subscription verified by Stripe"],
    faqTitle: "FAQ",
    faq: [["Are GST and QST calculated correctly?", "Yes: GST 5% and QST 9.975% are computed separately on the pre-tax amount, each rounded to the cent, with your GST and QST numbers printed on the PDF."], ["Is offline mode included?", "Yes, with the Pro plan. The app installs on your device. Your invoices, clients and products stay readable without a network, and changes sync when the connection returns. Without Pro, FacturePro is locked while offline."], ["Do I need an account?", "No. Your documents and details stay in your browser. Your Pro subscription is verified with Stripe each time you open the app and is tied to this browser for now."], ["Can I cancel?", "Yes, anytime: “Manage / cancel my subscription” button or by email (Contact page). Pro stays active until the end of the paid period; no refund for partial periods unless required by law."]],
    other: { href: "/tarifs", label: "Français" },
    back: "← Back to the app",
  },
} as const;

export default function PricingPage({ lang }: { lang: PLang }) {
  const c = COPY[lang];
  const price = (n: number) => (lang === "fr" ? `${n} $` : `$${n}`);
  return (
    <main className="min-h-screen bg-paper">
      <div className="max-w-4xl mx-auto px-4 py-10">
        <div className="flex justify-between items-center mb-8 text-sm">
          <Link href="/" className="text-pine hover:underline">{c.back}</Link>
          <Link href={c.other.href} className="text-slate-500 hover:underline">{c.other.label}</Link>
        </div>
        <div className="text-center mb-10">
          <h1 className="mb-2 font-serif text-3xl text-ink sm:text-4xl">{c.title}</h1>
          <p className="mx-auto max-w-xl text-ink-soft">{c.sub}</p>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-1">{c.free}</h2>
            <div className="text-4xl font-bold text-slate-900 mb-6">{price(0)}</div>
            <ul className="space-y-2.5 text-sm text-slate-700 mb-8 flex-1">
              {c.freeFeatures.map((f) => (
                <li key={f} className="flex gap-2"><span className="text-emerald-500">✓</span> {f}</li>
              ))}
              {c.freeMissing.map((f) => (
                <li key={f} className="flex gap-2 text-slate-400"><span>✗</span> {f}</li>
              ))}
            </ul>
            <Link href="/" className="block text-center w-full border border-slate-300 text-slate-700 py-2.5 rounded-xl font-medium hover:bg-slate-50">
              {c.startFree}
            </Link>
          </section>
          <section className="relative flex flex-col rounded-2xl bg-ink p-6 text-white shadow-paper">
            <span className="absolute right-4 top-4 rounded-full bg-pine-soft px-2.5 py-1 text-xs font-bold text-pine">{c.best}</span>
            <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-white/70">{c.pro}</h2>
            <div className="mb-1 flex items-end gap-1">
              <span className="font-serif text-4xl">{price(PRICE_MONTHLY)}</span>
              <span className="mb-1 text-white/70">{c.perMonth}</span>
            </div>
            <p className="mb-6 text-sm text-white/75">{c.yearlyNote}</p>
            <ul className="space-y-2.5 text-sm mb-8 flex-1">
              {c.proFeatures.map((f) => (
                <li key={f} className="flex gap-2"><span className="text-emerald-300">✓</span> {f}</li>
              ))}
            </ul>
            <Link href="/?view=pricing" className="block w-full rounded-xl bg-white py-2.5 text-center font-semibold text-ink hover:bg-paper">
              {c.goPro}
            </Link>
            <CheckoutConsent lang={lang} dark className="mt-3" />
          </section>
        </div>
        <p className="text-center text-xs text-slate-500 mt-6">{c.taxNote}</p>
        <section className="mt-12">
          <h2 className="text-xl font-bold text-slate-900 mb-4">{c.faqTitle}</h2>
          <dl className="space-y-4">
            {c.faq.map(([q, a]) => (
              <div key={q} className="bg-white rounded-xl border border-slate-200 p-4">
                <dt className="font-semibold text-slate-800">{q}</dt>
                <dd className="text-sm text-slate-600 mt-1">{a}</dd>
              </div>
            ))}
          </dl>
        </section>
        <TradeQuoteLink className="text-center mt-10" />
        <LegalFooterLinks lang={lang} className="mt-3" />
      </div>
    </main>
  );
}
