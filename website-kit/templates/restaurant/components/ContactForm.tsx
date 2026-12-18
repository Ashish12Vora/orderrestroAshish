"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { business } from "@/lib/business";

const enquiryTypes = [
  "General Enquiry",
  "Menu Enquiry",
  "Dining Enquiry",
  "Other",
];

const inputClass =
  "w-full border border-charcoal/15 bg-white px-4 py-3.5 text-[15px] text-charcoal outline-none transition-colors focus:border-orange";
const labelClass = "text-[12px] font-semibold uppercase tracking-[0.12em] text-muted";

function ContactFormInner() {
  const searchParams = useSearchParams();
  const presetEnquiry = searchParams.get("enquiry");
  const [enquiryType, setEnquiryType] = useState(
    presetEnquiry && enquiryTypes.includes(presetEnquiry) ? presetEnquiry : enquiryTypes[0]
  );

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") || "");
    const phone = String(data.get("phone") || "");
    const email = String(data.get("email") || "");
    const message = String(data.get("message") || "");

    const lines = [
      `Enquiry from example-restaurant.com`,
      `Type: ${enquiryType}`,
      `Name: ${name}`,
      `Phone: ${phone}`,
      email ? `Email: ${email}` : null,
      `Message: ${message}`,
    ].filter(Boolean);

    const whatsappNumber = business.phoneHref.replace("tel:+", "");
    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(lines.join("\n"))}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="name" className={labelClass}>
            Name
          </label>
          <input id="name" name="name" required className={inputClass} autoComplete="name" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="phone" className={labelClass}>
            Phone Number
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            required
            className={inputClass}
            autoComplete="tel"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="email" className={labelClass}>
          Email
        </label>
        <input id="email" name="email" type="email" className={inputClass} autoComplete="email" />
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="enquiryType" className={labelClass}>
          Enquiry Type
        </label>
        <select
          id="enquiryType"
          name="enquiryType"
          value={enquiryType}
          onChange={(e) => setEnquiryType(e.target.value)}
          className={inputClass}
        >
          {enquiryTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="message" className={labelClass}>
          Message
        </label>
        <textarea id="message" name="message" required rows={5} className={inputClass} />
      </div>

      <button
        type="submit"
        className="mt-2 inline-flex w-fit items-center gap-2.5 bg-orange px-8 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#e55f00]"
      >
        Send Enquiry
      </button>
      <p className="text-[13px] text-muted">
        Sending will open WhatsApp with your enquiry pre-filled to send directly to our team at{" "}
        {business.phone}.
      </p>
    </form>
  );
}

export default function ContactForm() {
  return <ContactFormInner />;
}
