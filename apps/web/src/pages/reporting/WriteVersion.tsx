import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Checkbox,
  Dropdown,
  Field as FluentField,
  Input,
  Option,
  Textarea,
} from '@fluentui/react-components';
import { DISCLOSURE_BASES, DISCLOSURE_FORMATS, DISCLOSURE_REPORTS } from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion } from '@pb/contracts';
import { DISCLOSURE_FORMAT_WORDS } from '@pb/workflows';
import { Card, SectionHeader, SimulatedBadge } from '../../components/ui.js';
import type { ActionLog } from '../../lib/workflow.js';
import { describeDisclosureError, useWriteDisclosure } from './disclosures-api.js';
import {
  BASIS_LABELS,
  codeTitle,
  draftBody,
  draftFor,
  draftProblems,
  EMPTY_DRAFT,
  placeholderHint,
  REPORT_LABELS,
} from './disclosures.js';
import type { DraftField, DraftForm } from './disclosures.js';

const SCOPE_CHOICES: readonly {
  key: 'reports' | 'bases' | 'formats';
  legend: string;
  options: readonly { value: string; label: string }[];
}[] = [
  {
    key: 'reports',
    legend: 'Reports',
    options: DISCLOSURE_REPORTS.map((value) => ({ value, label: REPORT_LABELS[value] })),
  },
  {
    key: 'bases',
    legend: 'Bases',
    options: DISCLOSURE_BASES.map((value) => ({ value, label: BASIS_LABELS[value] })),
  },
  {
    key: 'formats',
    legend: 'Formats',
    options: DISCLOSURE_FORMATS.map((value) => ({
      value,
      label: DISCLOSURE_FORMAT_WORDS[value] ?? value,
    })),
  },
];

/**
 * A new version of a code the library holds, saved as a Draft (investor relations). Choosing a
 * code starts the wording and the scope from its latest version; wording the person typed stays.
 * The body is checked before it is sent: the wording for the fields a report fills in, by the
 * function the API checks a write with, so the form says the sentence the API would refuse it
 * with and sends nothing. The API judges every write again (the house style above all).
 */
export function WriteVersionForm({
  library,
  onLog,
  onDone,
}: {
  library: DisclosureLibrary;
  onLog: ActionLog;
  onDone: () => void;
}): ReactNode {
  const write = useWriteDisclosure();
  const [form, setForm] = useState<DraftForm>(EMPTY_DRAFT);
  const [touched, setTouched] = useState(false);
  const problemId = useId();
  const latestOf = (code: string): DisclosureVersion | undefined =>
    library.codes.find((c) => c.code === code)?.versions[0];
  const latest = latestOf(form.code);
  const problems = draftProblems(form, latest?.text);
  const error = (key: DraftField): object =>
    touched && problems[key] !== undefined
      ? { validationState: 'error' as const, validationMessage: problems[key] }
      : {};
  const set = (patch: Partial<DraftForm>): void => setForm((f) => ({ ...f, ...patch }));
  const choose = (code: string): void =>
    setForm((f) => {
      const next = draftFor(code, latestOf(code));
      const untouched = f.text.trim() === '' || f.text === (latestOf(f.code)?.text ?? '');
      return { ...next, effectiveFrom: f.effectiveFrom, text: untouched ? next.text : f.text };
    });
  const toggle = (key: 'reports' | 'bases' | 'formats', value: string, on: boolean): void =>
    setForm((f) => ({
      ...f,
      [key]: on ? [...f[key].filter((v) => v !== value), value] : f[key].filter((v) => v !== value),
    }));
  // The form replaces the button that opened it, so its first field takes focus.
  const formRef = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }, []);
  return (
    <Card panel testId="disclosure-write-form">
      <SectionHeader aside={<SimulatedBadge />}>Write a new version</SectionHeader>
      <p className="pb-meta">
        A new version is saved as a draft. Reports print it from its first day once an approver who
        did not write it approves it, after the version in effect is retired with an end before that
        day.
      </p>
      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (Object.keys(problems).length > 0) return;
          write.mutate(draftBody(form), {
            onSuccess: (done) => {
              onLog.record(
                'good',
                `Version ${done.version} of ${codeTitle(done.code)} was saved as a draft. An approver who did not write it approves it.`,
              );
              onDone();
            },
            onError: (err) =>
              onLog.record('bad', `Write a new version: ${describeDisclosureError(err)}`),
          });
        }}
      >
        <div className="pb-disclosure-form">
          <FluentField label="Code" required {...error('code')}>
            <Dropdown
              className="pb-disclosure-control"
              placeholder="Choose a code"
              value={form.code === '' ? '' : codeTitle(form.code)}
              selectedOptions={form.code === '' ? [] : [form.code]}
              onOptionSelect={(_e, d) => choose(d.optionValue ?? '')}
            >
              {library.codes.map(({ code }) => (
                <Option key={code} value={code}>
                  {codeTitle(code)}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          <FluentField
            label="In effect from"
            required
            hint="The first day a report may print it."
            {...error('effectiveFrom')}
          >
            <Input
              className="pb-disclosure-control"
              type="date"
              value={form.effectiveFrom}
              onChange={(_e, d) => set({ effectiveFrom: d.value })}
            />
          </FluentField>
          <FluentField
            className="is-wide"
            label="Wording"
            required
            {...(latest === undefined ? {} : { hint: placeholderHint(latest.text) })}
            {...error('text')}
          >
            <Textarea
              className="pb-disclosure-control"
              value={form.text}
              resize="vertical"
              onChange={(_e, d) => set({ text: d.value })}
            />
          </FluentField>
          {form.code === '' ? null : (
            <div className="is-wide pb-disclosure-scope-fields">
              <p className="pb-disclosure-scope-lead">May be cited for</p>
              {SCOPE_CHOICES.map(({ key, legend, options }) => {
                const problem = touched ? problems[key] : undefined;
                return (
                  <fieldset
                    key={key}
                    className="pb-disclosure-scope"
                    {...(problem === undefined
                      ? {}
                      : { 'aria-describedby': `${problemId}-${key}` })}
                  >
                    <legend className="pb-meta">{legend}</legend>
                    {options.map((o) => (
                      <Checkbox
                        key={o.value}
                        label={o.label}
                        checked={form[key].includes(o.value)}
                        onChange={(_e, d) => toggle(key, o.value, d.checked === true)}
                      />
                    ))}
                    {problem === undefined ? null : (
                      <p className="pb-disclosure-problem" id={`${problemId}-${key}`}>
                        {problem}
                      </p>
                    )}
                  </fieldset>
                );
              })}
            </div>
          )}
        </div>
        <div className="pb-disclosure-form-actions">
          <Button appearance="secondary" onClick={onDone}>
            Cancel
          </Button>
          <Button appearance="primary" type="submit" disabled={write.isPending}>
            Save as a draft
          </Button>
        </div>
      </form>
    </Card>
  );
}
