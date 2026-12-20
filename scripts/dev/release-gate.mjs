#!/usr/bin/env node
// Release gate (ISO 9001 8.6): publish a release artifact only with proof that
// CI finished green for exactly this commit.
//
// Why the workflow-runs API and not check-runs: the check-runs endpoint lists
// individual *jobs* (backend-web, document-control, mobile-offline-layer, …) and
// the release job itself, never a check run whose name is "CI". Filtering it for
// `name === 'CI'` matched nothing, so the gate failed on every commit, green or
// not.
//
// Why polling: a push to master starts this gate and CI in the same second, so
// the CI run for the commit is normally still in flight when the gate starts.
// A tag push (v*) starts no CI of its own; the run from the branch push is
// already complete and is found by head_sha.
//
// Three outcomes, and the difference matters:
//
//   green      any run succeeded          -> publish=true,  exit 0
//   failed     failure/timed_out/...      -> ::error::,     exit 1
//   superseded every run was cancelled    -> publish=false, exit 0
//
// The third case is not a failure. CI runs in the concurrency group
// `ci-${{ github.ref }}` with `cancel-in-progress: true`, so a push that lands
// while the previous commit's CI is still running cancels that older run. There
// is no evidence for the older commit — but publishing it would be worse than
// skipping: the image merge tags `:edge`, so a stale commit publishing late
// would move `:edge` backwards past the newer commit. Skipping is the correct
// answer, and a skipped job keeps the workflow run green instead of painting a
// red X on every commit in a burst of pushes.
//
// Environment: GH_TOKEN, SHA, REPO, WORKFLOW (default ci.yml),
// TIMEOUT_SECONDS (default 2100), POLL_SECONDS (default 30), GITHUB_OUTPUT.

import { appendFileSync } from 'node:fs';

const { GH_TOKEN, SHA, REPO, WORKFLOW = 'ci.yml', GITHUB_OUTPUT } = process.env;
const timeoutMs = Number(process.env.TIMEOUT_SECONDS ?? 2100) * 1000;
const pollMs = Number(process.env.POLL_SECONDS ?? 30) * 1000;

if (!SHA || !REPO) {
  console.error('::error::SHA und REPO muessen gesetzt sein');
  process.exit(2);
}

const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'estiasipos-release-gate',
  ...(GH_TOKEN ? { Authorization: ['Bearer', GH_TOKEN].join(' ') } : {}),
};

// Conclusions that prove the commit is broken. Anything not listed here
// (cancelled, skipped, stale, neutral) is "no evidence", not "bad evidence".
const BAD = new Set(['failure', 'timed_out', 'startup_failure', 'action_required']);

function log(msg) {
  console.log(msg);
}
function setOutput(publish) {
  const line = `publish=${publish}`;
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, line + '\n');
  log(`output: ${line}`);
}
function fail(msg) {
  console.error(`::error::${msg}`);
  setOutput(false);
  process.exit(1);
}
function pass(run) {
  log(`Freigabekette OK: ${WORKFLOW} gruen auf ${SHA} (run ${run.id})`);
  setOutput(true);
  process.exit(0);
}
function skip(reason) {
  console.log(`::warning::Freigabe uebersprungen: ${reason}`);
  setOutput(false);
  process.exit(0);
}

async function fetchRuns() {
  const url =
    `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/runs` +
    `?head_sha=${SHA}&per_page=50`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.json()).workflow_runs ?? [];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const deadline = Date.now() + timeoutMs;
  let waits = 0;

  for (;;) {
    let runs;
    try {
      runs = await fetchRuns();
    } catch (err) {
      fail(`CI-Status nicht abrufbar: ${err.message}`);
    }

    if (runs.length === 0) {
      log(`Noch kein ${WORKFLOW}-Run fuer ${SHA} — warte auf den Start`);
    } else {
      // A success always wins: a newer push may cancel an older run for the same
      // commit, and a cancelled superseded run must not block a commit that has
      // a green run of its own.
      const green = runs.find((r) => r.conclusion === 'success');
      if (green) pass(green);

      const pending = runs.filter((r) => r.status !== 'completed');
      if (pending.length > 0) {
        log(
          `CI laeuft noch (${pending.map((r) => r.status).join(', ')}), ` +
            `warte ${Math.round(pollMs / 1000)}s — Versuch ${++waits}`,
        );
      } else {
        const bad = runs.filter((r) => BAD.has(r.conclusion));
        if (bad.length > 0) {
          const detail = bad.map((r) => `${r.id}=${r.conclusion}`).join(', ');
          const urls = bad.map((r) => r.html_url).join(' ');
          fail(`CI NICHT gruen auf ${SHA}: ${detail} — ${urls}`);
        }
        // Only cancelled/skipped/stale runs: superseded, no evidence, no release.
        const detail = runs.map((r) => `${r.id}=${r.conclusion ?? 'unknown'}`).join(', ');
        skip(
          `${WORKFLOW} fuer ${SHA} wurde abgebrochen bzw. uebersprungen ` +
            `(${detail}) — von einem neueren Push ueberholt, ` +
            `dieser Commit wird nicht veroeffentlicht`,
        );
      }
    }

    const left = deadline - Date.now();
    if (left <= 0) {
      fail(
        `Zeitlimit (${Math.round(timeoutMs / 1000)}s) erreicht: ${WORKFLOW} fuer ` +
          `${SHA} ist immer noch nicht abgeschlossen — Freigabe verweigert`,
      );
    }
    await sleep(Math.min(pollMs, left));
  }
})();
