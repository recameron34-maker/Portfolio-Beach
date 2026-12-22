/**
 * The last step of pnpm check:audit:py (decision 0016): reads the report pip-audit wrote and
 * fails on a known vulnerability that is not excepted, or whose exception has ended.
 *   node tools/dependency-check/src/python-audit-cli.mjs <report.json>
 */
import { readFileSync } from 'node:fs';
import { auditVerdict, EXCEPTIONS } from './python-audit.mjs';

const file = process.argv[2];
let verdict;
try {
  verdict = auditVerdict(JSON.parse(readFileSync(file ?? '', 'utf8')), EXCEPTIONS);
} catch (error) {
  // No report, or one that is not a report: the audit did not run, which is never a pass.
  console.error(`check-python-audit: the audit did not run: ${error.message}`);
  process.exit(2);
}

const { packages, failing, excepted, unused } = verdict;
for (const line of excepted) console.warn(`check-python-audit: excepted: ${line}`);
for (const line of unused)
  console.warn(`check-python-audit: this exception matches nothing, remove it: ${line}`);
if (failing.length > 0) {
  console.error(`check-python-audit: ${failing.length} to fix:`);
  for (const line of failing) console.error(`  ${line}`);
  process.exit(1);
}
console.warn(`check-python-audit: OK (${packages} packages)`);
