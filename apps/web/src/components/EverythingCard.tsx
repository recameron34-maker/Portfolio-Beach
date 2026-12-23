import { useState } from 'react';
import type { ReactNode } from 'react';
import { EVERYTHING } from '@pb/contracts';
import { previewMode } from '../app/env.js';
import { takeEverything } from '../lib/everything.js';
import { DayFilter } from './DayFilter.js';
import { DownloadButton } from './DownloadTable.js';
import { Card, SectionHeader, Toolbar } from './ui.js';

const nothingFirst = (): Promise<null> => Promise.resolve(null);

/** One file with all of it, for the models and dashboards a team keeps beside the portal (decision 0041, D31). */
export function EverythingCard(): ReactNode {
  const [asOf, setAsOf] = useState('');
  return (
    <Card testId="everything">
      <SectionHeader>{EVERYTHING.title}</SectionHeader>
      <p className="pb-meta">
        One file with every record you may see and what the portal works out from it: positions,
        vehicles, sponsors, clients and commitments on the day, NAV by quarter, and each payment
        with its running totals. Notes, tasks, documents and the steps of a deal are not in it. Its
        sheets and columns keep their names, and so does the file: put the next one in the place of
        the last and a model linked to it keeps working.
        {previewMode
          ? ' In this demo it holds the book as the demo opens on it, without what you change here.'
          : ''}
      </p>
      <Toolbar
        end={
          <>
            <DownloadButton
              title={`${EVERYTHING.title}, workbook`}
              label="Workbook"
              read={nothingFirst}
              make={(_none, reason) => takeEverything(asOf, 'workbook', reason)}
            />
            <DownloadButton
              title={`${EVERYTHING.title}, CSV files for Power BI`}
              label="CSV files for Power BI"
              read={nothingFirst}
              make={(_none, reason) => takeEverything(asOf, 'csv', reason)}
            />
          </>
        }
      >
        {previewMode ? null : (
          <DayFilter label="Figures as of (today when empty)" day={asOf} onDay={setAsOf} />
        )}
      </Toolbar>
    </Card>
  );
}
