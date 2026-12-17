// Builds the live Team holdings page (decision 0034, slice A6): team-holdings.html and its assets
// in dist-live/, with no shim, no fixtures and no mock identity, for the one installation named in
// PB_INSTALLATION, and only when config/data_clearance.json opens the read's gates for it: G0 to
// G3, and G4 unless PB_TEAM_HOLDINGS_CLIENT_DATA says the source carries none ('none'). The page
// holds no configuration: it reads the site's own when it loads. Refused, it builds nothing.
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildLivePage, checkLiveBundle, liveBuildRefusal } from './lib/live-page.mjs';

const clearance = JSON.parse(
  readFileSync(new URL('../../../config/data_clearance.json', import.meta.url), 'utf8'),
);
const refusal = liveBuildRefusal(
  clearance,
  process.env.PB_INSTALLATION,
  process.env.PB_TEAM_HOLDINGS_CLIENT_DATA,
);
if (refusal !== null) {
  process.stderr.write(`build:live: refused, nothing built: ${refusal}\n`);
  process.exit(1);
}

const out = fileURLToPath(new URL('../dist-live/', import.meta.url));
/** Deletes what was built, so nothing is left in dist-live/ to serve by mistake, and stops. */
function fail(message, status = 1) {
  rmSync(out, { recursive: true, force: true });
  process.stderr.write(`build:live: ${message}; nothing is left built\n`);
  process.exit(status);
}

try {
  buildLivePage(out, { standIn: false });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
const { problems, notes } = checkLiveBundle(out, { standIn: false });
if (problems.length > 0) fail(`the build fails its checks: ${problems.join('; ')}`);
process.stdout.write(`build:live: checked: ${notes.join('; ')}\n`);
// The bundler's manifest served the checks; it is no part of the page, so it is not left to serve.
rmSync(join(out, '.vite'), { recursive: true, force: true });
// The bundle is build output that git never sees, so the employer-data guard scans it here.
const guard = spawnSync('bash', ['scripts/check-employer-data.sh', '--paths', out], {
  stdio: 'inherit',
  cwd: fileURLToPath(new URL('../../../', import.meta.url)),
});
if (guard.status !== 0) fail('the employer-data guard refused the build', guard.status ?? 1);
process.stdout.write(`build:live: built ${out} for ${process.env.PB_INSTALLATION}\n`);
