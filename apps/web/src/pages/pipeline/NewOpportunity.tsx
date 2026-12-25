import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Field as FluentField, Input, Option } from '@fluentui/react-components';
import type { OpportunityCreateBody } from '@pb/contracts';
import type { BookField } from '@pb/validation';
import { DEAL_ENTRY_STAGES, FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import type { DealEntryStage } from '@pb/workflows';
import { describeActionError } from '../../app/mutations.js';
import { meQuery, sponsorQuery, sponsorsQuery, taxonomyQuery } from '../../app/queries.js';
import { FoldedPart } from '../../components/FoldedPart.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import {
  Card,
  Notice,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  Subhead,
} from '../../components/ui.js';
import { amountsIn } from '../../lib/amounts.js';
import type { Amounts } from '../../lib/amounts.js';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { useFirstProblem } from '../../lib/first-problem.js';
import { labelOf } from '../../lib/format.js';
import { humanizeState } from '../../lib/states.js';
import { offered } from '../../lib/offered.js';
import { blockedTitle, resultSuffix, useActionLog } from '../../lib/workflow.js';
import { FieldInput } from '../book/FieldInput.js';
import { readTyped } from '../book/form-values.js';
import { peopleQuery } from '../work/api.js';
import { useCreateOpportunity } from './api.js';
import { rateOfText } from './deal-words.js';
import { ChoiceField, TextField } from './DealForm.js';
import {
  isAmount,
  isIsoDate,
  isPositiveAmount,
  mayUse,
  PIPELINE_ROLES,
  termsOf,
} from './pipeline.js';
import './pipeline.css';

interface Draft {
  name: string;
  companyName: string;
  sponsorId: string;
  sponsorFundId: string;
  dealType: string;
  sector: string;
  geography: string;
  receivedDate: string;
  targetCommitment: string;
  /** What every amount of the deal is in, as typed. */
  currency: string;
  source: string;
  answerBy: string;
  expectedClose: string;
  nextStep: string;
  ownerId: string;
  strategy: string;
  roundSize: string;
  offeredAmount: string;
  /** Typed as percentages. */
  offeredFee: string;
  offeredCarry: string;
  offeredCostShare: string;
  termsFrom: string;
  previousFundId: string;
  stage: DealEntryStage;
  /** Kept with a stage it is brought in at; for a passed deal, why it was. */
  note: string;
}

const EMPTY: Draft = {
  name: '',
  companyName: '',
  sponsorId: '',
  sponsorFundId: '',
  dealType: '',
  sector: '',
  geography: '',
  receivedDate: '',
  targetCommitment: '',
  currency: BOOK_CURRENCY,
  source: '',
  answerBy: '',
  expectedClose: '',
  nextStep: '',
  ownerId: '',
  strategy: '',
  roundSize: '',
  offeredAmount: '',
  offeredFee: '',
  offeredCarry: '',
  offeredCostShare: '',
  termsFrom: '',
  previousFundId: '',
  stage: 'Sourced',
  note: '',
};

const isFundDeal = (d: Draft): boolean => d.dealType === FUND_COMMITMENT_DEAL_TYPE;

/** The currency as the forms of the records ask for it (pages/book). */
const CURRENCY: BookField = { key: 'currency', label: 'Currency', type: 'currency' };

/** What the deal is in once a whole code was given, else what is wrong with what was typed. */
function currencyOf(d: Draft): { code: string } | { problem: string } {
  const read = readTyped(CURRENCY, d.currency);
  if ('problem' in read) return read;
  return read.value === null ? { problem: 'Give the currency of the deal.' } : { code: read.value };
}

const DAYS = ['answerBy', 'expectedClose'] as const;
const AMOUNTS = ['roundSize', 'offeredAmount'] as const;
const RATES = ['offeredFee', 'offeredCarry', 'offeredCostShare'] as const;
const WORDS = ['nextStep', 'ownerId', 'strategy', 'termsFrom'] as const;

const dayProblem = (text: string): string | null =>
  text === '' || isIsoDate(text) ? null : 'Give the whole date.';
const amountProblem = (text: string): string | null =>
  text.trim() === '' || isAmount(text) ? null : 'Use digits with an optional decimal point.';
const rateProblem = (text: string): string | null =>
  text.trim() === '' || rateOfText(text) !== null
    ? null
    : 'Use a percentage from 0 to 100, such as 1.25.';

