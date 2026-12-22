# 0016: Security checks on a private repository

- **Status:** Accepted for the prototype
- **Date:** 2026-11-12
- **Deciders:** repo owner (chose to keep the repository private and use free tools); built in Claude Code

## Context

The build guide asks for two things of a personal repository that turned out not to go together: private visibility and CodeQL (SEC-17.5), with static analysis, dependency scanning and a licence list in CI (SEC-10.4).

On 2026-11-12 the owner made the repository private and switched Dependency graph on. The next run of the `security` job analysed the code and was refused at the upload:

> Code scanning is not enabled for this repository. Please enable code scanning in the repository settings.

The same job had passed on `main` an hour earlier, while the repository was public. GitHub offers code scanning and dependency review to public repositories at no charge, and to private ones as part of its paid code security. That is this record's understanding and not a quoted page: GitHub's documentation is outside the session's allowed network, so the refusal in the job log is the evidence. For the same reason CodeQL itself is not run on the private repository at all, not even without the upload: its terms, as understood here, cover open source and paying customers.

## Options considered

1. **Make the repository public again.** Both checks work unchanged. Against the private visibility SEC-17.5 asks for, though everything in the repository is synthetic.
2. **Pay for GitHub's code security.** No code change. A new paid licence for a prototype, which the working agreement says to ask about first; the owner did not want it.
3. **Keep it private and run free equivalents (chosen by the owner).** Checks that need no GitHub product: they run in a session, on a laptop and in CI alike.
4. **Semgrep Community Edition for the static analysis.** Considered and left out for now. It installs and runs here, but its rules are downloaded from a host this session cannot reach, so not one finding could be seen before relying on it. A later session with that host allowed can add it beside the lint rules.

## Decision

**Static analysis runs in the lint gate.** `pnpm lint` (the `ci` job) gains three ESLint plugins, curated in `eslint.config.js`:

- `eslint-plugin-regexp`: `no-super-linear-backtracking` and `no-super-linear-move`, the exact analysis of patterns that can take quadratic time or worse.
- `eslint-plugin-security`: evaluated code, child processes started from a computed command, computed `require`, patterns built at run time, comparisons of secrets that leak timing, unsafe buffer calls, pseudo-random bytes, bidirectional control characters and three framework checks. Two of its rules are left out because they flag every computed property and every file path (654 and 247 findings here, none a defect), and its star-height check gives way to the regexp plugin.
- `eslint-plugin-no-unsanitized`: HTML written into the page from anything but a literal.

`pnpm lint` reads the repository in parts (2026-12-22, issue 92): the web app, the API, the packages, and everything else, each in a process of its own with 4 GB (`scripts/lint.mjs`, `scripts/lint-parts.mjs`), two at once where the machine has the memory. The typed rules keep the program of every project they have read until their process ends, so one process over the whole repository had outgrown its 4 GB and `main` failed. The last part is whatever no other part names, and a test counts that every file is read once. Set aside: more memory for one process, which the 8 GB runner of a private repository does not have and which only moves the limit; and lint without types, which would drop the rules on promises and unsafe values.

Tests, browser journeys, build scripts and fixtures are exempt from the four rules about patterns and timing: they read this repository's own pages and fixtures, never outside input. The Python worker's lint adds ruff's `S` rules (flake8-bandit); `S101` is ignored there because that package is the cross-check of the calculations and states what it expects with `assert`.

**Dependencies are checked by three commands**, together `pnpm check:dependencies`:

- `pnpm check:audit`: `pnpm audit --audit-level moderate` over the whole lockfile. An advisory with no installable fix is listed under `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` with its reason, and removed when a fix can be installed.
- `pnpm check:audit:py`: `uv export` writes `uv.lock` as hashed requirements and `pip-audit` (2.10.1, run through `uvx`, installed nowhere) checks exactly those versions. An advisory with no fixed version is listed with its reason in `tools/dependency-check/src/python-audit.mjs`, and the exception ends by itself on the day the advisory names one.
- `pnpm check:licenses`: `tools/dependency-check` reads `pnpm licenses list` and fails on the deny list the workflow already carried (GPL-2.0, GPL-3.0, AGPL-3.0). It reads SPDX expressions as they mean: "A OR B" is denied only when both sides are, "A AND B" when either is. A licence it cannot read is reported as unknown, never passed as fine.

