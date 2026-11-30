"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/context/store-context";
import { phoneDigits } from "@/lib/wa-bot";

// Asks for the customer's WhatsApp number before a 1-Click order opens WhatsApp (owner 2026-12-01:
// staff call every customer to confirm). The number is remembered on this device for the next order.
export function OneClickPhoneModal() {
  const { pendingOneClick, confirmOneClick, cancelOneClick, customerProfile } = useStore();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!pendingOneClick) return;
    setName(customerProfile.name || "");
    setPhone(customerProfile.phone || "");
    setError("");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cancelOneClick();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOneClick]);

  if (!pendingOneClick) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneDigits(phone)) return setError("Please enter a valid mobile / WhatsApp number, e.g. 050 123 4567.");
    confirmOneClick(name, phone);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 p-4">
      <div className="fixed inset-0" onClick={cancelOneClick} aria-hidden="true" />
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="oneclick-title"
        className="relative z-10 w-full max-w-sm rounded-2xl bg-[#0A0A0E] text-[#F8F6F0] border border-white/10 p-5 space-y-3"
      >
        <h2 id="oneclick-title" className="font-black text-lg">Your WhatsApp number</h2>
        <p className="text-xs text-zinc-400">
          {pendingOneClick.product.title}. We call or message this number to confirm your order and delivery time.
        </p>
        <div>
          <label htmlFor="oneclick-phone" className="block text-[11px] font-mono text-zinc-400 mb-1">Mobile / WhatsApp *</label>
          <input
            id="oneclick-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            autoFocus
            placeholder="+971 50 XXX XXXX"
            value={phone}
            onChange={(e) => { setPhone(e.target.value); setError(""); }}
            aria-invalid={!!error}
            aria-describedby={error ? "oneclick-error" : undefined}
            className="w-full px-3.5 py-2.5 rounded-xl bg-black/60 border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
          />
          {error && <p id="oneclick-error" role="alert" className="mt-1 text-xs text-red-400">{error}</p>}
        </div>
        <div>
          <label htmlFor="oneclick-name" className="block text-[11px] font-mono text-zinc-400 mb-1">Name (optional)</label>
          <input
            id="oneclick-name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-black/60 border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
        <button type="submit" className="w-full py-3 rounded-xl bg-[#25D366] text-black font-black text-sm uppercase tracking-wider">
          Continue on WhatsApp
        </button>
        <button type="button" onClick={cancelOneClick} className="w-full py-2 text-xs text-zinc-400 underline">
          Cancel
        </button>
        <p className="text-[11px] text-zinc-500">Saved on this device for your next order.</p>
      </form>
    </div>
  );
}
