# BSI IT-Grundschutz Bug-Hunt — 2026-12-17

Code-Audit mit BSI-Grundschutz-Traceability (keine Schutzbedarfsfeststellung, kein Soll-Ist-Vergleich).
8 parallele Collector-Teil-Audits: orders, inventory, Fiskalismus (mydata/verifactu/accounting), public/imports/hr/tables/reports, auth/payment-gateways/standalone/sync, Infrastruktur (mcp/integrations/common/backup/ai/demo/webhooks/roles/audit), kleinere Module + Bootstrap, Web-Frontend.

## Befunde mit Handlungsbedarf

| Sev | Ort | Befund | Tag (unverifiziert, außer 2: ✓) |
|-----|-----|--------|------|
| HIGH | apps/backend/src/modules/public/public-menu.service.ts:186-201 ✓ | Idempotency-Replay scoped nur `branchId+key`, gib gespeicherte Order ohne erneute authoriseTable/Table-Scoping zurück → Cross-Guest-Zugriff inkl. ratingToken; umgeht Table-Session-Gate. Fix: key um tableId erweitern; dup-Return nur wenn `order.tableId === table.id` | APP.3.1, ORP.4 |
| HIGH | apps/backend/src/modules/mydata/mydata.service.ts:1188-1208 + 1310-1318 ✓ | recordRefund kehrt in 2 Pfaden still zurück (kein SUBMITTED SALE receipt; chargeItems.length===0) → Geld zurück ohne Fiscal-Record, ohne FAILED/Retry-Row. Fail-closed nötig | APP.3.1, CON.2 |
| HIGH | apps/backend/src/modules/mydata/mydata.service.ts:1360-1385 ✓ | Refund-PayItem = selbstberechnete `chargeSum` statt tatsächlichem refundAmount → Beleg bilanziert per Konstruktion, kann vom Geldfluss abweichen | APP.3.1, CON.2 |
| HIGH | stock-journal.controller.ts (~1180/1240) + waste-entries.service.ts | Kein SoD: Ersteller eines WasteEntry kann ihn selbst freigeben (approve prüft nur Status, nicht createdById≠approver). Zusätzlich: PENDING_APPROVAL-Waste bucht Lagerbestand sofort ab — Genehmigung nur kosmetisch | ORP.4 |
| HIGH | ledger.service.ts:520-590 | balanceSheet mischt `createdAt`/`paidAt`/`invoiceDate` als Stichtagsbasis → Payables/Cash auf uneinheitlichem As-of-Datum | APP.3.1 |
| HIGH | verifactu/verifactu.service.ts:551-566, 699-745 | Gift-`nextAttemptAt`-Row stallt die ganze Veri*Factu-Kette unbestimmt; fehlendes Zertifikat = endloser stiller Retry, nur Logline. Fix: Fehler/Operator-Alert, nicht nur Log; nextAttemptAt pro Row statt Batch-weit | CON.2, OPS.1.1.3 |
| MEDIUM | orders.service.ts:1906-1916 | requestId-Replay-Shortcut ohne Ownership-Check → Cross-User-Leak des Checkout-Ergebnisses | ORP.4, APP.3.1 |
| MEDIUM | orders.service.ts:2898-3005 | refund zählt Payments nicht in `refundable`, eigener Lock → Refund+Spätzahlung kann Total übersteigen | APP.3.1, ORP.4 |
| MEDIUM | orders.service.ts:2106-2150, settlement.ts | Equal-Share-Split: reject + retry mit stale Share-Count → doppelt verbucht | |
| MEDIUM | sync/sync-url.ts:66-88 | SSRF-Guard (`assertSyncUrlResolves`) deckt Redirects + DNS-Rebinding nach Connect nicht ab (`redirect:'error'`/Post-Connect-IP-Check fehlt) | APP.3.1 |
| MEDIUM | menu/menu.controller.ts:160,193 | bulk-price nur `menu.manage`, kein Confirmation/Rate-Limit; PATCH-Update-Routen ohne ZodValidationPipe, Body in Prisma `update data` gespreitet | APP.3.1 |
| MEDIUM | common/branch-access.service.ts:14 | assertAccess prüft nur Restaurant-Eigenschaft, nicht Branch-Zuordnung → Cross-Branch-Übergriff pro Tenant (menu, nfc, marketing) | APP.3.1, ORP.4 |
| MEDIUM | mydata/mydata.service.ts:2302-2400 | cancelReceipt ohne Idempotency-Guard → doppelte CancelInvoice möglich | APP.3.1, CON.2 |
| MEDIUM | backup/backup.service.ts:228-300 + controller:40-45 | setConfig (S3-Ziel) nur `backup.manage`+InstanceOperatorGuard, kein Owner-Recheck → Admin kann Dumps auf eigenen Endpoint umlenken | APP.3.1, CON.2 |
| MEDIUM | standalone/standalone-books.service.ts:37-76 | Client-gelieferte Refund-/Expense-Beträge nicht gegen Order-Restbetrag gekappt | APP.3.1 |
| MEDIUM | ledger.service.ts:100-140 | CSV-Parser: `,` als Tausender-Trenner → europäische Dezimal-CSV (`1234,56`) wird 100× geparst | APP.3.1 |
| MEDIUM | verifactu.service.ts:640-660 | issuerNif-Ekstention: recordRefund→original.issuerNif, recordPaidOrder→branch.taxId; taxId-Edit nach Go-Live forkt die Chain (seq restart bei 1). Kein Freeze | CON.2 |
| MEDIUM | ledger.service.ts:340-360 | autoMatch greedy nach Amount+Datum, ohne Currency/Sign-/Category-Guard → Silent-Mispostings | APP.3.1, ORP.4 |
| MEDIUM | transfers.service.ts:~95 | Cross-Branch-Transfers ignorieren toBaseQuantity/Unit-Conversions; Einheiten-Guard läuft erst nach Batch+Movement-Write | APP.3.1 |
| MEDIUM | goods-receipts.service.ts (~150) | Überlieferung nie begrenzt/markiert; GRN-Anlage ohne Audit-Row | APP.3.1, ORP.4 |
| MEDIUM | supplier-invoices.service.ts createInvoice | invoiceNumber ohne (branchId,supplierId)-Unique → doppelte Lieferantenrechnung möglich, Betrag nicht gegen GRN/PO validiert | ORP.4 |
| MEDIUM | waste (create) | Genehmigungs-Flow bucht Lagerbestand vor Entscheidung; SoD fehlt | ORP.4 |
| MEDIUM | demo/demo.module.ts:35-70 | DemoGuard registriert, greift aber nur bei gültigem Cookie mit demo:true — StaffApiKey/IntegrationApiKey (Bearer) umgehen ihn komplett | APP.3.1, ORP.4 |
| MEDIUM | notifications.service.ts:88 | notifyByPermission recipient-Resolution ohne restaurantId-Constraint → bei Fehlzuordnung cross-restaurant Notification | APP.3.1 |
| LOW/Auswahl | orders.service.ts:3010-3055 | Stock-Restore: duplicate `returnedItems` im DTO ohne dedupe → 2× Restore | |
| LOW/Auswahl | orders.service.ts:3252-3268 | nextOrderNumber-Sequenz in UTC, nicht lokalem Business-Day | DER.1 |
| LOW/Auswahl | orders.service.ts:820-905 | deleteFinishedOrders beachtet refund-Rows/VF-Records unvollständig | DER.1 |
| LOW/Auswahl | standalone.service.ts:551-560 | takenByUserId frei wählbar → Audit-Zuschreibung manipulierbar | ORP.4 |
| LOW/Auswahl | backup.controller.ts:76-100, 103-143 | exportLocal/download ohne Audit-Row | DER.1 |
| LOW/Auswahl | ai.controller.ts:66-97 | /v1/ai/execute-action nur JwtAuthGuard, ohne Route-Permission/Audit für Mutationen | APP.3.1 |
| LOW/Auswahl | sync.controller.ts | /v1/sync-peer/* ohne @Throttle; SYNC_API_KEY im Klartext in sync_state | ORP.4, CON.2 |
| LOW/Auswahl | push/devices.controller.ts:73 | Device-Token upsert ohne Owner-Bindung → Token-Hijack möglich | APP.3.1, ORP.4 |
| LOW/Auswahl | system/update.service.ts:120 | applyUpdate: keine Throttle, Roh-Error passthrough | APP.3.1, DER.1 |
| LOW/Auswahl | hr.controller.ts:129-131 | Payroll-CSV ohne Cache-Control: no-store | ORP.4, CON.2 |
| LOW/Auswahl | stock-journal.controller.ts (~980) | production/export.csv umgeht hideProductionCosts | APP.3.1, ORP.4 |
| LOW/Auswahl | menu bulk-price, nfc key-minting, marketing-CSV | fehlende Throttles/Row-Caps | APP.3.1 |

## Niedergeschriebene/korrigierte Befunde (nicht fixbar / narrowed)

- `journal/export.csv`-„Leak“: CSV-Spalten enthalten keine Kostenfelder — narrowed auf: Export cappt still bei `take:500` (= abgeschnittene Audit-Ledger).
- Kiosk-`findByRequestId`-Replay: Analog zum public-Fall real, aber branch-scoped, geringer Impact.
- `ordersWithRecords`-Lücke (Refund ohne Chain-Link, Order-Delete) ist real, wurde in den LOW-Batch gesteckt.
- NFC-Tap-Pfad, Tables-Modul, WebSocket-Tenancy, VeriFactu-Kettennummerierung (advisory lock + shared counter): als **sauber** verifiziert.

## Policy-Befunde (Owner-Entscheid, nicht im Code-Batch fixiert)

- **Cross-Branch-Zuordnung (F10, MEDIUM `branch-access.service.ts`)**: `UserBranch` wird nur beim Signup (OWNER + erster Branch) befüllt — es existiert keine Zuweisungs-Infrastruktur für Staff oder später angelegte Branches. Ein harter per-Branch-Check in `assertAccess` würde legitime Nutzer aussperren. Varianten: (a) Check nur für Rollen ≠ OWNER + Zuweisungs-UI, (b) `UserBranch` bei Signup ALLE Branches zuordnen und Check für alle, (c) Status quo dokumentiert lassen. Empfehlung: (a). **Nicht implementiert — Entscheidung offen.**
- **bulk-price Confirmation (MEDIUM `menu.controller.ts`)**: Route hat Zod-Pipe, braucht aber nur `menu.manage`; ein Confirmation-Token/Pflicht-`preview` für non-preview-Runs ist Produktentscheid. **Nicht implementiert — Entscheidung offen.**
- **DemoGuard Allowlist statt Denylist (MEDIUM `demo/demo.module.ts`)**: Refactor ist Produktentscheid (welche Pfade in der Demo erlaubt bleiben; Bearer-Keys umgehen die Cookie-basierte Middleware). **Nicht implementiert — Entscheidung offen.**
- **SYNC_API_KEY Encryption-at-rest (MEDIUM `sync_state.apiKey`)**: Hashing unmöglich (Server braucht den Key), Encryption braucht Instanz-Secret-Mechanismus. **Nicht implementiert — Entscheidung offen.**

## Tag-Verification

- APP.3.1 = "Web-Anwendungen", ORP.4 = "Identitäts- und Berechtigungsmanagement", CON.2 = "Datenschutz" (nicht Architektur!), DER.1 = Konzepte und Vorgehensweisen, OPS.1.1.3 = "Überwachung und Dokumentation der Systeme" — Titel gegen eigenen Wissensstand bestätigt, nicht gegen Original-Compendium-Quelle; alle nicht explizit geprüften Tags sind unverifiziert.

## Verification-Split

- **Belegt (statisch):** alle Befunde. Der Re-Check von 2 Highlights (public replay, mydata refund) wurde manuell gegen den Code bestätigt (✓ in Tabelle), inkl. widened: duplicate returnedItems dedupe fehlt.
- **Nicht belegt:** Live-Verhalten (fiskalische Buchungen, SSRF-Redirect-Fallback, Backup-Exfiltration) gegen eine laufende Instanz/die Provider-Sandbox — hier fehlen Credentials/Freigabe.
