import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Card, PageHeader, SectionHeader } from '../components/ui.js';
import { MISSING } from '../lib/format.js';
import '../pages/book/book.css';
import './private.css';

interface Part {
  title: string;
  /** When it is done, or what it is for, beside the title. */
  aside: string;
  /** Whether the steps are done one after the other: only then are they numbered. */
  inOrder: boolean;
  steps: readonly { name: string; does: ReactNode }[];
}

/**
 * What to do when, in the words of the pages it leads to (decision 0041). A part that changes how
 * something is done changes its line here; the test holds the names of the buttons to their pages.
 */
const PARTS: readonly Part[] = [
  {
    title: 'Fill the portal',
    aside: 'Once, and again whenever a file is ready',
    inOrder: true,
    steps: [
      {
        name: 'Add what you have',
        does: (
          <>
            Under <Link to="/data/add">Add files</Link>: the entry workbook, the workbooks your team
            keeps, and statements, notices and reports as PDF. You see what was read before anything
            is added.
          </>
        ),
      },
      {
        name: 'Settle what it asks',
        does: 'A name that could be two, or a column that could be read two ways, is asked about once. The portal does not guess.',
      },
      {
        name: 'Add it to the book',
        does: (
          <>
            Choose <b>Add to the book</b>, or <b>Send for review</b> so that somebody else approves
            it.
          </>
        ),
      },
      {
        name: 'Close the gaps',
        does: (
          <>
            <Link to="/data/missing">What is missing</Link> lists what keeps a figure from being
            worked out. Add it there one at a time, or download the list as a workbook, fill it in
            and add it like any other file.
          </>
        ),
      },
      {
        name: 'Compare the totals',
        does: (
          <>
            Set what <Link to="/">Home</Link> and <Link to="/portfolio/vehicles">Vehicles</Link>{' '}
            show beside your own totals for the same day. Where they differ,{' '}
            <Link to="/data/records">Records</Link> says where each record came from.
          </>
        ),
      },
    ],
  },
  {
    title: 'As things happen',
    aside: 'Day by day',
    inOrder: false,
    steps: [
      {
        name: 'A call or distribution',
        does: (
          <>
            Add its notice under <Link to="/data/add">Add files</Link>.{' '}
            <Link to="/capital-activity">Capital activity</Link> shows what is due. Check where to
            pay with the manager, on a phone number you already have, and pay the way you always do:
            the portal sends no money.
          </>
        ),
      },
      {
        name: 'Its payment',
        does: (
          <>
            Add your cash flow file, or choose <b>Record the payment</b> on the notice. A notice
            whose payment is on record is shown as paid.
          </>
        ),
      },
      {
        name: 'A new deal',
        does: (
          <>
            Open it in the <Link to="/pipeline">Pipeline</Link>. When it closes, its position is
            opened in each vehicle that takes part.
          </>
        ),
      },
      {
        name: 'A sale',
        does: 'Give the investment its exit date, and add the payment when it comes. Until then, for up to 90 days, its last value stands for what is still owed.',
      },
      {
        name: 'A look each week',
        does: (
          <>
            The <Link to="/portfolio/watchlist">Watchlist</Link> says which positions need a look,
            and why. The <Link to="/reporting">Weekly report</Link> is ready to print.
          </>
        ),
      },
    ],
  },
  {
    title: 'Each quarter',
    aside: 'After the quarter has ended',
    inOrder: true,
    steps: [
      {
        name: 'Statements and reports',
        does: (
          <>
            Choose <b>Generate expected documents</b> under{' '}
            <Link to="/documents/expected">Expected documents</Link>, then add capital account
            statements and quarterly reports as they come.{' '}
            <Link to="/portfolio/monitoring">Monitoring</Link> shows which are in and which are
            late.
          </>
        ),
      },
      {
        name: 'Values',
        does: (
          <>
            Add the quarter&apos;s values by file, or prepare them on the{' '}
            <Link to="/valuations">valuation board</Link>. Reports read approved values only, which
            the board calls Locked.
          </>
        ),
      },
      {
        name: 'What changed',
        does: (
          <>
            <Link to="/analytics/performance">Performance</Link> has the returns and the cash of
            each year, <Link to="/analytics/value-creation">Value creation</Link> where the value
            came from.
          </>
        ),
      },
      {
        name: 'Client packages',
        does: (
          <>
            Under <Link to="/reporting/packages">Packages</Link>, <b>Start package</b> for a client,
            run its checks, have it approved and release it. A line that cannot be worked out stops
            the package and says what to add.
          </>
        ),
      },
    ],
  },
  {
    title: 'Where a figure comes from',
    aside: 'On every page',
    inOrder: false,
    steps: [
      {
        name: 'One day',
        does: 'A figure is worked out for one day, from the payments and the approved values on record by then. The page names the day at its top.',
      },
      {
        name: 'No guesses',
        does: `Where something is missing the page shows ${MISSING} and says why. It never takes a figure of another quarter in its place.`,
      },
      {
        name: 'Its source',
        does: (
          <>
            <Link to="/data/records">Records</Link> names the file and row, or the document, that
            each record came from. The <Link to="/admin/audit">Audit trail</Link> says who changed
            what, and when.
          </>
        ),
      },
      {
        name: 'Its meaning',
        does: (
          <>
            The <Link to="/data/dictionary">Data dictionary</Link> says how each figure is worked
            out.
          </>
        ),
      },
    ],
  },
  {
    title: 'Working together',
    aside: 'With the people you invite',
    inOrder: false,
    steps: [
      {
        name: 'Who does what',
        does: (
          <>
            Everyone with access can open every record. A role decides what a person may change and
            approve: see <Link to="/team">Versions and team</Link>.
          </>
        ),
      },
      {
        name: 'A second look',
        does: (
          <>
            Whoever prepares a value or a package does not approve it: a reviewer does. An owner who
            works alone chooses <b>Take a second look</b> at the top of the page, and the audit
            trail says so.
          </>
        ),
      },
      {
        name: 'Saving',
        does: 'Every change is saved by itself. If two of you change things at the same time, both are kept where they fit together, and the portal names what it could not keep.',
      },
      {
        name: 'Going back',
        does: (
          <>
            The owner can bring back an earlier version. <b>Download a copy</b> keeps the whole book
            in a file of your own.
          </>
        ),
      },
    ],
  },
];

/** The guide of the private portal, for the people the owner invites. */
export default function GuidePage(): ReactNode {
  return (
    <>
      <PageHeader title="Guide" meta="What to do when, and where it is" />
      {PARTS.map(({ title, aside, inOrder, steps }) => {
        const List = inOrder ? 'ol' : 'ul';
        return (
          <Card key={title}>
            <SectionHeader aside={aside}>{title}</SectionHeader>
            <List
              className={`pb-start-list pb-guide${inOrder ? '' : ' pb-guide-loose'}`}
              aria-label={title}
            >
              {steps.map(({ name, does }) => (
                <li key={name}>
                  <span className="pb-start-name">{name}</span>
                  <span className="pb-start-gives">{does}</span>
                </li>
              ))}
            </List>
          </Card>
        );
      })}
    </>
  );
}
