/*
 * The rules of report overrides (docs/18 section 19, decision 0031 D23), written once for
 * the API and for the static preview's routes: what an element names, how it reads in words, and
 * the record the override machine reads for a command. The database keeps one live override per
 * package and element and the package's state as well (migration 0036); this is the check that
 * answers with a sentence.
 */

/** An element: the kind a template marks and the position it names, by number ("realization:INV-0001"). */
const ELEMENT = /^([a-z][a-z_]*):([^\s/]{1,64})$/;

/** Each kind a template may mark, as a sentence names it. */
const KIND_WORDS: Readonly<Record<string, string>> = { realization: 'the realization' };

/** The states of a package in which an override of it is set or withdrawn (docs/18 section 19). */
export const OVERRIDE_PACKAGE_STATES: readonly string[] = ['Draft', 'QAFailed'];

/** The kind and the position number of an element, or null for a text that names none. */
export function overrideElementOf(elementId: string): { kind: string; ref: string } | null {
  const [, kind, ref] = ELEMENT.exec(elementId) ?? [];
  return kind === undefined || ref === undefined ? null : { kind, ref };
}

/** An element in words, "the realization of INV-0001", for a refusal or a page. */
export function overrideElementWords(elementId: string): string {
  const element = overrideElementOf(elementId);
  if (element === null) return 'an element of the package';
  const kind = KIND_WORDS[element.kind] ?? `the ${element.kind.replace(/_/g, ' ')}`;
  return `${kind} of ${element.ref}`;
}

/** Each kind a template may mark, as the package page names its box. */
const BOX_WORDS: Readonly<Record<string, string>> = { realization: 'the realization box' };

/**
 * The box an element names, as the package page names it: "the realization box of INV-0001
 * Tidewater Analytics", the position by its number and, where `companyOf` knows it, its company.
 */
function overrideBoxWords(
  elementId: string,
  companyOf: (ref: string) => string | undefined,
): string {
  const element = overrideElementOf(elementId);
  if (element === null) return 'an element of the package';
  const box = BOX_WORDS[element.kind] ?? `the ${element.kind.replace(/_/g, ' ')}`;
  const company = companyOf(element.ref);
  return `${box} of ${company === undefined ? element.ref : `${element.ref} ${company}`}`;
}

/** The steps of a package an override newer than its latest generation holds back (docs/18 section 5). */
export type OverrideHeldStep = 'overrideQa' | 'submit';

/** What each held step waits for, and who takes it: the second sentence of the refusal. */
const HELD_STEP_WORDS: Readonly<Record<OverrideHeldStep, string>> = {
  overrideQa:
    'Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.',
  submit:
    'The package must be sent back to Draft and generated again by investor relations entitled to this client. It can be submitted after that.',
};

/**
 * The sentences that refuse the override of failed checks, or the submission, while an override
 * of the package was set or withdrawn after its latest generation (docs/18 sections 5 and 19),
 * worded once for the machine (the API and the static preview) and for the package page, which
 * shows them beside the step it does not offer. Each box is named by its position as the page
 * names it, and the sentences say who generates the package again and what can be done then.
 */
export function overrideSinceGenerationRefusal(
  elements: readonly string[],
  step: OverrideHeldStep,
  companyOf: (ref: string) => string | undefined = () => undefined,
): string {
  const boxes = joinWords(elements.map((element) => overrideBoxWords(element, companyOf)));
  const which =
    elements.length === 1 ? `The override of ${boxes} was` : `The overrides of ${boxes} were`;
  return `${which} set or withdrawn after the package was last generated, so no file shows the change yet. ${HELD_STEP_WORDS[step]}`;
}

/** The record keys the override machine reads (docs/18 section 19). */
export interface OverrideCommandRecord {
  /** The state of the package the override is on. */
  packageState: string;
  /** Whether the package's latest content holds the position the element names. */
  positionHeld: boolean;
  /** The values the templates of the package's files let the element's kind take; null when none marks it. */
  allowedValues: readonly string[] | null;
  /** The value a setting asks for; null for a withdrawal. */
  overrideValue: string | null;
  /** The element in words, for the refusals. */
  elementWords: string;
}

/**
 * The record of a command on one element of a package, as the machine reads it: the package's
 * state, whether its latest content holds the position (no content holds none), the closed list
 * the templates of its files give the element's kind (`marks`, by kind) and the value asked for.
 */
export function overrideCommandRecord(input: {
  packageState: string;
  elementId: string;
  /** The position numbers of the package's latest content; null before its first generation. */
  positions: readonly string[] | null;
  marks: Readonly<Record<string, readonly string[]>>;
  value: string | null;
}): OverrideCommandRecord {
  const element = overrideElementOf(input.elementId);
  const marked = element === null ? undefined : input.marks[element.kind];
  return {
    packageState: input.packageState,
    positionHeld: element !== null && (input.positions?.includes(element.ref) ?? false),
    allowedValues: marked === undefined ? null : [...marked],
    overrideValue: input.value,
    elementWords: overrideElementWords(input.elementId),
  };
}

/** Words joined as a sentence lists them: "a", "a and b", "a, b and c" (or "a, b or c"). */
export function joinWords(words: readonly string[], conjunction: 'and' | 'or' = 'and'): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} ${conjunction} ${words[words.length - 1] ?? ''}`;
}
