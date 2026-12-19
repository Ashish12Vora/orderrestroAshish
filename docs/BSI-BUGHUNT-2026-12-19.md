# BSI IT-Grundschutz Bug-Hunt — 2026-12-19

Code-Audit mit BSI-Grundschutz-Traceability. **Keine** Schutzbedarfsfeststellung, **kein** Soll-Ist-Vergleich, **keine** Zertifizierungsgrundlage — das ist ein Quellcode-Review mit Framework-Spalte.

12 parallele Collector-Teil-Audits über ~59k LOC Backend (40 Module) und die Web-Oberfläche, Delta-first auf die Commits seit dem Pass vom 17.12. (`741c5d4` IRIS = myDATA-Typ 8, `7d72a2b` Terminal-Signaturdaten, `a718305` Griechischer Rechnungs-Parser), danach Re-Check aller offenen Befunde des Vorpasses.

Aufteilung: mydata · verifactu+accounting · orders.service · orders-HTTP/Settlement/Giftcards/KDS · production+manufacturing · stock-journal+waste+transfers+invoice-text · procurement · auth/demo/realtime/push/common · public/tables/menu/nfc/marketing · reports/imports/hr/settings/users/audit · backup/sync/mcp/ai/standalone/bootstrap · Web-Frontend.

**Verifikationsspalte:** ✔ = vom Autor dieses Berichts am Code nachgelesen · ~ = Collector-Befund, nicht selbst nachgeprüft · ✖ = verworfen (siehe unten).

---

## Blocking

| Sev | Ort | Befund | Verif. |
|-----|-----|--------|:------:|
| BLOCKING | `modules/mydata/mydata.service.ts:1165` + `:424` + `:2163-2166` | `recordPaidOrder` speichert `ftPayItemCaseData` als **verschachteltes Objekt** in der `payItems`-JSON; `submitReceipt` reicht dieses Objekt erneut in `parseAadeSignatureData`, das nur `string` akzeptiert und sonst `undefined` liefert. Die bei der Kasse erfasste Provider-Signatur und die AADE-Transaktions-ID fallen damit bei **jeder** Übermittlung weg. Das gesamte Feature aus `7d72a2b` ist wirkungslos: myDATA-Typ-7/8-Belege (Karte/IRIS) gehen ohne die nach A.1155/2023 vorgeschriebene Signatur raus und werden von der Middleware abgelehnt. Der Spec deckt nur die Schreibseite ab. | ✔ |
| BLOCKING¹ | `modules/verifactu/verifactu.service.ts:493-506` | `recordRefund` sucht das Original-F2 mit `environment: s.environment`. Nach einem TEST→PRODUCTION-Wechsel (dem Go-Live-Pfad) findet jede Erstattung einer vor dem Wechsel fakturierten Rechnung kein Original mehr, loggt eine `WARN`-Zeile und gibt `null` zurück — Geld verlässt die Kasse **ohne** Veri*Factu-Beleg und ohne FAILED-Zeile, die ein Operator sehen könnte. ¹nur wenn mit vorhandenen Belegen die Umgebung gewechselt wurde. | ✔ |

---

## High