**The workflow keeps GitHub's steps for the day they are offered.** In `.github/workflows/ci.yml` the CodeQL steps and the dependency review run when the repository is public or the repository variable `CODE_SCANNING` is `on`. The free checks run always: the licence list on every run, the two audits on pull requests (they ask advisory databases, as the dependency review does). The job's token also gains `actions: read`, which the CodeQL action needs on a private repository.

## What this changed in the code

- Ten patterns in product code were rewritten to run in linear time: the thousands grouping (API and web), the trailing zeros of a decimal string (`trimFractionZeros` in `@pb/calc`, also used by the valuation form; the PDF writer), the PDF number token, the acronym split in state names, the cursor's padding and the site's base path.
- Seven patterns built at run time and two comparisons were reviewed and carry a one-line reason where they stand: each is built from constants or names written in code.
- `zod` 4.6.5 to 4.6.7 in two packages and `wrangler` 4.146.0 to 4.161.0 in the site, which clears ten of eleven advisories. The eleventh (minimatch through eslint, GHSA-g3hv-75wg-m249) has no installable fix and is the one listed exception.
- Added 2026-11-18: a second listed exception, picomatch (GHSA-fc5q-39xc-vjpf, published after the first run). Its newest release, 4.0.7, is the affected one and no fixed version exists. It is reached only through build and test tools (vite, vitest and typescript-eslint by way of tinyglobby), never a production dependency (`pnpm why picomatch -r --prod` lists nothing), and it only matches the globs of this repository's own configuration. It is removed from the list when a fixed version can be installed.
- Added 2026-12-02: the audit went red on three advisories published after its last run, and is green again with no exception listed. Versions and dates are the registry's, read that day.
  - **minimatch** (GHSA-c859-jr93-m5j4, `minimatch.escape()`, fixed in 11.0.8). `eslint` 10.14.0 to 10.15.0 and `typescript-eslint` 8.72.1 to 8.73.0, the first release of each that asks for minimatch 11 (both are also in Dependabot's open pull request 25). minimatch is now 11.0.10 and version 10 is gone from the lockfile, which also clears GHSA-g3hv-75wg-m249 (fixed in 11.0.1): that exception is removed.
  - **cross-spawn** (GHSA-ghv9-86vm-4v8m, command injection through Windows batch files, fixed in 7.1.0). 7.0.6 to 7.1.2 in the lockfile, inside the range eslint already asks for. No `package.json` changes for it.
  - **ws** (GHSA-37g9-w4hg-h9qr, memory held without bound by a peer that sends pings, fixed in 8.23.0). 8.21.0 to 8.23.1 by an override scoped to the one package that asks for it (`overrides` in `pnpm-workspace.yaml`, `miniflare>ws`): wrangler's miniflare pins ws 8.21.0 exactly in every release up to wrangler 4.170.0, so no newer wrangler brings a fixed one. Set aside: a listed exception, which the rule above allows only when no fixed version can be installed, and one can. The override forces a pair miniflare's authors did not test, within one major version; the site uses wrangler only for the deploy and its dry run, which passes with it. It is removed when miniflare asks for a fixed ws itself.
  - **picomatch.** The registry no longer reports GHSA-fc5q-39xc-vjpf against 4.0.7 (its advisory endpoint lists only two older ones, for versions below 2.3.2), and the audit passes without the exception, so it is removed too. `pnpm-workspace.yaml` now lists none and says where one goes.
  - What was read before it was installed, file by file from the registry's tarball, whose hash is the one in the lockfile: cross-spawn 7.1.2 against 7.0.6 (published 2026-11-29, three days before, after two years without a release: the change is the escaping of batch file arguments the advisory describes), ws 8.23.1 against 8.21.0, and minimatch 11.0.10 against 11.0.9. None adds an install script. Not read: eslint, typescript-eslint and the step from minimatch 10 to 11, which are large; `pnpm lint` is clean with them.
  - One thing the update command did that was not kept: it also moved `@babel/runtime` from 7.29.14 to 7.29.16 (the copy the testing library uses), which no advisory asked for. The lockfile holds only the changes above; `pnpm install --frozen-lockfile` accepts it.

- Added 2026-12-22: the Python audit went red on an advisory published that morning against **Pillow** 13.0.0 (GHSA-rr9w-vmjp-9cg9, CVE-2026-137940: an integer division in its ImageMath module can crash the program that runs it), with no line of any lock file changed. 13.0.0 is the newest release on the package index and the advisory names no fixed version; the fix is announced for 13.1.0. Pillow is not part of the app: it comes in through `python-pptx`, which only the Python tests use, to read a made-up deck back with a second program, and nothing here calls ImageMath or opens an image from outside. So it is the one listed exception, under the rule above. The Python audit had no place for one: its findings are now judged by `tools/dependency-check/src/python-audit.mjs`, with tests. Unlike an entry of `auditConfig.ignoreGhsas`, this one cannot be forgotten: it holds only while the advisory names no fixed version, so the check fails again on the day the update can be made. A report that is missing or empty fails too, so an audit that did not run is never a pass. Set aside: dropping `python-pptx`, which would lose the second reading of the decks for a fault no test can reach; and waiting for the release with every pull request red.

## What is weaker, said plainly

- **Pattern rules, not data-flow analysis.** Of the eight findings CodeQL raised on pull request 17, the lint rules catch the three slow patterns (shown by running them over the old files) and not the five about incomplete sanitising and escaping. Those five are fixed and have tests, but the next one of that kind would not be flagged.
- **The audit reads the whole tree on the day of the pull request.** That is stricter than the review it replaces, which looked only at what a pull request added. A pull request can therefore go red for an advisory published that morning. The remedy is an update, or an exception with a reason.
- **Python licences are not read.** The worker has fifteen packages, all tooling for the cross-check.
- **No list of code findings in GitHub's Security tab.** Dependabot alerts remain, now that Dependency graph is on.

## Verification

```
pnpm lint                                   clean with the security rules on
the regexp rules over the three old files   3 errors, the three CodeQL slow patterns
pnpm --filter @pb/worker-py lint            All checks passed (ruff with S), mypy clean
pnpm check:licenses                         OK (545 packages, none on GPL-2.0, GPL-3.0, AGPL-3.0)
  with a licence that is present denied     exit 1
pnpm check:audit                            exit 0 (1 moderate, ignored by the listed exception)
  with the exception removed                exit 1
pnpm check:audit:py                         No known vulnerabilities found
  pip-audit on an old requests              exit 1
vitest --project dependency-check           6 passed
```

The first CI run on the private repository is the test of the workflow's conditions; a session cannot run GitHub Actions.

## Consequences

- Three development dependencies (Apache-2.0, MIT, MPL-2.0) and one tool run on demand (`pip-audit`). No paid service, no new permission beyond `actions: read` on one job's token.
- If the repository becomes public, or moves to an organization with GitHub's code security, set the repository variable `CODE_SCANNING` to `on` (or do nothing, if public) and GitHub's steps run again beside the free ones.
- `docs/12` section 5 and `docs/16` section 2 name the gate as it now runs.

## SEC IDs affected

SEC-10.4 (static analysis, dependency scanning and the licence list run, by other tools than the one it names), SEC-17.5 (private visibility kept; CodeQL waits for a repository where GitHub offers it).
