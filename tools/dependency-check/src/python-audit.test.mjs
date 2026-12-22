import { describe, expect, it } from 'vitest';
import { auditVerdict, EXCEPTIONS } from './python-audit.mjs';

const EXCEPTION = { package: 'pillow', advisory: 'GHSA-aaaa-bbbb-cccc', reason: 'tests only' };

/** A report as `pip-audit --format json` writes it. */
const report = (...dependencies) => ({ dependencies, fixes: [] });
const sound = { name: 'lxml', version: '6.0.2', vulns: [] };
const pillow = (overrides = {}) => ({
  name: 'pillow',
  version: '13.0.0',
  vulns: [
    {
      id: 'CVE-2026-1',
      aliases: ['GHSA-aaaa-bbbb-cccc'],
      fix_versions: [],
      description: 'It can be made to crash.',
      ...overrides,
    },
  ],
});

describe('the audit of the Python worker', () => {
  it('passes a lock file without a known vulnerability', () => {
    expect(auditVerdict(report(sound), [])).toEqual({
      packages: 1,
      failing: [],
      excepted: [],
      unused: [],
    });
  });

  it('fails on a vulnerability nobody excepted, and names what fixes it', () => {
    const { failing, excepted } = auditVerdict(
      report(sound, pillow({ fix_versions: ['13.1.0', '12.9.4'] })),
      [],
    );
    expect(excepted).toEqual([]);
    expect(failing).toEqual([
      'pillow 13.0.0: CVE-2026-1 (GHSA-aaaa-bbbb-cccc), fixed in 13.1.0 or 12.9.4',
    ]);
  });

  it('passes one that is excepted while no fix exists, with its reason', () => {
    const { failing, excepted, unused } = auditVerdict(report(sound, pillow()), [EXCEPTION]);
    expect(failing).toEqual([]);
    expect(unused).toEqual([]);
    expect(excepted).toEqual([
      'pillow 13.0.0: CVE-2026-1 (GHSA-aaaa-bbbb-cccc), no fixed version yet: tests only',
    ]);
  });

  it('ends an exception as soon as the advisory names a fixed version', () => {
    const { failing, excepted } = auditVerdict(report(pillow({ fix_versions: ['13.1.0'] })), [
      EXCEPTION,
    ]);
    expect(excepted).toEqual([]);
    expect(failing).toEqual([
      'pillow 13.0.0: CVE-2026-1 (GHSA-aaaa-bbbb-cccc), fixed in 13.1.0: update it and remove its exception',
    ]);
  });

  it('excepts one advisory of one package, by either of its names, and nothing else', () => {
    const byItsNumber = { ...EXCEPTION, advisory: 'CVE-2026-1' };
    expect(auditVerdict(report(pillow()), [byItsNumber]).failing).toEqual([]);
    const another = pillow();
    another.vulns.push({ id: 'CVE-2026-2', aliases: [], fix_versions: [], description: '' });
    expect(auditVerdict(report(another), [EXCEPTION]).failing).toEqual([
      'pillow 13.0.0: CVE-2026-2, no fixed version yet',
    ]);
    const elsewhere = { ...pillow(), name: 'lxml' };
    expect(auditVerdict(report(elsewhere), [EXCEPTION]).failing).toHaveLength(1);
  });

  it('says which exception matches nothing any more, so that it is removed', () => {
    const { failing, unused } = auditVerdict(report(sound), [EXCEPTION]);
    expect(failing).toEqual([]);
    expect(unused).toEqual(['pillow: GHSA-aaaa-bbbb-cccc']);
  });

  it('fails on a package that could not be checked, and refuses a report that is none', () => {
    expect(
      auditVerdict(report({ name: 'lxml', skip_reason: 'not found on the index' }), []).failing,
    ).toEqual(['lxml: not checked, not found on the index']);
    for (const nothing of [null, {}, { dependencies: [] }, [], 'Traceback'])
      expect(() => auditVerdict(nothing, []), JSON.stringify(nothing)).toThrow(
        'pip-audit gave no list of packages',
      );
  });

  it('gives every exception of the repository a package, an advisory and a reason', () => {
    for (const e of EXCEPTIONS) {
      expect(e.package).toMatch(/^[a-z0-9-]+$/);
      expect(e.advisory).toMatch(/^(GHSA|CVE)-/);
      expect(e.reason.length).toBeGreaterThan(40);
    }
  });
});
