# Allergen declarations and review history — implementation proposal

Status: technical design for the implementation of issue [#209](https://github.com/Raktim94/nodedr-restaurant-pos/issues/209), implemented on the feature branch; see [the operational guide](ALLERGENS.md) for the delivered behavior. The technical design and the food-safety workflow require review. Publication is intended as a pull request ready for review, with professional/local validation explicitly outstanding.

## Purpose and boundaries

Give staff traceable allergen information for ingredients, menu items and modifiers, including nested preparations and alternative suppliers. Distinguish missing or stale evidence from reviewed declarations. Give guests a restricted, understandable summary without exposing supplier documents or staff identities.

This work supports the information model needed by #203. It does not implement diners/seats, transmit guest medical profiles, prevent cross-contact, certify food, or implement HACCP plans from #210. It must preserve ordinary pricing, stock deductions, ordering and kitchen tickets.

## Approaches

1. Add a review flag beside `MenuItem.allergens`. This is a useful smaller change, but cannot fulfill supplier evidence, history, nested recipes or invalidation requirements.
2. Add a dedicated declarations module with immutable revisions and a server-side composition resolver. This is the proposed implementation: it builds on current branch, ingredient, recipe and modifier relationships, while keeping evidence and review responsibilities explicit.
3. Infer everything from recipes alone. This cannot account for undeclared ingredients, supplier statements or unresolved alternatives, and must not be used to infer absence.

Option 2 is an implementation recommendation based on the requested full scope. It is not a claim that food-safety professionals have approved this workflow.

## Current code

- `MenuItem.allergens` is a string array defaulting to `[]`; the item creation form sends an empty array. CSV and API writers can populate the list.
- `Ingredient`, `Preparation`, `PreparationLine`, `RecipeIngredient`, `ProductRecipe`, `ProductRecipeLine` and `ModifierIngredient` already describe compositions, including prepared ingredients and multiple production recipes.
- `ModifierIngredient.quantity` can be negative. Removing a recipe component must not automatically establish allergen absence.
- Suppliers belong to branches. Goods-receipt-backed stock batches retain supplier provenance, but other batches and untracked ingredients may not.
- Backend sync uses row timestamps to resolve edits. This is not suitable for silently choosing between competing safety reviews.
- The existing audit service supports writes inside a transaction; its generic interceptor alone is not a reliable record of a required declaration revision.

## Staff workflow

1. An authorized manager enables allergen declarations for a branch and defines the allergen list to track. Names and stable codes are configurable, including custom allergens. The list is operator-maintained and carries a source/reference note; country does not automatically establish which list is legally sufficient. An empty list cannot produce a reviewed-absent result.
2. Staff open **Allergen information** from menu or inventory. The workspace shows items needing review and the underlying ingredients, suppliers, preparations and modifiers. Existing screens retain their normal behavior when the feature is disabled.
3. For a purchased ingredient, staff register source declarations, optionally linked to an existing supplier and product reference. They identify which source declarations may be used. Unknown provenance remains explicit. Receiving from a supplier without matching evidence must not leave an all-clear summary.
4. A declaration records a source/reference, evidence date, review date, reviewer and a per-allergen result. Unreviewed drafts and recorded legacy values are distinguishable from a completed review. Evidence is text/reference data initially; the existing document system can supply a reference, but this work does not introduce arbitrary URL fetching or file parsing.
5. Staff inspect the composed information for a menu item or modifier. Missing ingredients, undeclared alternatives and stale source revisions remain visible. A higher-level review cannot override a known positive or an unresolved child to absent.
6. Editing a declaration creates a new revision. Editing the relevant composition, replacing a source or changing the tracked list invalidates prior dependent reviews. Staff can see what changed and review again. Old revisions remain readable.

### Complete coverage and review deadlines

A completed review requires an explicit staff confirmation that the information covers the whole product/composition and all applicable sources, tied to the exact fingerprint being reviewed. A partially entered recipe cannot become reviewed absent merely because its existing lines have absent results. The confirmation is initially false and is not imported from CSV.

Items without an inventory recipe can use a direct declaration for the whole product, with evidence and that same coverage confirmation. This supports packaged items and restaurants that do not use stock recipes. Any recipe, combo or modifier links that do exist must still be evaluated: a direct declaration cannot bypass them or override an unknown/positive child.

There is no invented universal review interval. Staff can enter a source validity deadline or a next-review deadline; the earliest specified deadline applies. Save deadlines as instants and present them in the restaurant's time zone. An expired deadline makes the review incomplete even if its fingerprint still matches. If no deadline is supplied, show **No review deadline set** to staff; technical freshness then means matching composition/evidence, not a claim that the source remains adequate indefinitely. Historical review and source dates remain visible. The responsible operator/professional must define appropriate deadlines.

## Information semantics

Each allergen has one of four recorded results: **present**, **may contain**, **declared absent**, or **unknown**. Review freshness is separate from these recorded results.

- Missing data, an unmapped legacy name, an inactive/missing dependency, ambiguous composition, stale evidence or an unreviewed source yields an unknown/incomplete result. No empty list is evidence of absence.
- Positive and possible-presence declarations remain visible even when another component is unknown. Unknown must not hide known risks.
- A composed absence is possible only for a nonempty configured allergen list, a fully specified composition and current reviewed absence for that allergen throughout the applicable graph. It describes reviewed declarations, not the absence of cross-contact.
- A negative modifier line never subtracts an existing warning. Removing an ingredient or making an unreviewed substitution requires staff verification. Replacements and positive additions bring their own declarations and uncertainty.
- Optional modifiers are shown separately; selected additions are combined with the base item in the option dialog/cart. Unselected alternatives are not reported as selected ingredients.
- Multiple active production recipes or supplier alternatives are combined conservatively. A positive result in any applicable alternative remains visible; an unknown alternative prevents a definitive absent result. The UI must explain that alternatives are included, rather than present a union as the exact contents of one serving.
- Existing `isGlutenFree` and other dietary flags do not prove the new review state. The resolver must not derive them from a missing list.

## Persistence and consistency

Introduce branch-scoped catalog configuration, declaration subjects/sources, immutable declaration revisions and immutable reviews. Subject relations identify an ingredient, menu item or modifier; supplier links and referenced entities must belong to the same branch. Preserve referential integrity and prohibit deletion of referenced evidence; retirement retains history.

Revisions store the structured declaration, source metadata, author/time and the catalog revision. The resolver computes a deterministic composition/evidence fingerprint, which each review stores as the version inspected by staff. The fingerprint covers food identity, source selection, supplier identity, applicable recipe identities/versions/lines, modifier composition, combo composition and all dependent declaration revisions. Price, current stock quantity and cosmetic layout changes do not invalidate a food review. Changes to supplier identity/product specification or allergen-relevant evidence do.

Use one server-side resolver for staff, public menus and integration/mobile projections. Load the branch's required graph in batches, memoize within a request and detect cycles. Missing nodes, excessive traversal or conflicting revisions fail closed to unknown; return actionable reasons to staff. Avoid a database request for every recursive ingredient.

Reviews include the fingerprint and causal review heads staff inspected. Concurrent review heads remain incomplete until explicitly reconciled, independent of wall-clock timestamps. Saving against a changed fingerprint returns a conflict and asks for a fresh review. Create the revision/review and required audit entry in one transaction. Any concurrent source change must prevent a stale all-clear review from becoming current.

Expose freshness from current data, rather than depend solely on invalidation hooks in a few editors. Cover changes through imports, APIs and sync as well as the main forms. Where legacy writes bypass the new declaration API, their current values participate in the fingerprint and cannot retain an earlier verified-absent result.

For backend sync, synchronize immutable evidence revisions by unique identity. Competing review heads or a mismatched fingerprint remain unresolved/unknown until an authorized user reviews the reconciled data. Do not let timestamp-based conflict resolution silently turn conflicting evidence into reviewed absence.

## Provenance and inventory limits

Supplier declarations are documentation of possible sources, not proof of which batch was served. Use available positive-quantity batch supplier provenance to detect undeclared suppliers. Untracked stock, manual adjustments and batches without a supplier link require an explicit operator-reviewed source scope and remain marked as such.

Do not infer a specific production recipe from a finished ingredient when several recipes can produce it. Without reliable batch-specific composition, include applicable active alternatives and mark this provenance limitation in staff evidence. This work does not introduce batch certification or rebuild inventory traceability.

## APIs, permissions and migration

- Add `AllergensModule` and shared Zod schemas in `packages/types`. Keep branch ownership validation and granular permission decorators consistent with the existing codebase.
- Add permissions for reading staff evidence, editing declarations and approving reviews. Default grants follow existing owner/administrator provisioning; other roles can be assigned explicitly. Viewing a guest summary does not grant evidence access.
- Validate every subject/supplier/reference against the requested branch. Do not trust entity IDs supplied by the client; cross-branch references must fail before saving or exposing data.
- Use additive database migrations. Existing arrays are retained as legacy recorded warnings; empty arrays become unknown, never reviewed absent. Preserve the existing `allergens` field for compatibility and add a structured summary alongside it.
- CSV imports retain their legacy warning-list format and cannot impersonate a reviewer or create a verified-absent review. Empty/unreviewed values remain unknown; structured source/review records use the dedicated workflow. Distinct rows must retain distinct values. Changes invalidate affected reviews without discarding history.
- Public QR, kiosk and Integration API responses expose only display names/results, completeness/freshness and a concise staff-verification message. No source documents, supplier contact details or reviewer identities are public.
- Feature-off state hides the new management workflow and computed guest presentation without deleting records or manufacturing an all-clear result. Re-enabling recomputes freshness before displaying results.

## User interface and platforms

Use the current components, themes and translations for English, Portuguese, Spanish, French and Italian. Staff controls show explicit status text, source/review dates, reasons for stale information and a revision history. Confirmation dialogs state exactly which declaration list is being reviewed. Never use a green shield, certification mark, “safe” or “allergen-free” as a calculated result.

Example guest copy: **Allergen information incomplete — ask staff before ordering.** A completed review uses wording scoped to the declared information and still offers staff verification. Keep positive declarations visible when completeness is unknown.

The web staff UI serves browser and embedded desktop deployments. Public QR and kiosk use the same resolver. Mobile standalone snapshots carry the structured information and capture time; offline snapshots are identified as potentially stale and never presented as a live reviewed assurance. Evidence editing/review requires a reachable local server; standalone phones can display supplied information but cannot certify a fresh revision offline.

Screenshots will use synthetic data and English UI. Cover a reviewed declaration, an unknown/stale nested recipe, a modifier/substitution, supplier evidence history and guest output on desktop/mobile. Group screenshots in collapsible PR sections.

## Tests and merge compatibility

Write focused tests before production changes. Required cases:

- Legacy empty and populated arrays; missing catalog; present/possible/absent/unknown combinations.
- Nested preparations, direct-stock menu items, combo components, cycles, deleted/inactive inputs and multiple production alternatives.
- Selected versus unselected modifiers, signed removals and substitution/source changes.
- Supplier replacement, newly encountered batch suppliers, missing provenance, catalog edits and review fingerprint conflicts.
- Revision immutability, rollback of required audit writes, permissions and cross-branch references.
- CSV preview/commit preserving distinct allergen values across rows; no imported reviewer/absence escalation.
- Sync conflicts and stale mobile snapshots remaining incomplete.
- Public serialization excluding internal evidence, all supported UI languages, light/dark mode, keyboard and responsive layouts.

Run relevant typechecks/builds and focused unit/integration/browser tests locally, then the repository's existing CI. Do not repeatedly run unrelated full suites during development.

PR #211 changes import batching, QR markup and translations. Its grouping by changed-column names can apply one row's values to different rows; the new import regression must reject that behavior after any rebase. PR #46 overlaps inventory/UI surfaces. PR #216 primarily changes the sidebar and should remain separate. A clean textual merge is not sufficient evidence that these behaviors still work.

## Documentation and acceptance

Update `docs/FOOD-SAFETY.md`, the relevant tutorial/API documentation and the new module's operational guide to describe the delivered behavior and limitations. Keep professional/local workflow validation visibly pending; the PR is ready for code review but must not claim that acceptance item has been completed. Reference #209 without automatically closing it while that required validation remains outstanding.

No legal allergen list, medical rule or certification outcome is inferred from the restaurant's language or country. The operator remains responsible for current source declarations, actual preparation and local requirements. The professional review should specifically assess wording, source/provenance coverage, removal/substitution handling and the procedure for declaring absence.
