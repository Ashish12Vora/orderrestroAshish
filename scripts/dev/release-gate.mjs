#!/usr/bin/env node
// Release gate (ISO 9001 8.6): refuse to publish a release artifact unless the
// CI workflow finished green for exactly this commit.
//
// Why the workflow-runs API and not check-runs: the check-runs endpoint lists
// individual *jobs* (backend-web, document-control, mobile-offline-layer, …) and
// the release job itself, never a check run whose name is "CI". Filtering it for
// `name === 'CI'` therefore matched nothing and the gate failed on every commit,
// green or not.
//
// Why polling: a push to master starts this gate and CI in the same second, so
// the CI run for the commit is normally still in flight when the gate starts.
// A tag push (v*) starts no CI of its own; the run from the branch push is
// already complete and is found by head_sha.
//
// Environment: GH_TOKEN, SHA, REPO, WORKFLOW (default ci.yml),
// TIMEOUT_SECONDS (default 2100), POLL_SECONDS (default 30).

const { GH_TOKEN, SHA, REPO, WORKFLOW = 'ci.yml' } = process.env;
const timeoutMs = Number(process.env.TIMEOUT_SECONDS ?? 2100) * 1000;
const pollMs = Number(process.env.POLL_SECONDS ?? 30) * 1000;

if (!SHA || !REPO) {
  console.error('::error::SHA und REPO muessen gesetzt sein');
  process.exit(2);
}

const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'estiasipos-release-gate',
  ...(GH_TOKEN ? { Authorization: `Bearer ${GH_TOKEN}` } : {}),
};

function log(msg) {
  console.log(msg);
}
function fail(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}
function pass(run) {
  log(`Freigabekette OK: ${WORKFLOW} gruen auf ${SHA} (run ${run.id})`);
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
      // commit (concurrency cancel-in-progress), and a cancelled superseded run
      // must not block a commit that has a green run of its own.
      const green = runs.find((r) => r.conclusion === 'success');
      if (green) pass(green);

      const pending = runs.filter((r) => r.status !== 'completed');
      if (pending.length > 0) {
        log(
          `CI laeuft noch (${pending.map((r) => r.status).join(', ')}), ` +
            `warte ${Math.round(pollMs / 1000)}s — Versuch ${++waits}`,
        );
      } else {
        const bad = runs.map((r) => `${r.id}=${r.conclusion ?? 'unknown'}`).join(', ');
        const urls = runs.map((r) => r.html_url).join(' ');
        fail(`CI NICHT gruen auf ${SHA}: ${bad} — ${urls}`);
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
