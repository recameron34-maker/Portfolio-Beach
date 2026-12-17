import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CLEARANCE_GATE_WORDS,
  clearanceFor,
  dataClearance,
  gateOpen,
  type DataClearance,
} from './clearance.js';
import { CLEARANCE_GATES } from './connections.js';

/*
 * The data clearance file and its contract (docs/10, decision 0028 D24; slice S3). Nothing reads
 * config/data_clearance.json at run time yet: the start refusals that use it arrive in slice S6.
 * The installations below are made up; in this repository the map stays empty.
 */

function committed(): Record<string, unknown> {
  return JSON.parse(
    readFileSync(new URL('../../../config/data_clearance.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>;
}

const CLOSED = {
  G0_transferAndToolingApproved: false,
  G1_employerSchemaMetadata: false,
  G2_internalReferenceData: false,
  G3_realDocumentsAndFinancials: false,
  G4_clientLpAndEmailData: false,
  G5_productionGoLive: false,
};

/** The committed file with two made-up installations: a development one and one cleared for documents. */
function withInstallations(): Record<string, unknown> {
  return {
    ...committed(),
    installations: {
      'example-dev': {
        syntheticOnly: true,
        ...CLOSED,
        G0_transferAndToolingApproved: true,
        approvals: [{ gate: 'G0', approvedBy: 'Example IT security', approvedOn: '2026-12-01' }],
      },
      'example-live': {
        syntheticOnly: false,
        ...CLOSED,
        G0_transferAndToolingApproved: true,
        G3_realDocumentsAndFinancials: true,
        approvals: [
          { gate: 'G0', approvedBy: 'Example IT security', approvedOn: '2026-12-01' },
          {
            gate: 'G3',
            approvedBy: 'Example compliance',
            approvedOn: '2026-12-02',
            reference: 'Example ticket 12',
          },
        ],
      },
    },
  };
}

function refused(file: unknown): string {
  const parsed = dataClearance.safeParse(file);
  expect(parsed.success).toBe(false);
  return parsed.success ? '' : parsed.error.issues.map((issue) => issue.message).join('\n');
}

describe('the committed data clearance file', () => {
  it('parses strictly, names no installation and opens no gate', () => {
    const file: DataClearance = dataClearance.parse(committed());
    expect(file.installations).toEqual({});
    expect(file.prototypeSyntheticOnly).toBe(true);
    expect(file.approvals).toEqual([]);
    const record = clearanceFor(file, undefined);
    for (const gate of CLEARANCE_GATES) expect(gateOpen(record, gate), gate).toBe(false);
    expect(record.goLive).toBe(false);
  });

  it('refuses a key the contract does not name', () => {
    expect(refused({ ...committed(), G6_somethingElse: false })).toMatch(/Unrecognized key/);
  });
});

describe('clearanceFor', () => {
  it('gives an installation the file does not name the top-level record: closed, synthetic only', () => {
    const file = dataClearance.parse(withInstallations());
    for (const name of [undefined, 'example-other']) {
      expect(clearanceFor(file, name)).toEqual({
        installation: null,
        syntheticOnly: true,
        gates: { G0: false, G1: false, G2: false, G3: false, G4: false },
        goLive: false,
        approvals: [],
      });
    }
  });

  it('gives a named installation its own record', () => {
    const file = dataClearance.parse(withInstallations());
    const dev = clearanceFor(file, 'example-dev');
    expect(dev).toMatchObject({ installation: 'example-dev', syntheticOnly: true, goLive: false });
    expect(dev.gates).toEqual({ G0: true, G1: false, G2: false, G3: false, G4: false });

    const live = clearanceFor(file, 'example-live');
    expect(live.syntheticOnly).toBe(false);
    expect(CLEARANCE_GATES.filter((gate) => gateOpen(live, gate))).toEqual(['G0', 'G3']);
    expect(live.approvals.map((approval) => approval.gate)).toEqual(['G0', 'G3']);
  });

  it('never reads a name as a property of the map itself', () => {
    const file = dataClearance.parse(withInstallations());
    for (const name of ['constructor', 'toString', '__proto__']) {
      expect(clearanceFor(file, name).installation).toBeNull();
    }
  });
});

describe('what the clearance contract refuses', () => {
  it('a gate opened on the top-level record, which every unnamed installation gets', () => {
    for (const key of Object.keys(CLOSED)) {
      expect(dataClearance.safeParse({ ...committed(), [key]: true }).success, key).toBe(false);
    }
    expect(dataClearance.safeParse({ ...committed(), prototypeSyntheticOnly: false }).success).toBe(
      false,
    );
    const approved = {
      ...committed(),
      approvals: [{ gate: 'G0', approvedBy: 'Example IT security', approvedOn: '2026-12-01' }],
    };
    expect(refused(approved)).toMatch(/top-level record opens no gate/);
  });

  it('an open gate with no approval on record', () => {
    const file = withInstallations() as { installations: Record<string, Record<string, unknown>> };
    file.installations['example-live']!.approvals = [
      { gate: 'G0', approvedBy: 'Example IT security', approvedOn: '2026-12-01' },
    ];
    expect(refused(file)).toMatch(/example-live: gate G3 is open with no approval on record/);
  });

  it('an installation record that leaves a gate out, or adds a key', () => {
    const short = withInstallations() as { installations: Record<string, Record<string, unknown>> };
    delete short.installations['example-dev']!.G4_clientLpAndEmailData;
    expect(dataClearance.safeParse(short).success).toBe(false);

    const extra = withInstallations() as { installations: Record<string, Record<string, unknown>> };
    extra.installations['example-dev']!.note = 'x';
    expect(refused(extra)).toMatch(/Unrecognized key/);
  });

  it('an installation named with a word every object already answers to, and never silently', () => {
    // Read from JSON text, as the file is: written as an object literal, __proto__ would set the
    // prototype of the map and not a key of it. A record under such a name once vanished from the
    // parsed file with no error, so each case opens a gate to show what would have been lost.
    const record = JSON.stringify({
      syntheticOnly: false,
      ...CLOSED,
      G0_transferAndToolingApproved: true,
      approvals: [{ gate: 'G0', approvedBy: 'Example IT security', approvedOn: '2026-12-01' }],
    });
    const empty = JSON.stringify(committed());
    expect(empty).toContain('"installations":{}');
    for (const name of ['__proto__', 'constructor', 'prototype']) {
      const file = JSON.parse(
        empty.replace('"installations":{}', `"installations":{"${name}":${record}}`),
      ) as { installations: object };
      expect(Object.getOwnPropertyNames(file.installations), name).toEqual([name]);
      expect(refused(file), name).toContain(`${name} cannot name an installation`);
    }
  });

  it('an installation name or an approval of the wrong shape', () => {
    const named = withInstallations() as { installations: Record<string, unknown> };
    named.installations['Example Live'] = named.installations['example-live'];
    expect(dataClearance.safeParse(named).success).toBe(false);

    const dated = withInstallations() as {
      installations: Record<string, { approvals: Record<string, unknown>[] }>;
    };
    dated.installations['example-dev']!.approvals[0]!.approvedOn = '2026-13-01';
    expect(dataClearance.safeParse(dated).success).toBe(false);

    const gate = withInstallations() as {
      installations: Record<string, { approvals: Record<string, unknown>[] }>;
    };
    gate.installations['example-dev']!.approvals[0]!.gate = 'G9';
    expect(dataClearance.safeParse(gate).success).toBe(false);
  });
});

describe('the words of each gate', () => {
  it('say what each gate a connection can need clears, in words and not by its name in the file', () => {
    expect(Object.keys(CLEARANCE_GATE_WORDS)).toEqual([...CLEARANCE_GATES]);
    for (const words of Object.values(CLEARANCE_GATE_WORDS)) {
      expect(words).toMatch(/^[a-z]/);
      expect(words).not.toMatch(/G[0-5]|_/);
    }
  });
});
