# EU/Germany/Greece compliance notes
<!-- qms: id=QMS-21 version=1.0 stand=2026-12-20 autor=chrisadm freigabe=chrisadm naechste-pruefung=2027-06-30 -->

Last updated 20 December 2026. This is the compliance document for this fork: EU law (GDPR, EU VAT Directive) plus the fiscalization regimes the software integrates with — Germany (KassenSichV/TSE via fiskaltrust), Greece (myDATA/AADE via fiskaltrust), Spain (VeriFactu/AEAT). The India-specific notes of the upstream project are not part of this fork. This file is the source text; there is no `/docs/compliance-eu` web page yet.

## This is not legal advice

This document explains how EstiasiPOS is built with reference to EU law (GDPR, EU VAT Directive) and the national fiscalization regimes it ships integrations for — Germany (KassenSichV/TSE via fiskaltrust), Greece (myDATA/AADE via fiskaltrust), Spain (VeriFactu/AEAT). It is not a legal opinion, a certification, or a substitute for review by a qualified lawyer, Steuerberater, or λογιστής. Laws referenced are current as of this document's last-updated date and may have changed since.

## Roles under the GDPR

EstiasiPOS is self-hosted software, not a cloud service operated by the upstream vendor. When a restaurant deploys it on its own server, **that restaurant is the Controller** (Art. 4 Nr. 7 DSGVO) for customer and staff personal data it collects through the app. EstiasiPOS itself is not a processor in a self-hosted deployment — it receives, stores, and processes nothing on its own infrastructure.

Third-party services the *operator* connects are the operator's processors/subprocessors to contract for under **Art. 28 DSGVO**: fiskaltrust (fiscalization), payment gateways, email delivery, hosting provider. The software stores the credentials for these; the data-processing agreements are the operator's job.

Because the entire stack (Postgres, API, web app) runs on hardware the restaurant controls, **Art. 44–49 (third-country transfers) are avoided by construction** — data leaves the operator's server only into services they have chosen.

## GDPR core principles — what the software supports

**Art. 5(1)(b), 5(1)(c) — purpose limitation / minimisation.** Only the data fields actually used by POS/CRM/loyalty features are collected; no speculative profile fields. Customer records (name, phone, order/visit history, loyalty points) are used for order fulfilment and loyalty, not silently repurposed.

**Art. 5(1)(f), 25 — integrity, confidentiality, data protection by design.** Verified in a security audit (see `docs/audit-2026-11`, `docs/BSI-BUGHUNT-2026-12-17/19`):
- Passwords hashed with bcrypt (cost factor 12), never stored or logged in plaintext.
- Session cookies are `httpOnly`, `SameSite=lax` (`apps/backend/src/auth/auth.controller.ts`); JWT sessions re-verified against live user/active status on every request.
- Rate limiting on auth endpoints (`@nestjs/throttler`).
- Role-based authorization and strict tenant/branch isolation enforced server-side (e.g. `BranchAccessService`, `@Auth('customers.manage')` guards on every customer endpoint) — the frontend is never an authorization boundary.
- All money calculations computed server-side with race-safe checkout/refund handling.
- Uploaded files validated by actual file-signature bytes, stored under randomised non-executable names.
- No hardcoded secrets; backend refuses placeholder/short JWT secrets.
- Audit trail via `AuditService` for fiscal and destructive actions (see `mydata.service.ts` double-audits of cancellations).

**Art. 5(1)(e) — storage limitation.** *Not automated.* There is no built-in retention/deletion schedule for old customer records. This is an organisational obligation for the operator (scripted or manual retention policy).

## Betroffenenrechte (data subject rights) — what the software supports

- **Art. 16 (rectification):** customer records editable by staff with `customers.manage`.
- **Art. 17 (erasure):** customer records are hard-deleted, including cleanup of referencing rows (`customers.service.ts` uses a transaction that deletes addresses and nulls/detaches order references before `customer.delete`).
- **Art. 15/20 (access/portability):** *gap.* There is no self-service export endpoint producing a machine-readable copy of one person's data. An operator can fulfil a request manually today; a structured export is a sensible feature request.
- **Staff data:** staff accounts with order/purchase/inventory history cannot be hard-deleted — they are disabled (`isActive: false`) instead. This is defensible (commercial/tax retention duties typically override erasure here); the response body tells the requester why.
- **Art. 12 transparency:** no built-in privacy notice or consent flow. *Gap:* consent capture (e.g. for loyalty marketing under Art. 6(1)(a)/ePrivacy) is an organisational obligation; a printed/posted privacy notice with a contact Point is recommended for every deployment.

## Fiscal / tax law per member state

| Aspect | Germany | Greece | Spain |
|---|---|---|---|
| Fiscalization | KassenSichV + TSE | myDATA / AADE | VeriFactu / AEAT |
| Signaturing | Local middleware (fiskaltrust BYODC) | Cloud (fiskaltrust CloudCloudbox SaaS) | AEAT REST API |
| Receipt proofs | TSE signature + QR | MARK + UID + QR + AuthCode on the bon | QR-URL + AEAT signature |
| Cancellation | DSFinV-K export | `CancelInvoice` via invoiceMark | Storno per VeriFactu |
| Env config | `FISKALTRUST_*` | `MYDATA_*` | `VERIFACTU_*` |

Greek specifics verified in code (`packages/types/src/tax.ts`, `packages/types/src/orders.ts`, `apps/backend/src/modules/mydata/`): only valid Greek VAT rates are accepted (myDATA rejects others), charge items are mapped to myDATA charge types, card/IRIS payments map to myDATA payment types 7/8, and TSE-locked POS payments cannot be issued as card/IRIS. Submissions are queued as `PENDING` and retried by a 5-minute cron; cancellations are audited twice.

Whether invoices fully satisfy **Art. 226/227a Directive 2006/112/EC** (sequential numbering, VAT ID on invoices, country-specific fields such as HSN/Pa. numbers) and each national rule set for *your* registration and turnover bracket is to be confirmed with your tax advisor — this software generates receipts in the right shape, it does not certify fiscal compliance for a specific registration.

## Kassen-/Hardware-Kontext

- **Germany:** a TSE (Stick or Cloud-TSE from fiskaltrust) is required hardware for the KassenSichV; the DSFinV-K export obligation sits on the operator.
- **Greece/Spain:** no mandatory local fiscal hardware in this design — signing happens in the cloud/AADE/AEAT path. Physical network isolation (LAN-only deployment) is the default posture; HTTPS/TLS via reverse proxy for anything internet-reachable is the operator's responsibility.
- KDS/kiosk/NFC hardware follows the separate guides (`docs/KIOSK-AND-KDS.md`, `docs/NFC_SECURITY_ARCHITECTURE.md`); NFC key provisioning is documented and audited.

## Honest UI, on purpose

The download counter is a real, server-side count of actual link click-throughs, starting from zero — never pre-seeded with an invented number. Under the EU **Digital Services Act** advertising/UX practice and the upcoming EU rules on manipulative design patterns, keep it that way.

## Questions

For architecture or security posture questions, [open an issue on GitHub](https://github.com/chrisadm-code/estiasipos/issues). For your own restaurant's obligations as a Controller, fiskaltrust/myDATA/VeriFactu operator, or VAT-registered business, consult a qualified lawyer, Steuerberater, or λογιστής — this document cannot answer those for your specific situation.
