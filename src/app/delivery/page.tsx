import type { Metadata } from "next";
import Link from "next/link";
import { deliveryFacts, H1, H2, Lead, SeoPage } from "@/components/seo-page";
import { aed, brandGroups, CATEGORY_LABEL } from "@/lib/brands";
import { formatWhatsAppNumberForLink } from "@/lib/catalog-data";
import { areaTime, DELIVERY_AREAS, SHARJAH_AJMAN_TIME } from "@/lib/delivery-areas";
import { readSeoStore, SITE_BASE_URL, SITE_OG_IMAGES } from "@/lib/seo-meta";

export const dynamic = "force-dynamic"; // delivery time and fees come from live settings

const description =
  "Cigarette delivery near you in Dubai, Sharjah and Ajman, same day, plus courier to all Emirates. Find your area, delivery time and fee, then order on WhatsApp.";

export const metadata: Metadata = {
  title: { absolute: "Cigarette Delivery in Dubai, Near You | Dubai Cigerette Shop" },
  description,
  alternates: { canonical: "/delivery" },
  openGraph: { type: "website", title: "Cigarette Delivery in Dubai, Near You", description, url: "/delivery", images: SITE_OG_IMAGES },
};

export default async function DeliveryPage() {
  const { settings, products } = await readSeoStore();
  // owner 2026-12-17: "Delivery page vs Talabat": buyers compare us with grocery apps that sell single packs
  const cigBrands = brandGroups(products.filter((p) => p.category === "cigarettes" && p.cartonPrice > 0));
  const popular = ["Marlboro", "Dunhill", "Davidoff", "ESSE", "Winston", "Parliament"]
    .map((n) => cigBrands.find((b) => b.name === n))
    .filter((b): b is NonNullable<typeof b> => !!b);
  const wa = `https://wa.me/${formatWhatsAppNumberForLink(settings.whatsappNumber)}`;
  // answers for the delivery searches the shop shows up for in Search Console ("near me", "same day", "tobacco delivery")
  const faqs = [
    { q: "Is there cigarette delivery near me in Dubai?", a: `Yes, if you are in Dubai, Sharjah or Ajman. Send your area or a location pin on WhatsApp and a rider brings the order in ${settings.expressDeliveryMinutes.replace(/\s*mins?$/i, " minutes")} in Dubai (${SHARJAH_AJMAN_TIME} in Sharjah and Ajman).` },
    { q: "Do you deliver cigarettes in my area?", a: `We deliver across Dubai, Sharjah and Ajman. Areas with their own page and delivery time: ${DELIVERY_AREAS.map((x) => x.name).join(", ")}. Not listed? Send a location pin on WhatsApp. Outside these three Emirates a courier delivers the next day.` },
    { q: "Do you deliver tobacco the same day?", a: "Yes. Orders in Dubai, Sharjah and Ajman are delivered the same day by an express rider. Abu Dhabi, Al Ain, Ras Al Khaimah, Fujairah and Umm Al Quwain get a courier the next day." },
    ...(popular.length
      ? [{ q: "Is a carton cheaper than buying packs from a grocery delivery app?", a: `Compare the pack price in your app with ours: we sell full cartons of 10 sealed packs, so a pack of ${popular[0].name} works out to ${aed(popular[0].min / 10)} (carton from ${aed(popular[0].min)}). One order covers about 10 days for a pack-a-day smoker, and delivery is free from AED ${settings.freeDeliveryThreshold}.` }]
      : []),
    { q: "What can I order for delivery?", a: "Cigarette cartons, IQOS TEREA sticks, disposable vapes, e-liquids, nicotine pouches and shisha tobacco, all from the same WhatsApp chat. Adults 18 and over only." },
    ...settings.faqs.map((f) => ({ q: f.question, a: f.answer })),
  ];
  const jsonLd = [
    {
      "@type": "Service",
      name: "Cigarette delivery in Dubai",
      serviceType: "Tobacco and nicotine product delivery",
      provider: { "@id": `${SITE_BASE_URL}/#organization` },
      areaServed: ["Dubai", "Sharjah", "Ajman", "Abu Dhabi", "Al Ain", "Ras Al Khaimah", "Fujairah", "Umm Al Quwain"].map((name) => ({
        "@type": "AdministrativeArea",
        name,
      })),
      url: `${SITE_BASE_URL}/delivery`,
    },
  ];

  return (
    <SeoPage crumbs={[{ name: "Delivery" }]} faqs={faqs} jsonLd={jsonLd}>
      <H1>Cigarette Delivery in Dubai, Near You</H1>
      <Lead>
        Dubai Cigerette Shop delivers cigarette cartons, IQOS TEREA, vapes and nicotine pouches to your door. {deliveryFacts(settings)}
      </Lead>

      <H2>Delivery times and fees</H2>
      <div className="mt-4 overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
        <table className="w-full text-sm text-zinc-800">
          <thead className="bg-[#0A2F42] text-white text-left text-xs uppercase tracking-wide">
            <tr>
              <th scope="col" className="p-3">Where</th>
              <th scope="col" className="p-3">How</th>
              <th scope="col" className="p-3">Time</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-zinc-100">
              <td className="p-3 font-bold text-[#0A2F42]">Dubai</td>
              <td className="p-3">Express rider</td>
              <td className="p-3">{settings.expressDeliveryMinutes}</td>
            </tr>
            <tr className="border-t border-zinc-100">
              <td className="p-3 font-bold text-[#0A2F42]">Sharjah and Ajman</td>
              <td className="p-3">Express rider</td>
              <td className="p-3">{SHARJAH_AJMAN_TIME}</td>
            </tr>
            <tr className="border-t border-zinc-100">
              <td className="p-3 font-bold text-[#0A2F42]">Abu Dhabi, Al Ain, RAK, Fujairah, UAQ</td>
              <td className="p-3">Courier</td>
              <td className="p-3">Next day</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-zinc-700">
        Express delivery is free on orders of AED {settings.freeDeliveryThreshold} or more. Below that the rider fee is AED{" "}
        {settings.standardDeliveryFee}.
      </p>

      {popular.length > 0 && (
        <>
          <H2>Delivery app or a carton from us?</H2>
          <p className="mt-3 text-sm sm:text-base text-zinc-700">
            Grocery apps deliver single packs from the nearest minimart. We deliver full sealed cartons of 10 packs, any time of day on
            WhatsApp, from {cigBrands.length} cigarette brands, including ones a minimart rarely stocks. Today&apos;s prices:
          </p>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
            <table className="w-full text-sm text-zinc-800">
              <thead className="bg-[#0A2F42] text-white text-left text-xs uppercase tracking-wide">
                <tr>
                  <th scope="col" className="p-3">Brand</th>
                  <th scope="col" className="p-3">Carton (10 packs) from</th>
                  <th scope="col" className="p-3">Works out per pack</th>
                </tr>
              </thead>
              <tbody>
                {popular.map((b) => (
                  <tr key={b.name} className="border-t border-zinc-100">
                    <td className="p-3 font-bold text-[#0A2F42]">{b.name}</td>
                    <td className="p-3">{aed(b.min)}</td>
                    <td className="p-3">{aed(b.min / 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-zinc-700">
            Pay cash or card when the rider arrives, after you check the sealed packs. All brands and variants are on the{" "}
            <Link href="/cigarette-prices-dubai" className="font-bold text-[#0A2F42] underline">cigarette price list</Link>.
          </p>
        </>
      )}

      <H2>Areas we deliver to</H2>
      <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-zinc-700">
        {DELIVERY_AREAS.map((a) => (
          <li key={a.slug}>
            <Link href={`/delivery/${a.slug}`} className="block rounded-xl bg-white border border-zinc-200 px-4 py-2.5 font-bold text-[#0A2F42] hover:border-[#0A2F42]/50">
              {a.name} <span className="font-normal text-zinc-500">· {areaTime(a, settings.expressDeliveryMinutes)}</span>
            </Link>
          </li>
        ))}
        <li className="rounded-xl bg-white border border-zinc-200 px-4 py-2.5">Abu Dhabi, Al Ain, RAK, Fujairah and UAQ · courier, next day</li>
      </ul>

      <H2>How to order</H2>
      <ol className="mt-4 list-decimal pl-6 space-y-2 text-sm sm:text-base text-zinc-700">
        <li>Pick your products in the shop and add them to the tray, or open any product and tap Order on WhatsApp.</li>
        <li>Send the order on WhatsApp with your building name or a location pin. No account is needed.</li>
        <li>The rider brings the sealed products. You check them, then pay by cash or card on delivery.</li>
        <li>
          Follow the order on the <Link href="/track" className="font-bold text-[#0A2F42] underline">tracking page</Link>.
        </li>
      </ol>
      <div className="mt-6 flex flex-wrap gap-2">
        <a href={wa} className="inline-block rounded-xl bg-[#0A2F42] px-5 py-3 text-sm font-extrabold text-white">
          Order on WhatsApp {settings.supportPhoneDisplay}
        </a>
        <Link href="/cigarette-prices-dubai" className="inline-block rounded-xl bg-white border border-zinc-300 px-5 py-3 text-sm font-extrabold text-[#0A2F42]">
          See cigarette prices
        </Link>
      </div>

      <H2>What we deliver</H2>
      <ul className="mt-4 flex flex-wrap gap-2">
        {Object.entries(CATEGORY_LABEL).map(([id, label]) => (
          <li key={id}>
            <Link href={`/category/${id}`} className="inline-block rounded-full bg-white border border-zinc-200 px-3 py-1.5 text-xs font-bold text-[#0A2F42] hover:border-[#0A2F42]/50">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </SeoPage>
  );
}
