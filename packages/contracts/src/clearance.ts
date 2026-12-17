import { z } from 'zod';
import { CLEARANCE_GATES, type ClearanceGate } from './connections.js';
import { isoDate, plainText } from './schemas.js';

/*
 * The data clearance file (docs/10; decision 0028, D24). config/data_clearance.json says, for
 * each named installation, which kinds of real data it has been cleared for. The product reads
 * it and never writes it: a gate is opened by people, through a reviewed change to the file.
 * An installation the file does not name gets the top-level record, and this contract keeps that
 * record closed, so "not named" can only ever mean "synthetic data only, nothing cleared".
 */

/** The file's key for each gate. G5, the go-live sign-off, is recorded and shown; it gates no connection. */
const GATE_KEYS = {
  G0: 'G0_transferAndToolingApproved',
  G1: 'G1_employerSchemaMetadata',
  G2: 'G2_internalReferenceData',
  G3: 'G3_realDocumentsAndFinancials',
  G4: 'G4_clientLpAndEmailData',
  G5: 'G5_productionGoLive',
} as const;
type RecordedGate = keyof typeof GATE_KEYS;
const RECORDED_GATES = Object.keys(GATE_KEYS) as RecordedGate[];

/** The name PB_INSTALLATION gives an installation, and the file's key for its record. */
const INSTALLATION_NAME = /^[a-z][a-z0-9-]{1,40}$/;
export const installationName = z.string().regex(INSTALLATION_NAME);

/** Who opened a gate and when: the record a reviewer of the file reads beside the gate itself. */
export const clearanceApproval = z
  .object({
    gate: z.enum(RECORDED_GATES),
    approvedBy: plainText(200).min(1),
    approvedOn: isoDate,
    reference: plainText(200).min(1).optional(),
  })
  .strict();
export type ClearanceApproval = z.infer<typeof clearanceApproval>;

/** One installation's record: whether its data is synthetic only, the six gates and who opened each. */
export const installationClearance = z
  .object({
    syntheticOnly: z.boolean(),
    G0_transferAndToolingApproved: z.boolean(),
    G1_employerSchemaMetadata: z.boolean(),
    G2_internalReferenceData: z.boolean(),
    G3_realDocumentsAndFinancials: z.boolean(),
    G4_clientLpAndEmailData: z.boolean(),
    G5_productionGoLive: z.boolean(),
    approvals: z.array(clearanceApproval),
  })
  .strict();

/**
 * Names every object already answers to. None may name an installation: a record under
 * __proto__ would be read as the map's prototype and vanish from the parsed file with no error,
 * and the other two would shadow what a careless reader of the map expects to find there.
 */
const NAMES_OF_EVERY_OBJECT: readonly string[] = ['__proto__', 'constructor', 'prototype'];

/**
 * The names the installations map holds, read from the raw value before anything is built from
 * it, so that no key is lost on the way: each is refused here, by name, when it is not a name an
 * installation can have.
 */
const installationsMap = z
  .unknown()
  .superRefine((value, ctx) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return;
    for (const name of Object.getOwnPropertyNames(value)) {
      if (NAMES_OF_EVERY_OBJECT.includes(name) || !INSTALLATION_NAME.test(name))
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `${name} cannot name an installation`,
        });
    }
  })
  .pipe(z.record(installationName, installationClearance));

/**
 * config/data_clearance.json, read strictly. The top-level keys are the ones the file has always
 * had, and each is held to its closed value: an open gate belongs to a named installation, with
 * the approval that opened it on record.
 */
export const dataClearance = z
  .object({
    _note: z.string().optional(),
    prototypeSyntheticOnly: z.literal(true),
    G0_transferAndToolingApproved: z.literal(false),
    G1_employerSchemaMetadata: z.literal(false),
    G2_internalReferenceData: z.literal(false),
    G3_realDocumentsAndFinancials: z.literal(false),
    G4_clientLpAndEmailData: z.literal(false),
    G5_productionGoLive: z.literal(false),
    approvals: z
      .array(clearanceApproval)
      .max(0, 'The top-level record opens no gate, so it holds no approval'),
    installations: installationsMap,
  })
  .strict()
  .superRefine((file, ctx) => {
    for (const [name, record] of Object.entries(file.installations)) {
      for (const gate of RECORDED_GATES) {
        if (record[GATE_KEYS[gate]] && !record.approvals.some((a) => a.gate === gate))
          ctx.addIssue({
            code: 'custom',
            path: ['installations', name, 'approvals'],
            message: `${name}: gate ${gate} is open with no approval on record`,
          });
      }
    }
  });
export type DataClearance = z.infer<typeof dataClearance>;

/** The clearance of one installation, as the start refusals and the Setup card read it. */
export interface ClearanceRecord {
  /** The installation's name when the file names it; null when this is the top-level record. */
  installation: string | null;
  syntheticOnly: boolean;
  gates: Record<ClearanceGate, boolean>;
  /** G5, the go-live sign-off: shown, never enforced at start. */
  goLive: boolean;
  approvals: ClearanceApproval[];
}

/**
 * The record of an installation: its own when the file names it, else the top-level one, where
 * every gate is closed and data is synthetic only. A missing name and an unknown name are the
 * same case; neither is ever matched to another installation's record.
 */
export function clearanceFor(
  file: DataClearance,
  installation: string | undefined,
): ClearanceRecord {
  const named =
    installation !== undefined && Object.hasOwn(file.installations, installation)
      ? file.installations[installation]
      : undefined;
  const source = named ?? file;
  return {
    installation: named === undefined ? null : (installation ?? null),
    syntheticOnly: named === undefined ? file.prototypeSyntheticOnly : named.syntheticOnly,
    gates: Object.fromEntries(
      CLEARANCE_GATES.map((gate) => [gate, source[GATE_KEYS[gate]]]),
    ) as Record<ClearanceGate, boolean>,
    goLive: source[GATE_KEYS.G5],
    approvals: [...source.approvals],
  };
}

/**
 * Each gate a connection can need, in the words a refusal and the Setup card say it in (docs/10
 * sections 3 and 4): what the gate clears, not its name in the file.
 */
export const CLEARANCE_GATE_WORDS: Readonly<Record<ClearanceGate, string>> = {
  G0: 'the approval of the stack and its tools by IT and information security',
  G1: "the firm's own schema and configuration",
  G2: 'internal reference data: vehicle, sponsor, fund and deal names',
  G3: 'real documents and financials',
  G4: 'client, LP, personal and email data',
};

/** Whether a gate is open on a record. */
export function gateOpen(record: ClearanceRecord, gate: ClearanceGate): boolean {
  return record.gates[gate];
}
