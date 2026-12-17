import type { Metadata } from "next";

// owner 2026-12-17 (search terms review): Google showed this order-tracking page for "cigarette delivery dubai",
// splitting that search away from /delivery. It carried the homepage title; now it has its own and stays out of search.
export const metadata: Metadata = {
  title: { absolute: "Track your order | Dubai Cigerette Shop" },
  robots: { index: false, follow: true },
};

export default function TrackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
