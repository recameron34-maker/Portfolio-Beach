import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { CompanyClasses, SecurityHolding } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { useSayAllClasses } from './api.js';
import { wholeWords } from './words.js';

/*
 * Whether the classes on record are the whole company (docs/04, decision 0041 D21): a person who
 * knows says it once, with their name and the day from then on, and can take it back. The record
 * cannot know what is not in it, so nothing is assumed.
 */

interface Said {
  investmentId: string;
  company: CompanyClasses;
  classes: readonly SecurityHolding[];
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}

/** Says it, or takes it back, in the name of who is signed in. */
export function WholeCompanyButton({
  investmentId,
  company: { complete },
  classes,
  onSaid,
}: Said): ReactNode {
  const say = useSayAllClasses(investmentId);
  const send = (): void =>
    say.mutate(
      { complete: !complete, classIds: classes.map(({ classId }) => classId) },
      {
        onSuccess: () =>
          onSaid(
            'good',
            complete
              ? 'Taken back: the classes on record may not be all there are.'
              : 'Kept in your name: these are all the classes of this company.',
          ),
        onError: (error) => onSaid('bad', describeActionError(error)),
      },
    );
  return (
    <Button
      appearance={complete ? 'subtle' : 'secondary'}
      size={complete ? 'small' : 'medium'}
      disabledFocusable={say.isPending}
      onClick={send}
    >
      {complete ? 'Take this back' : 'These are all the classes'}
    </Button>
  );
}

/** What stands, and the button for whoever may say it. */
export function WholeCompany({ maySay, ...said }: Said & { maySay: boolean }): ReactNode {
  return (
    <div className="pb-sec-whole" data-testid="securities-whole">
      <p className={said.company.complete ? 'pb-meta' : undefined}>
        {wholeWords(said.company, said.classes)}
      </p>
      {maySay ? <WholeCompanyButton {...said} /> : null}
    </div>
  );
}
