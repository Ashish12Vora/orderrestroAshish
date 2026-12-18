# Production variance report

Open **Reports → Inventory → Production variance (expected vs actual)**.
This report compares recorded expected input quantities with actual input quantities on
posted production vouchers. It is not a sales-based recipe forecast or reconciliation
between physical stock counts; those remain separate work under issue #204.

## Included records and units

- Choose a branch and date range. Dates are inclusive calendar dates in the restaurant's
  configured timezone, resolved from the selected branch.
- Include only `POSTED` production entries and their `INPUT` lines. Drafts, voided
  vouchers, output quantities, other branches and dates outside the range are excluded.
- PostgreSQL groups the **entire selected range** by ingredient. There is no 2,000-voucher
  source limit. The server loads aggregated rows and ingredient labels, rather than every
  voucher and its lines.
- Expected and actual quantities are the values recorded with each voucher, already
  converted to the ingredient's stock unit. The report does not recalculate historical
  expectations from today's recipe.
- Quantities and differences retain three decimal places, matching the stock ledger.
  Percentages are rounded to two decimal places.

## Missing expectations are not zero

For an ingredient with a recorded expectation on **every** included voucher:

`variance = actual quantity − expected quantity`

`variance % = variance / expected quantity × 100`, only when the expected total is positive.

A positive difference means more was consumed than recorded as expected; a negative
difference means less. It does not itself establish waste, theft or a costing discrepancy.

`Vouchers without expected qty` counts included vouchers whose input expectation was not
recorded. If this count is nonzero, the report still shows **all actual consumption**, but
expected total, variance and percentage are `null` (a dash in the dashboard, an empty cell
in exports). Comparing a partial expectation with full actual consumption would be misleading.

A recorded expectation of zero is valid data, distinct from missing data. Its quantity
difference can be calculated; its percentage cannot, so the percentage remains `null`.

### Worked examples

| Ingredient | Recorded inputs | Expected | Actual | Variance | Variance % | Vouchers | Without expectation |
|---|---|---:|---:|---:|---:|---:|---:|
| Flour, kg | 2,001 vouchers, each expected 1 and consumed 1 | 2,001 | 2,001 | 0 | 0 | 2,001 | 0 |
| Milk, L | One expected 10/consumed 10; another consumed 5 without an expectation | — | 15 | — | — | 2 | 1 |
| Spice, kg | Expected 0.003; consumed 0.004 | 0.003 | 0.004 | 0.001 | 33.33 | 1 | 0 |
| Extra input, kg | Explicitly expected 0; consumed 5 | 0 | 5 | 5 | — | 1 | 0 |

The milk row must not imply a 50% overrun. Its baseline is incomplete. The spice row must
not turn into zero quantities while still reporting a nonzero percentage.

## Presentation and exports

Rows with known variance are sorted by absolute quantity difference, followed by unknown
rows. Names break ties. This ordering is not a comparison of costs or equivalent quantities
between different units.

There is **no grand-total row across ingredients**. Adding kilograms, litres and pieces
produces a meaningless quantity. The same rule applies to CSV, Excel, PDF and scheduled
attachments. All formats use the same report result and preserve missing values and stock
precision. Existing export headers remain English; dashboard labels and explanations follow
the staff language picker in English, Spanish, French, Italian and Portuguese.

The API retains its existing endpoint:

`GET /api/v1/reports/production-variance?branchId=…&from=YYYY-MM-DD&to=YYYY-MM-DD`

The existing first seven columns remain in order, followed by `Vouchers without expected qty`.
Expected quantity, variance and percentage can be `null`; `totals` is omitted. Consumers
must distinguish unknown values from numeric zero and must not expect a grand-total footer.

## Permissions

Viewing requires `reports.access` and `production.report`, including existing implied
manufacturing permissions such as `inventory.manage`. It does not require sales access.
The catalog hides this report when manufacturing-report permission is absent. Direct reads,
CSV/Excel/PDF exports and user-triggered schedule operations use the same report-level check.
Exports and schedule operations additionally retain their existing `data.export` requirement.
Branch/restaurant access checks remain in place. Automatic schedule delivery keeps the
existing server-managed behavior; this change does not add schedule ownership or permission
revocation tracking to the scheduler.

## Regression coverage

- Focused service tests cover complete/incomplete expectations, recorded zero, precision,
  ordering, empty results, permissions and date validation.
- `reports-production-variance.e2e-spec.ts` uses a migrated PostgreSQL database with more
  than 2,000 vouchers and verifies branch, status, line-role and local-date boundaries,
  missing expectations, decimals, CSV and Excel output.
- The PDF regression exercises the real renderer and checks that it receives the three-place
  quantity text, instead of money-style two-place rounding.
- `apps/web/e2e/production-variance.mjs` checks all five dashboard languages, unknown cells,
  complete voucher counts, decimal formatting, no grand total and phone-width containment.
  It uses synthetic API fixtures, not real restaurant data.

These are read-only reporting changes. They do not rewrite vouchers, recipes, stock movements,
payments or stored quantities, and require no database migration.
