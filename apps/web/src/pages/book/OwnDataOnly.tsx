import type { ReactNode } from 'react';
import { EmptyLine, PageHeader } from '../../components/ui.js';

/**
 * What a page for the team's own data shows at its address in the demo. The demo runs on made-up
 * data and takes in nobody's, so nothing links here; someone who types the address is told why.
 */
export function OwnDataOnly({ title }: { title: string }): ReactNode {
  return (
    <>
      <PageHeader title={title} />
      <EmptyLine
        title="This page belongs to the portal with your team's own data"
        detail="This demo shows made-up data only."
        testId="own-data-only"
      />
    </>
  );
}
