-- Sync must never replicate credential material.
--
-- sync_is_synced_table was a table blacklist, so credential-bearing tables
-- (users with passwordHash/pinHash/twoFactorSecret, API-key token hashes,
-- device tokens, gateway credentials) were fully synced: a peer holding the
-- shared SYNC_API_KEY could pull every tenant's password hashes and push
-- forged users. Product decision (2026-12-13, ported from tellerklarPOS
-- 64e6fb9): user/role rows KEEP syncing so a new device adopts accounts on
-- first connect, but the secret COLUMNS are stripped by the sync SQL
-- functions below and never leave the server. Pure credential tables that
-- have no business meaning stay out entirely.
-- Fork deltas vs the reference: the myDATA/estiasi fork's fiscal settings
-- live in mydata_settings (fiskaltrust_de_settings does not exist here) and
-- gateway credentials in payment_gateway_connections; verifactu_settings and
-- the verifactu_records chain stay out as in the reference.
CREATE OR REPLACE FUNCTION sync_is_synced_table(t text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT t NOT LIKE 'sync\_%' AND t NOT IN (
    '_prisma_migrations', 'backups', 'backup_config',
    'webhook_deliveries', 'download_stats', 'verifactu_records',
    'verifactu_settings', 'mydata_settings',
    'staff_api_keys', 'integration_api_keys', 'device_tokens',
    'webhook_endpoints', 'integration_connections',
    'payment_gateway_connections',
    'table_sessions', 'table_session_grants', 'table_accesses'
  )
$$;

-- Columns carrying credential material: null them out on the way in and out.
-- Sealed secrets (twoFactorSecret, the gateway credential envelopes) are
-- installation-bound ciphertext; even a legitimately synced one would be
-- undecryptable elsewhere, and the plaintext-equivalent hashes must not
-- travel at all.
CREATE OR REPLACE FUNCTION sync_scrub(t text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE t
    WHEN 'users' THEN '["passwordHash","pinHash","twoFactorSecret","twoFactorRecoveryHashes"]'::jsonb
    WHEN 'branches' THEN '["kioskToken"]'::jsonb
    WHEN 'tables' THEN '["qrToken"]'::jsonb
    WHEN 'sync_state' THEN '["apiKey"]'::jsonb
    WHEN 'buzzers' THEN '["webhookSecret","deviceToken"]'::jsonb
    WHEN 'display_terminals' THEN '["token"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

CREATE OR REPLACE FUNCTION sync_clean_row(t text, src jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE cols jsonb := sync_scrub(t); c text;
BEGIN
  FOR c IN SELECT jsonb_array_elements_text(cols) LOOP
    src := src - c;
  END LOOP;
  RETURN src;
END $$;

-- Incoming (pushed or adopted) rows with scrubbed columns: the secret becomes
-- a non-secret placeholder. passwordHash is NOT NULL in the schema, so the
-- synced account row arrives with an unusable hash (no login until the
-- operator sets a password on that install) instead of failing the INSERT.
CREATE OR REPLACE FUNCTION sync_prepare_row(t text, src jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE t
    WHEN 'users' THEN jsonb_set(sync_clean_row(t, src), '{passwordHash}', '"!"')
    ELSE sync_clean_row(t, src)
  END
$$;

-- Existing log rows: scrub the captured payloads in place.
UPDATE sync_changes SET row = sync_clean_row(tbl, row) WHERE row IS NOT NULL;

-- And keep newly captured rows clean at the source (trigger writes through
-- sync_log_change, which now scrubs before INSERT). Same semantics as the
-- server_sync migration: CASE WHEN TG_OP, origin 'local', ts from
-- app.sync_ts — only the capture is scrubbed.
CREATE OR REPLACE FUNCTION sync_log_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  origin text := coalesce(current_setting('app.sync_origin', true), '');
  en boolean;
  rec jsonb;
  pkv jsonb := '{}';
  c text;
  ts timestamptz;
BEGIN
  IF origin = '__skip' THEN RETURN NULL; END IF;
  SELECT enabled INTO en FROM sync_state WHERE id = 1;
  IF NOT coalesce(en, false) THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN rec := to_jsonb(OLD); ELSE rec := to_jsonb(NEW); END IF;
  rec := sync_clean_row(TG_TABLE_NAME, rec);
  FOREACH c IN ARRAY TG_ARGV LOOP
    pkv := pkv || jsonb_build_object(c, rec -> c);
  END LOOP;
  ts := coalesce(nullif(current_setting('app.sync_ts', true), '')::timestamptz, clock_timestamp());
  INSERT INTO sync_changes (tbl, pk, "pkKey", op, row, ts, origin)
  VALUES (TG_TABLE_NAME, sync_clean_row(TG_TABLE_NAME, pkv), pkv::text,
          CASE WHEN TG_OP = 'DELETE' THEN 'D' ELSE 'U' END,
          CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE rec END,
          ts, CASE WHEN origin = '' THEN 'local' ELSE origin END);
  RETURN NULL;
END $$;

-- sync_seed re-runs on existing installs only when unseeded, so rows seeded
-- after this migration are already clean (the trigger scrubs on capture).
