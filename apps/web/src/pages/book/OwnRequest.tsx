import type { ReactNode } from 'react';
import { SecondPerson } from '../../components/SecondPerson.js';

const SOMEONE_ELSE = 'Somebody else decides on what you asked for. It waits here for them.';
/** To who reads what somebody else asked for, and has not the role that decides on it. */
export const APPROVER_DECIDES = 'An approver decides on it. It waits here for them.';
const OWN_REQUEST =
  'You asked for this. To decide on it yourself, take a second look: the audit trail says that you did.';

/** Under what a person asked for and cannot decide on: who does, and the owner's own way to it. */
export function OwnRequest({ testId }: { testId: string }): ReactNode {
  return (
    <p className="pb-meta" data-testid={testId}>
      <SecondPerson otherwise={SOMEONE_ELSE} own={OWN_REQUEST} />
    </p>
  );
}
