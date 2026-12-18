"use client";

import { useRef, useState, type FormEvent } from "react";
import { Reveal } from "../Reveal";
import CTAButton from "../CTAButton";
import { submitReservation, type ReservationResult } from "@/lib/orderRestro";
import { business } from "@/lib/business";

const inputClass =
  "w-full border border-ivory/20 bg-white/5 px-4 py-3.5 text-[15px] text-ivory outline-none transition-colors focus:border-orange focus-visible:ring-2 focus-visible:ring-orange placeholder:text-ivory/40";
const labelClass = "text-[12px] font-semibold uppercase tracking-[0.12em] text-ivory/60";

type Status = { kind: "idle" } | { kind: "loading" } | { kind: "result"; result: ReservationResult };

export default function BookTableForm() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // One id per booking attempt: a retry after a dropped response reuses it
  // and OrderRestro returns the original booking instead of a second one.
  const requestIdRef = useRef<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const date = String(data.get("date") || "");
    const time = String(data.get("time") || "");
    const reservedAt = date && time ? new Date(`${date}T${time}:00`).toISOString() : "";

    setStatus({ kind: "loading" });
    if (!requestIdRef.current) requestIdRef.current = crypto.randomUUID();
    const result = await submitReservation({
      name: String(data.get("name") || ""),
      phone: String(data.get("phone") || ""),
      guestCount: Number(data.get("guestCount") || 0),
      reservedAt,
      notes: String(data.get("notes") || "") || undefined,
      requestId: requestIdRef.current,
    });
    if (!("error" in result)) requestIdRef.current = null;
    setStatus({ kind: "result", result });
  }

  if (status.kind === "result" && "error" in status.result) {
    return (
      <div className="flex flex-col items-center gap-6 text-center">
        <p className="max-w-md text-[16px] leading-relaxed text-ivory/75">{status.result.error}</p>
        <div className="flex flex-wrap justify-center gap-4">
          <CTAButton href={business.phoneHref} variant="primary">
            Call {business.phone}
          </CTAButton>
        </div>
        <button type="button"
          onClick={() => setStatus({ kind: "idle" })}
          className="text-[13px] uppercase tracking-[0.1em] text-ivory/50 underline underline-offset-4 hover:text-orange"
        >
          Try again
        </button>
      </div>
    );
  }

  if (status.kind === "result" && "requiresCall" in status.result) {
    const r = status.result;
    if (r.requiresCall) {
      return (
        <div className="flex flex-col items-center gap-6 text-center">
          <p className="max-w-md text-[16px] leading-relaxed text-ivory/85">{r.message}</p>
          <div className="flex flex-wrap justify-center gap-4">
            <CTAButton href={r.whatsappUrl} variant="primary" external>
              Message on WhatsApp
            </CTAButton>
            <CTAButton href={`tel:+${r.phone}`} variant="ghost-light">
              Call {business.phone}
            </CTAButton>
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="text-[13px] font-semibold uppercase tracking-[0.2em] text-orange">
          Table Requested
        </span>
        <p className="max-w-md text-[16px] leading-relaxed text-ivory/85">
          Thank you — we&rsquo;ve received your request for {r.guestCount} guests on{" "}
          {new Date(r.reservedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
          . We&rsquo;ll confirm shortly. Call us if your plans change.
        </p>
        <a href={business.phoneHref} className="text-[15px] font-semibold text-orange hover:underline">
          {business.phone}
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="bt-name" className={labelClass}>
            Name
          </label>
          <input id="bt-name" name="name" required className={inputClass} autoComplete="name" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="bt-phone" className={labelClass}>
            Phone Number
          </label>
          <input id="bt-phone" name="phone" type="tel" required className={inputClass} autoComplete="tel" />
        </div>
      </div>

      <div className="grid gap-6 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <label htmlFor="bt-date" className={labelClass}>
            Date
          </label>
          <input
            id="bt-date"
            name="date"
            type="date"
            required
            min={new Date().toISOString().slice(0, 10)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="bt-time" className={labelClass}>
            Time
          </label>
          <input id="bt-time" name="time" type="time" required className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="bt-guests" className={labelClass}>
            Guests
          </label>
          <input
            id="bt-guests"
            name="guestCount"
            type="number"
            min={1}
            max={100}
            defaultValue={2}
            required
            className={inputClass}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="bt-notes" className={labelClass}>
          Notes (optional)
        </label>
        <textarea id="bt-notes" name="notes" rows={2} className={inputClass} />
      </div>

      <Reveal>
        <button
          type="submit"
          disabled={status.kind === "loading"}
          className="inline-flex w-fit items-center gap-2.5 bg-orange px-8 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#e55f00] disabled:opacity-60"
        >
          {status.kind === "loading" ? "Requesting..." : "Request Table"}
        </button>
      </Reveal>
      <p className="text-[13px] text-ivory/45">
        Parties larger than 8 guests will be directed to call or WhatsApp us directly so we can
        arrange the right space.
      </p>
    </form>
  );
}
