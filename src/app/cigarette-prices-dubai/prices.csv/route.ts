import { brandGroups } from "@/lib/brands";
import { readSeoStore, SITE_BASE_URL } from "@/lib/seo-meta";

export const dynamic = "force-dynamic"; // same live catalog as the page

// CSV cell: quote when it holds a comma, quote or newline; a leading = + - @ is prefixed so spreadsheets do not run it as a formula
const cell = (v: string | number) => {
  let s = String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET() {
  const { products } = await readSeoStore();
  const cigs = products.filter((p) => p.category === "cigarettes" && p.cartonPrice > 0);
  const date = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const rows = [["brand", "product", "carton_price_aed", "in_stock", "date", "url"]];
  for (const b of brandGroups(cigs).sort((a, x) => a.name.localeCompare(x.name)))
    for (const p of b.products)
      rows.push([b.name, p.title, String(p.cartonPrice), p.inStock ? "yes" : "no", date, `${SITE_BASE_URL}/product/${p.id}`]);
  const body = rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `inline; filename="cigarette-prices-dubai-${date}.csv"`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