| Ort | Befund | Verif. |
|-----|--------|:------:|
| `modules/orders/orders.service.ts:573-670` (+ `:1235-1270`, `:1320-1350`, `:3560-3580`) | `addItems()` prüft `status==='OPEN'` und `assertNoPayments()` nur **vor** der Transaktion; in der Tx werden neue Positionen angelegt und `subtotal/taxAmount/totalAmount` per ungefiltertem `tx.order.update({where:{id}})` überschrieben — ohne `status:'OPEN'`-CAS und ohne erneute Zahlungsprüfung. Committet ein Checkout dazwischen, ist die bezahlte und fiskalisierte Rechnung nachträglich mutiert (Beleg ≠ Geld, späte Positionen nie vom Lager abgebucht). `updateOrderItem`/`removeOrderItem`/`rejectKot` haben dieselbe Lücke (dort zusätzlich `order.payments` außerhalb der Tx gelesen). | ✔ (addItems) / ~ (Rest) |
| `orders.service.ts:1772` vs `:1992` | `saveOrderSplit()` sperrt `pg_advisory_xact_lock('split:'+orderId)`, `checkout()` sperrt `'checkout:'+orderId` — **zwei Namespaces**, also nicht gegenseitig ausschließend. `checkout` validiert Gruppe und Saldo vor der Sperre; `saveOrderSplit` kann dann alle `BillSplitGroup`-Zeilen löschen und neu anlegen, während der Checkout `'checkout:'` hält. Zahlung landet auf einer gelöschten Gruppe, `isSplitOrderSettledTx` sieht 0 Gruppen, Bestellung bleibt OPEN — dieselben Positionen sind erneut kassierbar. | ✔ |
| `orders/settlement.ts:213-233` | `changeDue` wird über `kept` (Array nach `filter(l => l.amount > 0)`) summiert, obwohl Wechselgeld beim Absorbieren des Überschusses in Cash-Zeilen entsteht. Wird eine Cash-Zeile durch den Überschuss auf 0 genullt, fällt ihr `changeGiven` aus der Summe — das Geld liegt unverbucht in der Kasse. Die seit dem 17.12. offene Falle ist **ungefixt**. | ✔ |
| `modules/mydata/mydata.service.ts:2593-2597` | `payItemCase()` mappt nur `CASH`→PP=01 und `IRIS`→PP=0A; **jeder** andere Enum-Wert (`BANK_TRANSFER`, `GIFT_CARD`, `STORE_CREDIT`, `WALLET`, `UPI`, `OTHER`, `null`) wird still zu PP=04 (Karte/Typ 7). Eine Banküberweisung wird damit unter einem falschen Pflichtfeld gefiled. | ✔ |
| `modules/mydata/mydata.service.ts:1510-1523` | Die Erstattung spiegelt den Original-Tender **nicht** (entgegen der Commit-Beschreibung): der Zahlungstyp kommt aus dem aufruferseitig übergebenen `method`-Argument, nie aus den gespeicherten PayItems des Verkaufs; ein Multi-Tender-Verkauf wird als ein PayItem erstattet, und eine IRIS/Karten-Erstattung trägt gar keine `ftPayItemCaseData` und ist damit unsigniert. | ✔ (teilw.) |
| `apps/web/components/pos/checkout-panel.tsx:50` + `:798-816` | IRIS steht in der `METHODS`-Liste, aber `OnlinePayment`/`TerminalPayment` sind auf `method === "CARD"` gegated. IRIS geht direkt auf den generischen Kassieren-Knopf: gebucht wird `payments[{method:"IRIS"}]` allein auf das Wort des Kassierers, ohne Settlement-Bestätigung und ohne AADE-Transaktions-ID — und das Backend filed daraus PP=0A / myDATA-Typ 8. | ✔ |
| `demo/demo.module.ts:28` (+ `:20`) | `demoRestricted()` gibt für `GET`/`HEAD`/`OPTIONS` **immer** `false` zurück, **bevor** die DENY-Liste geprüft wird → ein Demo-Cookie (Demo-OWNER hat alle Rechte) kann `GET /v1/backups/export` und `/:id/download` ziehen (kompletter DB-Dump inkl. Kunden- und Zugangsdaten). Zusätzlich ankert die DENY-Regex auf `/v1/(...)`; `/v1/system/update/apply` wird nicht gematcht, ein Demo-Besucher kann ein echtes Self-Update auslösen. | ✔ |
| `sync/sync.service.ts:296` (pull) / `:243` (applyOne) | `pull()` ist `WHERE seq > $1` über `sync_changes` **ohne Tenant-Prädikat**; `applyOne` upsertet bzw. löscht jede Zeile jeder synchronisierten Tabelle per Primärschlüssel. `sync_state` ist eine Zeile mit einem geteilten `apiKey`. Auf einer Mehr-Mandanten-Instanz (`ALLOW_PUBLIC_SIGNUP=true`, geteilte DB) ist das ein vollständiger Cross-Tenant-Lese/Schreib-Kanal. Auf der ausgelieferten Ein-Mandanten-Installation gibt es nichts zu kreuzen — **Rating gilt nur für gehostete Mehr-Mandanten-Setups**. | ✔ |
| `sync/sync-url.ts:66` | `assertSyncUrlResolves()` kehrt für **jedes** IP-Literal früh zurück („die String-Regeln decken das ab"). Tun sie nicht: `BLOCKED_HOST` matcht nur `169.254.`-Präfixe ab Zeilenanfang, `isPrivateV6` nur `fc/fd/fe80`. `https://[::ffff:169.254.169.254]` und `[::ffff:127.0.0.1]` passieren die String-Prüfung, werden von der Resolve-Prüfung übersprungen und von `fetch` kontaktiert → Metadata-Endpunkt erreichbar. | ✔ |
| `modules/gift-cards/gift-cards.service.ts:23-48` | `issue()` akzeptiert jeden positiven `initialValue` — keine Obergrenze, keine zweite Freigabe, kein Tender-/Journal-Eintrag, unter dem breiten `customers.manage`. Ein Nutzer kann ein Inhaberpapier beliebiger Höhe prägen und sofort über `debit()` einlösen. | ✔ |
| `modules/users/users.service.ts:184` | `update()` schreibt `dto.email` **ohne** Unique-Prüfung, während `create()` sie hat (`:82-88`, `ConflictException`). Ein Edit kann ein zweites Konto mit derselben E-Mail erzeugen; der Login-per-E-Mail scannt bis zu 10 Treffer und wird mehrdeutig. | ✔ |
| `modules/hr/hr.controller.ts:147-285` | Alle Gehalts-/Payroll-Routen (`/hr/pay`, `/hr/payroll`, `/:id`, `slip`, `export.csv`) hängen nur an `@Auth('staff.manage')` — derselbe Recht, der für Dienstpläne reicht. Jeder Schichtleiter liest jedes Gehalt. Zusätzlich fehlt den JSON-Endpunkten `Cache-Control: no-store` (nur `exportCsv` setzt es). | ✔ |
| `backup/backup.service.ts:305` | `clearConfig()` ist nur `@InstanceAuth('backup.manage')` und ruft — anders als `setConfig()` (`:233`) und `restore()` (`:638`) — **kein** `requireOwner()`. Jede ADMINISTRATOR-Rolle mit `backup.manage` kann die `backup_config`-Zeile still löschen; `checkSchedule()` steigt dann beim ersten `if (!config) return` aus, geplante Offsite-Backups stoppen ohne Owner-Meldung. | ✔ |
| `orders.service.ts:820-905` | `deleteFinishedOrders()` hard-deletet PAID/CANCELLED-Bestellungen (Cascade auf Items, Payments, KOTs, Refunds, Punkte, Giftcard-Einlösungen). Einziger Fiscal-Guard ist `verifactu.ordersWithRecords()` — **myDATA** wird gar nicht geprüft, vorhandene `Refund`-Zeilen (real aus der Kasse geflossenes Geld) weder geprüft noch erhalten, und `monthlyLock` wird nie konsultiert, obwohl `refund()` `monthlyLock.assertInstantOpen()` aufruft. | ✔ (Guard gelesen) |
| `modules/inventory/production-cost-visibility.ts:44` | `hideProductionCost()` nullt nur `unitRate` und `lineCost`. OUTPUT-Zeilen tragen zusätzlich `allocatedCost` und `goodUnitCost` (geschrieben in `production.service.ts:1025-1026`) — genau die Stückkosten, die verborgen werden sollen, gehen unverändert an Aufrufer ohne `production.report`. | ~ |
| `modules/inventory/manufacturing.service.ts:53` | `settings()` liefert `latest.unitCost` (4 dp) der zuletzt bepreisten Buchung an jeden Inhaber von `production.record` — ein Kosten-Lesepfad, der `production.report` nicht konsultiert. | ~ |
| `modules/inventory/waste-entries.service.ts:141` / `:137` | Über-Schwellen-Waste wird als `PENDING_APPROVAL` angelegt, aber `consumeStock` + `WasteLog` laufen **in derselben Transaktion** davor — die Freigabe schaltet nur eine Spalte um, und der Report zählt PENDING bereits als Verbrauch. Zusätzlich kommt `canApprove` aus `production.void`, sodass ein Ersteller mit `void` direkt `POSTED` schreibt und die Queue nie sieht; `reject`/`reverse` haben gar keinen Selbst-Check. | ✔ |
| `modules/inventory/stock-journal-entries.service.ts:421` | Journal post/void hat keine Vier-Augen-Stufe und keinen Wert-Schwellwert: derselbe `journal.manage`-Inhaber kann eine CORRECTION/TRANSFER anlegen, buchen und (via `production.void`) stornieren. | ~ |
| `modules/verifactu/verifactu.service.ts:860-876` | `REJECTED` ist terminal und fällt aus der Pending-Menge; **kein** Codepfad erzeugt je einen ANULACION-Beleg (`cancelXml`/`cancelHash` und der Enum-Wert sind toter Code). Eine abgelehnte oder falsch ausgestellte Rechnung kann nie legal storniert werden, die Kette hasht weiter. | ~ |
| `modules/verifactu/verifactu.service.ts:457,514` + `modules/settings/settings.service.ts:96-140` | `taxId` bleibt mit vorhandenen Belegen editierbar (kein Freeze, keine Bestätigung). Neue Verkäufe starten eine neue `issuerNif`-Kette bei seq 1, Erstattungen alter Verkäufe hängen über `original.issuerNif` an der alten Kette — beide ziehen aus **einem** `nextNumber`/`nextRefundNumber`-Zähler, jede Kette bekommt Lücken. | ~ |
| `modules/accounting/accounting.service.ts:71-86` | `deleteExpense()` prüft nur den `cashClosing` des Ausgabentags, nie `monthlyLock` — eine Ausgabe in einem geschlossenen Monat wird hard-deleted, der eingefrorene `MonthlyClosing`-Snapshot divergiert still, und `BankTransaction.expenseId` (kein FK) zeigt ins Leere. | ~ |
| `modules/inventory/goods-receipts.service.ts:137-213` + `supplier-invoices.service.ts:57-84` | Überlieferung wird nie gegen `quantityOrdered` gedeckelt oder markiert (10 000 kg gegen 10 kg bestellt läuft still durch); `SupplierInvoice.goodsReceiptId` ist nicht unique → dieselbe Lieferung ist mehrfach fakturierbar; `totalAmount` wird nie gegen GRN/PO geprüft (`positive()` reicht). | ~ |
| `system/update.service.ts:95` | `applyUpdate()` deployt den Tag, den `api.github.com` liefert, ohne Signatur-/Digest-Pin und ohne Repo-Allowlist. | ✔ (teilw.) |

---

## Medium (Auswahl)

| Ort | Befund | Verif. |
|-----|--------|:------:|
| `modules/settings/settings.service.ts:70-76` | `get()` liest Restaurant+Branch **ohne `select`** und liefert unter `settings.manage` u. a. `branch.kioskToken` (Bearer-URL-Credential für unauthentifizierte Kiosk-Bestellung) und `printerHost` im Klartext. `getDisplay()` zeigt das korrekte Allow-List-Muster. | ✔ |
| `modules/reports/reports.controller.ts:50` | Beide Export-Endpunkte liefern Umsatz-/Steuer-/Kundendaten ohne `Cache-Control: no-store` (anders als das bereits gehärtete HR-CSV). | ~ |
| `modules/audit/audit.service.ts:70` | `AuditLog` hat keine `restaurantId`; Scoping läuft über die nullbare `User`-Relation. Löscht ein Akteur sein Konto (möglich, solange keine Order/PO-Historie hängt — genau der Admin-Fall), werden alle früheren Einträge unauffindbar. | ~ |
| `modules/audit/audit-action.ts:63` | Audit-Interceptor schreibt fire-and-forget, Fehler enden in `logger.warn` — eine Mutation kann ohne Audit-Zeile committen. | ~ |
| `modules/imports/imports.service.ts:457` | Menü-Zeile ohne Steuerspalte wird mit `taxRatePercent: 0` angelegt; der Griechisch-VAT-Guard (`:253`) feuert nur wenn das Feld gesetzt ist → 0%-Artikel per Import auf einem myDATA-Branch. | ~ |
| `modules/dashboard/dashboard.service.ts:189` | `getTrends()` liefert Waste-Kosten (Menge × `unitCostAtWaste`) an jeden mit `dashboard.sales.view`, ohne `inventory.manage`-Gate. | ~ |
| `modules/paging/paging.service.ts:310` | WEBHOOK-Buzzer fetcht operator-gelieferte `webhookUrl`; Validierung erlaubt bewusst RFC1918 und folgt Redirects → `settings.manage` wird zum SSRF-Primitiv. | ~ |
| `modules/settings/settings.service.ts:120` | `updateBranch()` reicht das Client-DTO direkt an `prisma.branch.update` — `printerConnection:'NETWORK'` + beliebiger `printerHost` lässt den Server rohe TCP/9100-Verbindungen zu gewählten Hosts öffnen. | ~ |
| `modules/public/public-menu.service.ts:186-216` | F4 ist **narrowed, nicht gefixt**: Replay prüft jetzt `tableId`, überspringt den Guard aber wenn `replayOrder.tableId` null ist, und gibt weiterhin vollen Order-Inhalt plus frisches `ratingToken` zurück. | ~ |
| `modules/tables/table-sessions.service.ts:165-170` | Per-Source-Fehlblock liegt in einer In-Memory-Map, die bei `size>5000` komplett geleert wird (`sourceFails.clear()`) — ein Angreifer mit >5000 rotierenden Source-Keys setzt sein eigenes Budget zurück. | ~ |
| `modules/menu/menu.controller.ts:159-171` | `bulk-price` weiterhin nur `menu.manage`, kein `@Throttle`, kein Bestätigungstoken; `preview` defaultet auf `false` → ein einfacher POST schreibt alle Preise sofort. | ~ |
| `modules/nfc/nfc.controller.ts:71-81` | `createTag` und `rotate` ohne `@Throttle` (anders als `:id/test`), jedes Mal drei frische AES-Keys → unbegrenztes Key-Minting. | ~ |
| `modules/marketing/marketing.controller.ts:209-226` | `audience.csv`: kein Throttle, kein Row-Cap (`findMany` über alle Kunden), kein `no-store`, keine Audit-Zeile. | ~ |
| `modules/accounting/ledger.service.ts:47-50` | `num()` entfernt Kommas komplett → `1234,56` wird `123456`, `1.234,56` wird `1.23456` (100×/1000×). Zusätzlich `toIsoDate` nimmt bei Slash-Daten Tag-zuerst an (US mm/dd wird still vertauscht), kein Currency-Guard. | ~ |
| `modules/accounting/ledger.service.ts:217-259` | `autoMatch` matcht nur Betrag ±0,005 und ±5 Tage, ohne Reference/Currency/Kategorie, auch über geschlossene Monate. | ~ |
| `modules/accounting/accounting.service.ts:216-260` | `closeDay` konsultiert `monthlyLock` nicht, nur die Existenz eines `cashClosing`. | ~ |
| `ai/ai.service.ts:452` | Ohne `branchId` fällt `executeAction()` auf den ersten Branch zurück, **ohne** `branchAccess.assertAccess()` (der explizite Pfad hat es) → mutierende Tools gegen einen fremden Branch. | ~ |
| `mcp/mcp-tools.builder.ts:360` | `executeAuthorized()` prüft `requiredPermission` korrekt, aber bindet keinen Audit-Event; `clock_in`/`clock_out` (`:930`,`:951`) haben **gar keine** `requiredPermission`. | ~ |
| `standalone/standalone-books.service.ts:37` | Idempotenz-Lookup nur über `clientRequestId` (global `findUnique`), Key-Space wählt das Telefon → Kollision zweier Restaurants liefert `{status:'duplicate'}` und leakt fremde `refundId`/`expenseId`. | ~ |
| `standalone/standalone-books.service.ts:181` | `tillClosing()` upsertet client-gelieferte Kassenwerte (bis 100 Mio.) und überschreibt eine bereits gezählte Tageszeile — ohne `monthlyLock`, ohne Audit. | ~ |
| `backup/backup.service.ts:145` | `s3Client()` baut aus operator-geliefertem Endpoint ohne Scheme-/Host-Validierung (kein Private-Address-Check, kein HTTPS-Zwang). | ~ |
| `main.ts:144` | `useStaticAssets(uploadsDir(), {prefix:'/api/uploads/'})` serviert jede hochgeladene Rechnung/Menü-Foto **ohne Authentifizierung**. | ~ |
| `docker-compose.yml:9` | `POSTGRES_PASSWORD` fällt auf das Literal `estiasipos_dev_pw` zurück, `.env.example:2` liefert `change-me`. | ✔ |
| `orders.service.ts:1906-1916` | RequestId-Replay jetzt branch-scoped (kein Cross-Tenant mehr), vergleicht aber weiterhin nur die requestId — eine wiederverwendete/kollidierte ID für anderen Betrag liefert still „Erfolg", ohne Zahlungszeile. | ~ |
| `orders.service.ts:2106-2150` | `equalShareCount` wird unvalidiert auf die Zahlungszeile geschrieben; Betrag und „Share bereits bezahlt" sind rein clientseitig. | ~ |
| `orders.service.ts:3252-3268` | `nextOrderNumber` leitet `datePart` aus `new Date().toISOString()` (UTC) ab; für einen griechischen Branch (UTC+2/+3) werden Bestellungen zwischen lokaler und UTC-Mitternacht unter dem Vortag nummeriert. | ~ |
| `verifactu.service.ts:704-732` | `this.sending` ist ein Pro-Prozess-Boolean ohne DB-Claim — mehrere Replicas submitten dieselbe Kette parallel an die AEAT. | ~ |
| `verifactu.service.ts:784-892` | `submitChain` gibt `recs.length` zurück (und `sendNow` als `{sent}`), auch wenn die AEAT `REJECTED`/`ERROR` lieferte. | ~ |

### Nachtrag 2026-12-19 (Medium-Runde, Branch `fix/bsi-2026-12-19-mediums`)

| Befund | Status |
|--------|--------|
| `settings.get()` SELECT * | **gefixt** — Allow-List-Projektion (`19f2975`); `kioskToken`/`printerHost` bleiben bewusst lesbar (Settings-UI braucht beide, `settings.manage`-only) |
| Reports-Export ohne `no-store` | **gefixt** — `:key/csv` via `@Header`, `:key/export` via `res.setHeader` (`19f2975`) |
| `getTrends()` Waste-Kosten | **gefixt** — Gate auf `inventory.manage`, Serie wird genullt statt weggelassen (`19f2975`) |
| `ledger num()` Komma/Dezimal | **gefixt** — Dezimalzeichen anhand des letzten Separators; mm/dd-Heuristik bewusst **nicht** geändert (indische Bank-Export-Default, bestehender Test deckt dd/mm ab) (`19f2975`) |
| Menu `bulk-price` ohne Throttle | **gefixt** — 5/min wie das andere Bulk-Endpoint (`a77ee3a`); `preview:false`-Default bleibt (Feature-Zweck) |
| NFC `createTag`/`rotate` ohne Throttle | **gefixt** — je 30/min (`a77ee3a`) |
| Marketing `audience.csv` | **gefixt** — 30/min, `no-store`, 500-Zeilen-Cap wie `send()`, Audit-Zeile `campaign.audience_exported` (`a77ee3a`) |
| `closeDay` ohne monthlyLock | **gefixt** — `assertDayOpen` vor dem Closing (`04d1bed`) |
| AI `executeAction` Fallback ohne assertAccess | **gefixt** — Fallback läuft jetzt durch denselben Check (`04d1bed`); materiell war der Pfad schon restaurant-scoped |
| `clock_in`/`clock_out` ohne requiredPermission | **bewusst nicht geändert** — REST lässt Self-Service-Stempeln ohne Permission zu (`attendance.controller.ts:64`); MCP-Parität statt härterer Regel |
| MCP `executeAuthorized` auditlos | **gefixt** — mutierende Tools schreiben `mcp.<tool>`-Audit-Zeile nach Commit (`04d1bed`) |
| `standalone-books` Idempotenz global | **gefixt** — Lookups branch-scoped (`f2516fa`); Unique-Keys bleiben global |
| `tillClosing` ohne monthlyLock | **gefixt** — `assertDayOpen` vor dem Upsert (`f2516fa`) |
| `sourceFails` Global-Reset >5000 | **gefixt** — `pruneSourceFails()` räumt selektiv, aktive Locks überleben (`f2516fa`) |
| Veri*Factu Pro-Prozess-Claim | **gefixt** — DB-Lease über `nextAttemptAt` (60 s), gestorbene Claims gealtert über `staleGate` (`f2516fa`) |
| `submitChain` Rückgabewert zählt REJECTED | **gefixt** — nur `Correcto`/`AceptadoConErrores` zählen (`f2516fa`) |
| `/api/uploads/` unauthentifiziert | **bewusst so** — Verzeichnis enthält ausschließlich UUID-benannte Bilder (jpg/png/webp/gif, Filter + Magic-Bytes; Zertifikate/CSVs laufen über memoryStorage), Kiosk braucht menü-Fotos ohne Login — public-by-URL wie `Table.qrToken` |
| `POSTGRES_PASSWORD`-Fallback | **gefixt** — `:?`-Syntax verweigert Start ohne `.env`, auch im `DATABASE_URL` (`168796c`) |
| requestId-Replay ohne Betragsvergleich | **gefixt** — wiederverwendete ID mit anderem Betrag → 409 (`168796c`) |
| `equalShareCount` unvalidiert | **bewusst nicht geändert** — zod-Schema validiert bereits (int 1..50), Preisrechnung serverseitig via `equalShareCharge` aus gespeicherten Zeilen |
| `nextOrderNumber` UTC-Tag | **gefixt** — `localDate` mit Branch-Timezone (Fallback Asia/Kolkata wie monthly-lock) (`168796c`) |
| S3-Endpoint ohne Validierung | **gefixt** — `assertSyncUrl` + `assertSyncUrlResolves` (https, öffentlich) vor `setConfig` (`168796c`) |
| WEBHOOK-Buzzer SSRF-Fläche | **bewusst so** — Base-Station sitzt im LAN des Restaurants (RFC1918 erlaubt per Kommentar), Link-Local/Metadaten bleibt blockiert |
| `printerHost` TCP/9100 | **bewusst so** — Backend verbindet zum Netzwerkdrucker im Restaurant-LAN, Zielwahl ist der Funktionszweck |
| Audit-Log ohne `restaurantId` | **gefixt** — denormalisierte Spalte + Migration `20261219160000_audit_log_restaurant_id` mit Backfill; `record()` pinnt via Aufrufer, Listen scoping auf Spalte mit Legacy-Fallback (`9d514bf`) |
| Audit-Interceptor fire-and-forget | **bewusst so** — Audit darf nie die Mutation blockieren; Fehlschlag bleibt `logger.warn` sichtbar |
| Menü-Import 0%-Default auf GR | **gefixt** — Per-Zeilen-Warnung bei fehlender Steuerspalte; Import läuft weiter (0% ist legale GR-Rate) (`9d514bf`) |
| Public-Replay null-`tableId` | **nicht reproduzierbar** — `createOrAdd` legt nur Orders unter `tableId: table.id` an bzw. mergt in offene Orders derselben Tabelle; Tabellenlosen Orders kann kein Public-Order-Key zugeordnet werden. Token-Replay ist der Idempotenz-Contract. |


---

## Verworfen (mit Grund)

- ✖ **„`report-schedules` validiert `reportKey` nur gegen `REPORT_CATALOG`, kein `assertCanViewReport`" (BLOCKING).** Falsch. `modules/reports/report-schedules.controller.ts:63` ruft `assertCanViewReport(u.permissions, body.reportKey)` **vor** `schedules.create()`. Der Service prüft zusätzlich den Katalog. Der Collector hat den Controller nicht gelesen. Klassischer Fall „Guard liegt in der Datei, die der Collector nicht geöffnet hat".
- ✖ **„`POST /production` mit `post:true` umgeht `production.post`" (BLOCKING).** Falsch. `stock-journal.controller.ts:848-854` prüft `if (dto.post && !permissionSatisfied(u.permissions,'production.post')) throw ForbiddenException`. Der Collector hat nur den Service gesehen, nicht den Controller-Guard.
- ~ **„`applyUpdate` deployt ein beliebiges Image" → narrowed.** `updater/server.js` tauscht ausschließlich den **Tag** des Images, das der Container bereits fährt (gleiches Repository), und `VERSION_RE = /^\d+\.\d+\.\d+$/` lässt nur reine x.y.z-Tags zu. Der echte Defekt ist der **Default-Credential** `estiasipos-restaurant-updater` vor dem Docker-Socket (beliebiger veröffentlichter Semver dieses Repos, erzwungenes Downgrade/Upgrade), nicht „arbitrary image".
- ✖ **„`journal/export.csv` leakt Kosten"** — bereits im Vorpass narrowed; `P6` bestätigt: der Journal-CSV nutzt eine explizite Nicht-Kosten-Spaltenliste. Verbleibend: stiller `take:500`-Cap.
- ✖ **„`notifyByPermission` Cross-Restaurant"** — im Vorpass gefixt; `P8` bestätigt (`restaurantId`-Pin gesetzt). Offen bleibt nur `notifyUser` ohne Restaurant-Validierung.
- ✔ **Sauber verifiziert:** bcrypt-Kostenparität mit Dummy-Hash-Padding, HS256-Pinning der Passport-Strategie, DENY-gewinnt-Berechtigungen, Rollen-Ceiling, gehashte API-Keys mit Rate-Limit, Webhook-HMAC über exakten Raw-Body mit Zeitfenster und Dedupe, Zahlungsbeträge aus dem Provider-Lookup statt aus dem Webhook-Body, Session-Code-Entropie mit Doppel-Lockout, `getStatus`-Redaktion, Rider-Location-Masking, Formel-Injection-Schutz bei Import **und** Export, `downloads/` als serverseitige Whitelist, `units.toBaseQuantity`-Guard in `parseConversions`, Produktions-Kostenrechnung mit `Prisma.Decimal`/HALF_UP/Rest-Zuweisung und Advisory-Lock-Entry-Nummern, Veri*Factu-Kettenmechanik (Lock + Settings-Zeilen-Serialisierung).

---

## Re-Check der Befunde vom 2026-12-17

| Befund | Status |
|--------|--------|
| Refund ohne Fiscal-Record (`chargeItems.length===0`) | **gefixt**, narrowed: FAILED-Stub wird geschrieben, belegt aber die unique `refundId` und blockiert jede spätere Re-Fiskalisierung |
| Refund-PayItem = `chargeSum` statt `refundAmount` | **gefixt**, narrowed: nur noch ≤5-Cent-Drift, die PENDING verschickt und in der Middleware immer scheitert |
| `cancelReceipt` ohne Idempotenz | **gefixt** via CAS + stabile `x-operation-id`; Retry nach Erfolg liefert jetzt 400 |
| Gift-`nextAttemptAt` stoppt Veri*Factu-Kette | **narrowed**: 7-Tage-`staleGate` + ERROR-Schreiben beenden den stillen Dauerstall; fehlendes Zertifikat schreibt aber bis zu 100 Zeilen pro Minute auf ERROR ohne Backoff/Alert |
| `issuerNif`-Fork bei taxId-Edit | **offen und erweitert** (siehe High) |
| `balanceSheet` mischt Stichtage | **narrowed, offen** (Payroll nach `periodEnd`, Supplier nach `invoiceDate`, aktueller Bestand; Refunds ohne Methodenfilter gegen Cash) |
| CSV-Komma/Parser | **offen** (+ mm/dd, kein Currency-Guard, Dedupe verwirft echte Zeilen) |
| `autoMatch` greedy | **offen** |
| `branch-access` ignoriert `UserBranch` | **offen** (als bewusst dokumentiert) |
| DemoGuard Bearer-Bypass | **offen**, strukturell unverändert |
| Push-Device-Token ohne Owner-Bindung | **offen** |
| `backup setConfig` ohne Owner-Recheck | **gefixt** (`requireOwner()` bei `:233`); `clearConfig` **nicht** |
| Backup export/download ohne Audit | **gefixt** (`:551`,`:569`) |
| Sync-Peer ohne Throttle | **gefixt** (60/min) |
| Sync-SSRF Redirects | **gefixt** pro Hop; IPv4-gemappte IPv6-Literale **offen** |
| Public-Order-Replay | **narrowed** (tableId-Guard, aber null-Fall + ratingToken) |
| Self-Approval Waste | **gefixt im `approve()`**, narrowed: `canApprove`-Kurzschluss, `reject`/`reverse` ohne Check |
| Waste bucht vor Freigabe | **narrowed, nicht gefixt** |
| Journal-Export Kostenleck | **gefixt** (bleibt: `take:500`-Cap) |
| AI `execute-action` ohne Permission | **gefixt** pro Tool; Audit fehlt weiter |
| MCP-Tools ohne Audit | **offen** |

---

## Tag-Verification

- **Gegen die Quelle geprüft** (it-grundschutzkompendium.de, Edition 2023, Modul-Index `ops_betrieb`): `OPS.1.1.3` = *Patch- und Änderungsmanagement*, `OPS.1.1.5` = *Protokollierung*. Diese beiden sind belegt.
- **Nicht in diesem Pass verifiziert** und daher in der Tabelle nur als `(u)` geführt bzw. weggelassen: `APP.3.1`, `APP.3.2`, `ORP.4`, `CON.1`, `CON.2`, `CON.3`, `CON.8`, `CON.9`, `DER.1`, `DER.2.1`, `APP.4.x`, `SYS.1.1`. Die Spiegel-Seiten für `app_*` und `con_*` existieren dort nicht („Dieses Thema existiert noch nicht"), und der Kompendium-PDF-Abruf war zu groß für eine gezielte Titelprüfung.
- **Korrektur am Vorpass:** Dort stand `DER.1 = „Konzepte und Vorgehensweisen"`. Das ist falsch — `DER.1` ist *Detektion von sicherheitsrelevanten Ereignissen*, `DER.2.1` ist *Behandlung von Sicherheitsvorfällen*. Wer die alten Zeilen übernimmt, übernimmt den Fehler mit.
- **`APP.4.3` wird in diesem Bericht bewusst nicht verwendet.** Mehrere Collectoren haben es für Business-Logik-Befunde gesetzt; ich konnte den Titel nicht gegen die Quelle bestätigen und rate ihn nicht aus der Kennung.
- **Primärer Rechtsanker statt BSI, wo es einen gibt** (das ist für eine deutsche/griechische/spanische Kasse die stärkere Grundlage als ein freiwilliger BSI-Baustein):
  - Fiskalische Belege Griechenland: **A.1155/2023** (Signaturpflicht Typ 7/8), **A.1147/2025** (IRIS), myDATA-Pflichtfelder.
  - Spanien: **RD 1007/2023 / Veri*Factu**, Kettenintegrität und Storno.
  - Buchführung/Unveränderlichkeit: **GoBD**, **§ 146 AO**, **§ 14 UStG** (Belegausstellung, Nummernkreis).
  - Personenbezug: **DSGVO** Art. 5/32 (Gehaltsdaten, Kundenkontakte, Upload-Verzeichnis).

---

## Verification-Split

- **Lokal/statisch belegt:** alle ✔-Zeilen — am Code gelesen, teils mit `grep` gegen den Aufrufpfad geprüft. Zwei als BLOCKING gemeldete Befunde wurden dabei widerlegt (siehe *Verworfen*).
- **Nur Collector-Befund (~):** der Rest. Plausibel und meist mit Code-Zitat, aber nicht von mir nachgelesen — vor einem Fix jeweils am genannten `file:line` gegenprüfen, insbesondere die Race-Behauptungen (`acceptOrder` Doppel-KOT, `rejectKot`).
- **Nicht belegt und in diesem Pass nicht belegbar:** Live-Verhalten. Keine Aussage über tatsächliche AEAT-/myDATA-Annahme, echte SSRF-Erreichbarkeit im Zielnetz, Backup-Exfiltration gegen eine laufende Instanz oder den Updater-Sidecar. Dafür fehlen Credentials, Sandbox-Freigabe und eine laufende Instanz. Ein Dependency-Scan (SCA) und ein DAST-Lauf sind **nicht** Teil dieses Passes und ersetzen ihn nicht.

## Was dieser Pass nicht ist

Keine Schutzbedarfsfeststellung, kein Soll-Ist-Vergleich gegen ein IT-Grundschutz-Profil, keine Aussage über Erfüllungsgrad von Anforderungen, keine Zertifizierungsvorbereitung. Es ist ein Quellcode-Review mit Traceability-Spalte — nützlich als Eingang in eine Risikoanalyse, nicht als deren Ergebnis.
