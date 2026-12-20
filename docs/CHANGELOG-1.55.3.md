# OrderRestro 1.55.3

Image update + restart. **No database changes.** Update straight from 1.55.2.

- **Page security policy enforced.** The web app's nonce-based Content-Security-Policy is now enforced by default instead of report-only. Set `CSP_REPORT_ONLY=true` on the web container to go back to observing only (see `docs/WEB-CSP.md`).
- **Tables.** Status updates are validated, and a waiter can no longer change a table in another branch.
- **Menu.** Modifier-group updates are validated so a group's branch cannot be reassigned.
- **Sync.** Raw-SQL identifiers are quoted only if the schema allowlist lists them.
- **Docs.** MCP tool documentation for staff, recipe and storage tools; refreshed screenshots; updated CasaOS package.
