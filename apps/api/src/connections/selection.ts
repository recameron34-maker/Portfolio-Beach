import { ADAPTER_SLOTS, connectionSettingName, selectImplementation } from '@pb/contracts';
import type {
  AdapterSlot,
  ConnectionEntry,
  ConnectionImplementation,
  ConnectionsConfig,
  ImplementationKind,
} from '@pb/contracts';
import { STAND_INS, factoryOf } from './factories.js';

/*
 * Which implementation each connection uses, and every reason the start must be refused (decision
 * 0028, D2 to D5; specification section 4.6). Pure: it reads the registry, the installation's
 * settings and what a caller gave, and builds nothing, so composition can refuse a start before
 * the door to the stand-ins is loaded and a test can walk every refusal without starting
 * anything. Production refusals are listed apart, because they are raised first and as the
 * existing ProductionGuardError; every other refusal is raised as one StartRefusedError. Each
 * list holds every offender, never only the first, in a fixed order.
 */

/** What fills one slot: the registry's choice, or the stand-in for a slot the registry does not compose yet. */
export interface SlotChoice {
  /** The registry key of the connection that fills the slot, or null when no entry names the slot (until slice S20). */
  key: string | null;
  /** The implementation's name in the registry. */
  implementation: string;
  kind: ImplementationKind;
}

/** What the start needs from outside the registry. */
export interface SelectionInput {
  registry: ConnectionsConfig;
  nodeEnv: string;
  /** The guard's second lock (D4): 'true' or 'false', as the config schema reads it. */
  mockIdentity: string;
  /** The value of each selection setting (PB_CONNECTION_<KEY>) the installation gives, by name. */
  chosen: Readonly<Record<string, string | undefined>>;
  /** The environment the settings an implementation needs are read from, by name only. */
  env: Readonly<Record<string, string | undefined>>;
  /** The kind of each adapter a caller gave in place of the registry's choice (tests). */
  given: Readonly<Partial<Record<AdapterSlot, ImplementationKind>>>;
}

export interface Selection {
  /** The choice for every slot, in the order of ADAPTER_SLOTS. */
  slots: Readonly<Record<AdapterSlot, SlotChoice>>;
  /** The implementation in use for each registry entry with something selected, by key. */
  selected: Readonly<Record<string, string>>;
  /** In production: each stand-in, by the name its adapter reports, then the mock identity flag. */
  production: string[];
  /** Everywhere: every other reason the start is refused, in words that name the offender. */
  refusals: string[];
}

/** The prefix every selection setting starts with (connectionSettingName). */
const SELECTION_PREFIX = connectionSettingName('');

function isSet(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== '';
}

function describe(entry: ConnectionEntry, impl: ConnectionImplementation): string {
  return `${entry.name} (${impl.label})`;
}

/**
 * The selection of one installation, and the refusals of slice S5, in the order of the table of
 * section 4.6: a setting that names an implementation that does not exist or is not built (or a
 * selection setting that names no connection); sign-in set to nothing connected; the two locks
 * disagreeing; a selected implementation that lacks a setting it needs.
 */
export function selectConnections(input: SelectionInput): Selection {
  const { registry, chosen, env, given } = input;
  const unknownOrNotBuilt: string[] = [];
  const signInNone: string[] = [];
  const locks: string[] = [];
  const missingSettings: string[] = [];
  let signInRefused = false;

  const keys = new Set(registry.connections.map((entry) => connectionSettingName(entry.key)));
  for (const name of Object.keys(env).sort())
    if (name.startsWith(SELECTION_PREFIX) && !keys.has(name) && isSet(env[name]))
      unknownOrNotBuilt.push(`${name} names no connection: no connection has that key.`);

  const slots = Object.fromEntries(
    ADAPTER_SLOTS.map((slot) => [
      slot,
      { key: null, implementation: STAND_INS[slot].id, kind: 'mock' } satisfies SlotChoice,
    ]),
  ) as Record<AdapterSlot, SlotChoice>;
  const selected: Record<string, string> = {};

  for (const entry of registry.connections) {
    const setting = connectionSettingName(entry.key);
    const value = chosen[setting];
    if (entry.slot === 'identity' && value === 'none') {
      signInRefused = true;
      signInNone.push(
        `${entry.name} cannot be nothing connected: ${setting} names none, and nobody could sign in.`,
      );
      continue;
    }
    const choice = selectImplementation(entry, value);
    if (!choice.ok) {
      if (entry.slot === 'identity') signInRefused = true;
      if (choice.problem === 'unknown')
        unknownOrNotBuilt.push(
          `${entry.name}: ${setting} names ${choice.chosen ?? 'nothing'}, which is not one of its implementations.`,
        );
      else if (choice.problem === 'not_built')
        unknownOrNotBuilt.push(
          `${entry.name}: ${setting} names ${choice.chosen ?? 'nothing'}, which is not built yet.`,
        );
      // nothing_built with no setting: a connection with nothing built is simply not in use.
      continue;
    }
    const impl = choice.implementation;
    selected[entry.key] = impl.id;
    if (entry.slot !== null) {
      const known =
        impl.kind === 'mock'
          ? STAND_INS[entry.slot].id === impl.id
          : factoryOf(entry.slot, impl.id) !== undefined;
      if (!known)
        unknownOrNotBuilt.push(
          `${describe(entry, impl)} is marked built, and this build has nothing that makes it.`,
        );
      slots[entry.slot] = { key: entry.key, implementation: impl.id, kind: impl.kind };
    }
    for (const need of impl.settings ?? [])
      if (!isSet(env[need.env]))
        missingSettings.push(
          `${describe(entry, impl)} needs ${need.env} (${need.words}), which is not set.`,
        );
  }

  // The two locks of sign-in (D4) are the selection and the flag: both are the installation's
  // settings. A sign-in a caller gives (a test) is held to the production guard on the built set
  // instead. When the sign-in setting itself was refused, there is no selection to compare.
  const signIn = signInRefused ? undefined : slots.identity.kind;
  if (input.mockIdentity === 'false' && signIn === 'mock')
    locks.push(
      'Sign-in is the stand-in list of made-up people while PB_MOCK_IDENTITY is false: the two locks disagree.',
    );
  if (input.mockIdentity === 'true' && signIn === 'real')
    locks.push(
      'Sign-in is real while PB_MOCK_IDENTITY is true: the two locks disagree, so neither is trusted.',
    );

  const production: string[] = [];
  if (input.nodeEnv === 'production') {
    for (const slot of ADAPTER_SLOTS)
      if (given[slot] === undefined && slots[slot].kind === 'mock')
        production.push(STAND_INS[slot].name);
    if (input.mockIdentity !== 'false') production.push('mock identity flag');
  }

  return {
    slots,
    selected,
    production,
    refusals: [...unknownOrNotBuilt, ...signInNone, ...locks, ...missingSettings],
  };
}