/** What comes next and what is offered, as the contract takes it; null while one is malformed. */
function laterOf(d: Draft): Partial<OpportunityCreateBody> | null {
  if (
    DAYS.some((key) => dayProblem(d[key]) !== null) ||
    AMOUNTS.some((key) => amountProblem(d[key]) !== null) ||
    RATES.some((key) => rateProblem(d[key]) !== null)
  )
    return null;
  const said: Record<string, string> = {};
  for (const key of [...DAYS, ...AMOUNTS, ...WORDS])
    if (d[key].trim() !== '') said[key] = d[key].trim();
  for (const key of RATES) {
    const rate = rateOfText(d[key]);
    if (rate !== null) said[key] = rate;
  }
  return {
    ...said,
    ...(isFundDeal(d) && d.previousFundId !== '' ? { previousFundId: d.previousFundId } : {}),
  };
}

/**
 * The body as the contract takes it, or null while a required field is missing or malformed. A
 * commitment to a fund is in no company: it is listed by the fund's name, or by its own until the
 * fund is named.
 */
function bodyOf(d: Draft, fundName: string): OpportunityCreateBody | null {
  const name = d.name.trim();
  const companyName = isFundDeal(d) ? fundName || name : d.companyName.trim();
  const commitment = d.targetCommitment.trim();
  if (name === '' || companyName === '' || d.sponsorId === '' || d.dealType === '') return null;
  if (!isIsoDate(d.receivedDate)) return null;
  if (commitment !== '' && !isPositiveAmount(commitment)) return null;
  const currency = currencyOf(d);
  if ('problem' in currency) return null;
  const later = laterOf(d);
  if (later === null) return null;
  const source = d.source.trim();
  const note = d.note.trim();
  return {
    ...later,
    name,
    companyName,
    sponsorId: d.sponsorId,
    ...(d.sponsorFundId === '' ? {} : { sponsorFundId: d.sponsorFundId }),
    dealType: d.dealType,
    ...(d.sector === '' ? {} : { sector: d.sector }),
    ...(d.geography === '' ? {} : { geography: d.geography }),
    receivedDate: d.receivedDate,
    ...(commitment === '' ? {} : { targetCommitment: commitment }),
    ...(currency.code === BOOK_CURRENCY ? {} : { currency: currency.code }),
    ...(source === '' ? {} : { source }),
    ...(d.stage === 'Sourced' ? {} : { stage: d.stage, ...(note === '' ? {} : { note }) }),
  };
}

/** What follows from the stage a deal is brought in at, beside the button that logs it. */
function startWords(stage: DealEntryStage, note: string): string {
  if (stage === 'Passed')
    return note.trim() === ''
      ? 'Stands under Decisions as passed, with no reason until somebody gives one.'
      : 'Stands under Decisions as passed, with these words as its reason.';
  if (stage === 'Diligence')
    return 'Starts at Diligence, with the standard diligence tasks for its deal type.';
  return stage === 'IC'
    ? 'Starts at IC. Record the decision and approve it here.'
    : `Starts at ${humanizeState(stage)}. Its diligence tasks are made when it reaches Diligence.`;
}

