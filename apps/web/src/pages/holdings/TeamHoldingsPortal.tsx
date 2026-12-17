import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { EmptyState, PageHeader, PageSkeleton } from '../../components/ui.js';
import type { TeamHoldingsEnvironment } from './holdings.js';
import { TeamHoldingsPage } from './TeamHoldings.js';

/*
 * The Team holdings page in the portal (decision 0034, slice A5). The dev server, the end-to-end
 * tests and the preview run it on the made-up workbook through a stand-in sign-in
 * (synthetic.ts), and the page says so under its title; any other build of the portal carries no
 * source and says so (CLAUDE.md rule 13: no mock reaches production). The live page (A6) is a
 * build of its own.
 */

/** The made-up source and the sentence that says what it is, both from synthetic.ts. */
interface MadeUpSource {
  environment: TeamHoldingsEnvironment;
  notice: string;
}

/**
 * Loads the made-up source, in the dev server and the preview alone. The condition is written out
 * where the import is, as main.tsx writes the preview's, so the bundler drops the import from every
 * other build; the preview build checks that a production build carries none of it.
 */
const loadSynthetic: (() => Promise<MadeUpSource>) | null =
  import.meta.env.DEV || import.meta.env.VITE_PB_PREVIEW === 'true'
    ? () =>
        import('./synthetic.js').then((made) => ({
          environment: made.syntheticTeamHoldings(),
          notice: made.MADE_UP_SOURCE,
        }))
    : null;

export function TeamHoldingsPortalPage(): ReactNode {
  const [source, setSource] = useState<MadeUpSource | null>(null);
  useEffect(() => {
    if (loadSynthetic === null) return undefined;
    let mounted = true;
    void loadSynthetic().then((made) => {
      if (mounted) setSource(made);
    });
    return () => {
      mounted = false;
    };
  }, []);
  if (loadSynthetic === null)
    return (
      <>
        <PageHeader title="Team holdings" />
        <EmptyState
          title="No source in this build"
          detail="This page reads the team's own source only in the build made for it, under each reader's Microsoft sign-in."
        />
      </>
    );
  return source === null ? (
    <PageSkeleton />
  ) : (
    <TeamHoldingsPage environment={source.environment} notice={source.notice} />
  );
}