function TermPicker({
  label,
  required = false,
  problem = null,
  terms,
  value,
  onChange,
}: {
  label: string;
  required?: boolean;
  /** What is wrong with it, once the person tried to send the form. */
  problem?: string | null;
  terms: readonly { code: string; label: string }[];
  value: string;
  onChange: (code: string) => void;
}): ReactNode {
  return (
    <FluentField
      label={label}
      required={required}
      {...(problem === null
        ? {}
        : { validationState: 'error' as const, validationMessage: problem })}
    >
      <Dropdown
        placeholder={terms.length === 0 ? 'No terms loaded' : `Choose ${label.toLowerCase()}`}
        value={value === '' ? '' : labelOf(value)}
        selectedOptions={value === '' ? [] : [value]}
        onOptionSelect={(_e, d) => onChange(d.optionValue ?? '')}
      >
        {required ? null : <Option value="">None</Option>}
        {terms.map((t) => (
          <Option key={t.code} value={t.code} text={t.label}>
            {t.label}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}

interface PartProps {
  draft: Draft;
  /** True once somebody tried to send the form: only then is a field said to be wrong. */
  isTried: boolean;
  set: (patch: Partial<Draft>) => void;
}

/** By when, what we do next, and who sees to it. */
function NextPart({ draft, isTried, set }: PartProps): ReactNode {
  const team = useQuery(peopleQuery);
  const wrong = (text: string | null): string | null => (isTried ? text : null);
  return (
    <>
      <Subhead>What comes next</Subhead>
      <div className="pb-form-grid pb-pipe-new" data-testid="new-opportunity-next">
        <TextField
          type="date"
          label="Answer by"
          hint="Optional: the day the sponsor wants our answer. The board puts the deal that is due first on top."
          wrong={wrong(dayProblem(draft.answerBy))}
          value={draft.answerBy}
          onChange={(answerBy) => set({ answerBy })}
        />
        <TextField
          type="date"
          label="Expected close"
          hint="Optional."
          wrong={wrong(dayProblem(draft.expectedClose))}
          value={draft.expectedClose}
          onChange={(expectedClose) => set({ expectedClose })}
        />
        <TextField
          label="Next step"
          hint="Optional: what we do next, in a few words."
          value={draft.nextStep}
          onChange={(nextStep) => set({ nextStep })}
        />
        <ChoiceField
          label="Deal lead"
          hint="You, when nobody is chosen."
          placeholder={team.isError ? 'The team could not load' : 'You'}
          options={(team.data?.items ?? []).map((p) => ({ value: p.id, text: p.name }))}
          value={draft.ownerId}
          onChange={(ownerId) => set({ ownerId })}
        />
      </div>
    </>
  );
}

/** The terms the sponsor offers, folded: they often come a few days after the deal does. */
function OfferPart({
  draft,
  isTried,
  set,
  amounts,
  strategies,
  funds,
}: PartProps & {
  /** The currency of the deal, for the words beside its amounts. */
  amounts: Amounts;
  strategies: readonly { code: string; label: string }[];
  /** The other funds of the sponsor, on a deal that is a commitment to one of its funds. */
  funds: readonly { id: string; name: string }[] | null;
}): ReactNode {
  const wrong = (text: string | null): string | null => (isTried ? text : null);
  const isMarked =
    isTried &&
    (AMOUNTS.some((key) => amountProblem(draft[key]) !== null) ||
      RATES.some((key) => rateProblem(draft[key]) !== null));
  const amount = (key: (typeof AMOUNTS)[number], label: string): ReactNode => (
    <TextField
      label={`${label} (${amounts.unit})`}
      isDecimal
      hint={
        isPositiveAmount(draft[key]) ? `Reads as ${amounts.money(draft[key].trim())}.` : 'Optional.'
      }
      wrong={wrong(amountProblem(draft[key]))}
      value={draft[key]}
      onChange={(value) => set({ [key]: value })}
    />
  );
  const rate = (key: (typeof RATES)[number], label: string): ReactNode => (
    <TextField
      label={`${label} (%)`}
      isDecimal
      hint="Optional, such as 1.25."
      wrong={wrong(rateProblem(draft[key]))}
      value={draft[key]}
      onChange={(value) => set({ [key]: value })}
    />
  );
  return (
    <FoldedPart
      label="What is offered, when it is known"
      marked={isMarked}
      testId="new-opportunity-offer"
    >
      <div className="pb-form-grid pb-pipe-new">
        <TermPicker
          label="Strategy"
          terms={strategies}
          value={draft.strategy}
          onChange={(strategy) => set({ strategy })}
        />
        {amount('roundSize', 'Size of the round')}
        {amount('offeredAmount', 'Offered to us')}
        {rate('offeredFee', 'Fee offered')}
        {rate('offeredCarry', 'Carry offered')}
        {rate('offeredCostShare', 'Our share of costs')}
        <TextField
          label="Where the terms were read"
          hint="Optional: the paper and the page. It stands beside each term."
          value={draft.termsFrom}
          onChange={(termsFrom) => set({ termsFrom })}
        />
        {funds === null ? null : (
          <ChoiceField
            label="The fund before it"
            hint="Optional: its page sets the record of that fund beside this deal."
            placeholder={funds.length === 0 ? 'No other fund on record' : 'Choose a fund'}
            options={funds.map((f) => ({ value: f.id, text: f.name }))}
            value={draft.previousFundId}
            onChange={(previousFundId) => set({ previousFundId })}
          />
        )}
      </div>
    </FoldedPart>
  );
}

function Form({ roles }: { roles: readonly string[] }): ReactNode {
  const navigate = useNavigate();
  const taxonomy = useQuery(taxonomyQuery);
  const sponsors = useQuery(sponsorsQuery);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const formId = useId();
  const [tries, setTries] = useState(0);
  const touched = tries > 0;
  useFirstProblem(formId, tries);
  const sponsor = useQuery({ ...sponsorQuery(draft.sponsorId), enabled: draft.sponsorId !== '' });
  const create = useCreateOpportunity();
  const log = useActionLog();
  const set = (patch: Partial<Draft>): void => setDraft((d) => ({ ...d, ...patch }));
  const canCreate = mayUse(roles, PIPELINE_ROLES.createOpportunity);
  const blocked = blockedTitle({ allowed: canCreate, roles: PIPELINE_ROLES.createOpportunity });
  const commitment = draft.targetCommitment.trim();
  const commitmentOk = commitment === '' || isPositiveAmount(commitment);
  const currency = currencyOf(draft);
  // Until a code is whole, the amounts are said in the currency of the book.
  const amounts = amountsIn('code' in currency ? currency.code : BOOK_CURRENCY);
  const sponsorName = sponsors.data?.items.find((s) => s.id === draft.sponsorId)?.name ?? '';
  const funds = sponsor.data?.funds ?? [];
  const fundName = funds.find((f) => f.id === draft.sponsorFundId)?.name ?? '';
  const isFund = isFundDeal(draft);
  const body = bodyOf(draft, fundName);
  const submit = (): void => {
    setTries((n) => n + 1);
    if (body === null || blocked !== null) return;
    create.mutate(body, {
      onSuccess: (created) => {
        log.record(
          'good',
          `${created.name} logged at ${humanizeState(created.stage)} ${resultSuffix()}`,
        );
        void navigate({ to: '/pipeline/$id', params: { id: created.id } });
      },
      onError: (error) => log.record('bad', `New opportunity: ${describeActionError(error)}`),
    });
  };
  return (
    <Card testId="new-opportunity-card">
      <SectionHeader>Opportunity</SectionHeader>
      <ActionStatus latest={log.latest} testId="new-opportunity-status" />
      {blocked === null ? null : (
        <Notice testId="new-opportunity-blocked">
          {blocked}. The form is shown so you can see what a new opportunity records.
        </Notice>
      )}
      <form
        id={formId}
        noValidate
        data-testid="new-opportunity-form"
        aria-label="New opportunity"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="pb-form-grid pb-pipe-new">
          <FluentField
            label="Deal name"
            required
            hint="The working name the team uses, such as Project Dune."
            {...(touched && draft.name.trim() === ''
              ? { validationState: 'error' as const, validationMessage: 'Give the deal a name.' }
              : {})}
          >
            <Input value={draft.name} onChange={(_e, d) => set({ name: d.value })} />
          </FluentField>
          <TermPicker
            label="Deal type"
            required
            problem={touched && draft.dealType === '' ? 'Choose the deal type.' : null}
            terms={offered(termsOf(taxonomy.data, 'deal_type'))}
            value={draft.dealType}
            onChange={(dealType) => set({ dealType })}
          />
          {isFund ? null : (
            <FluentField
              label="Company name"
              required
              {...(touched && draft.companyName.trim() === ''
                ? { validationState: 'error' as const, validationMessage: 'Name the company.' }
                : {})}
            >
              <Input
                value={draft.companyName}
                onChange={(_e, d) => set({ companyName: d.value })}
              />
            </FluentField>
          )}
          <FluentField
            label="Sponsor"
            required
            {...(touched && draft.sponsorId === ''
              ? { validationState: 'error' as const, validationMessage: 'Choose the sponsor.' }
              : {})}
          >
            <Dropdown
              placeholder={sponsors.isError ? 'Sponsors could not load' : 'Choose a sponsor'}
              value={sponsorName}
              selectedOptions={draft.sponsorId === '' ? [] : [draft.sponsorId]}
              onOptionSelect={(_e, d) =>
                set({ sponsorId: d.optionValue ?? '', sponsorFundId: '', previousFundId: '' })
              }
            >
              {(sponsors.data?.items ?? []).map((s) => (
                <Option key={s.id} value={s.id} text={s.name}>
                  {s.name}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          <FluentField
            label="Sponsor fund"
            hint={
              draft.sponsorId === ''
                ? 'Choose the sponsor first.'
                : funds.length === 0
                  ? 'This sponsor has no fund on record; leave it blank.'
                  : isFund
                    ? 'The fund this commitment is to. It can wait, and the closing opens only once it is named.'
                    : 'Optional: the fund the deal sits in.'
            }
          >
            <Dropdown
              placeholder="None"
              disabled={funds.length === 0}
              value={fundName}
              selectedOptions={draft.sponsorFundId === '' ? [] : [draft.sponsorFundId]}
              onOptionSelect={(_e, d) => set({ sponsorFundId: d.optionValue ?? '' })}
            >
              <Option value="">None</Option>
              {funds.map((f) => (
                <Option key={f.id} value={f.id} text={f.name}>
                  {f.name}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          <TermPicker
            label="Sector"
            terms={termsOf(taxonomy.data, 'sector')}
            value={draft.sector}
            onChange={(sector) => set({ sector })}
          />
          <TermPicker
            label="Geography"
            terms={termsOf(taxonomy.data, 'geography')}
            value={draft.geography}
            onChange={(geography) => set({ geography })}
          />
          <FluentField
            label="Received date"
            required
            {...(touched && !isIsoDate(draft.receivedDate)
              ? {
                  validationState: 'error' as const,
                  validationMessage: 'Give the date the deal reached us.',
                }
              : {})}
          >
            <Input
              type="date"
              value={draft.receivedDate}
              onChange={(_e, d) => set({ receivedDate: d.value })}
            />
          </FluentField>
          <FluentField
            label="Currency"
            required
            {...(touched && 'problem' in currency
              ? { validationState: 'error' as const, validationMessage: currency.problem }
              : { hint: 'Every amount of the deal is in it.' })}
          >
            <FieldInput
              field={CURRENCY}
              typed={draft.currency}
              onTyped={(code) => set({ currency: code })}
            />
          </FluentField>
          <FluentField
            label={`Target commitment (${amounts.unit})`}
            {...(touched && !commitmentOk
              ? {
                  validationState: 'error' as const,
                  validationMessage:
                    'Use digits with an optional decimal point, above zero, for example 15000000.00.',
                }
              : {
                  hint:
                    commitment !== '' && commitmentOk
                      ? `Reads as ${amounts.money(commitment)}.`
                      : 'Optional. Digits with an optional decimal point, for example 15000000.00.',
                })}
          >
            <Input
              inputMode="decimal"
              value={draft.targetCommitment}
              onChange={(_e, d) => set({ targetCommitment: d.value })}
            />
          </FluentField>
          <FluentField label="Source" hint="Optional: how the deal reached us, in plain words.">
            <Input value={draft.source} onChange={(_e, d) => set({ source: d.value })} />
          </FluentField>
          <FluentField
            label="Stage"
            hint="Where the deal stands today. From there it moves step by step."
          >
            <Dropdown
              value={humanizeState(draft.stage)}
              selectedOptions={[draft.stage]}
              onOptionSelect={(_e, d) => {
                const stage = DEAL_ENTRY_STAGES.find((one) => one === d.optionValue);
                if (stage !== undefined) set({ stage });
              }}
            >
              {DEAL_ENTRY_STAGES.map((stage) => (
                <Option key={stage} value={stage}>
                  {humanizeState(stage)}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          {draft.stage === 'Sourced' ? null : (
            <FluentField
              label={draft.stage === 'Passed' ? 'Why it was passed' : 'Note'}
              hint={
                draft.stage === 'Passed'
                  ? 'Optional. Without it the deal says that no reason is on record.'
                  : 'Optional. Kept with this stage in the history of the deal.'
              }
            >
              <Input value={draft.note} onChange={(_e, d) => set({ note: d.value })} />
            </FluentField>
          )}
        </div>
        <NextPart draft={draft} isTried={touched} set={set} />
        <OfferPart
          draft={draft}
          isTried={touched}
          set={set}
          amounts={amounts}
          strategies={termsOf(taxonomy.data, 'strategy')}
          funds={isFund ? funds.filter((f) => f.id !== draft.sponsorFundId) : null}
        />
        <div className="pb-actions pb-pipe-new-actions">
          <Button
            appearance="primary"
            type="submit"
            disabled={blocked !== null || create.isPending}
            {...(blocked === null ? {} : { title: blocked })}
          >
            Log opportunity
          </Button>
          <Link to="/pipeline">Back to the board</Link>
          <span className="pb-note">{startWords(draft.stage, draft.note)}</span>
        </div>
      </form>
    </Card>
  );
}

/** Logs a new opportunity (docs/04 M5): the deal team's first record of a deal, at Sourced or where it stands. */
export function NewOpportunityPage(): ReactNode {
  const me = useQuery(meQuery);
  if (me.isPending) return <PageSkeleton rows={8} />;
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Pipeline', to: '/pipeline' }]}
        title="New opportunity"
        meta="What the deal team records at first look, or of a deal already under way. Everything else is captured as the deal moves through its stages."
      />
      <Form roles={me.data?.roles ?? []} />
    </>
  );
}
