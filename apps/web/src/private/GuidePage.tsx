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
        name: 'Say who you are',
        does: (
          <>
            The owner gives a name under <Link to="/team">Versions and team</Link>. The audit trail
            and the approvals show it, where they would only say Owner. The firm&apos;s logo is
            given there too, and stands at the top of every page.
          </>
        ),
      },
      {
        name: 'Add what you have',
        does: (
          <>
            Under <Link to="/data/add">Add files</Link>: the entry workbook once it is filled in,
            the workbooks your team keeps, and statements, notices and reports as PDF. You see what
            was read before anything is added.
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
            Choose <b>Add to the book</b>, or <b>Send for review</b>: the file then waits on the
            same page, under <b>Taken in before</b>, until somebody opens it and adds its rows.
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
            Set what <Link to="/analytics/performance">Performance</Link> shows for all investments,
            and what the page of each <Link to="/portfolio/vehicles">vehicle</Link> shows, beside
            your own totals. They are as of today; the chart NAV by quarter has the NAV at each
            quarter&apos;s end. Where they differ, <Link to="/data/records">Records</Link> says
            where each record came from.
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
            <Link to="/capital-activity">Capital activity</Link> shows what is due. For a call,
            check where to pay with the manager, on a phone number you already have, and pay the way
            you always do: the portal sends no money.
          </>
        ),
      },
      {
        name: 'Its payment',
        does: (
          <>
            Add your cash flow file, or choose <b>Record the payment</b> on the notice. Once its
            whole amount is on record the notice is shown as paid. Where the portal cannot tell
            which payment it was, the page of the notice asks.
          </>
        ),
      },
      {
        name: 'A new deal',
        does: (
          <>
            Choose <b>New opportunity</b> in the <Link to="/pipeline">Pipeline</Link>. When the deal
            closes, its position is opened in each vehicle that takes part, and the page of the deal
            offers to add its payment and its first value.
          </>
        ),
      },
      {
        name: 'A sale',
        does: (
          <>
            On the page of the investment choose <b>Edit</b> and give its exit date, then add the
            payment when it comes. Until then, for up to 90 days, its last value stands for what is
            still owed. After that its figures stay open until the payment is on record.
          </>
        ),
      },
      {
        name: 'A single record',
        does: (
          <>
            Add or correct it under <Link to="/data/records">Records</Link>, or on the page of the
            investment with <b>Edit</b>, <b>Add value</b>, <b>Add cash flow</b> and{' '}
            <b>Add quarter</b>.
          </>
        ),
      },
      {
        name: 'Something added by mistake',
        does: (
          <>
            Open the file under <b>Taken in before</b> and choose <b>Take this file back</b>, or
            open the record and choose <b>Take it back</b> beside the form it came from. You see
            what leaves the book, and what later work rests on it. Once somebody else approves it,
            the book reads as if it had never come, and the right file goes in as a new one. The
            page of the file and the audit trail keep saying what happened.
          </>
        ),
      },
      {
        name: 'The same one twice',
        does: (
          <>
            A sponsor, a fund, a company, a client or a person can be on record under two names. The
            line over the kinds of record under <Link to="/data/records">Records</Link> leads to{' '}
            <b>Entered twice</b>, which lists the ones whose names are alike. Look at both, choose
            the one that stays and <b>Ask to join them</b>. Once somebody else approves it,
            everything on record with the other one is with the one that stays, and either name
            finds it. Two that only sound alike: <b>They are two</b>, and the portal does not ask
            again.
          </>
        ),
      },
      {
        name: 'A paper that comes again',
        does: (
          <>
            Add a corrected statement, notice or report like the first one: you see what it changes
            before anything is added. Both papers are kept. The page of each shows what changed,
            figure by figure, and the earlier one says <b>Replaced by a later one</b>. A notice that
            is close to one on record is asked about: it corrects that one, or both count.
          </>
        ),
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
            <Link to="/documents/expected">Expected documents</Link>, then add the statements and
            reports as PDF as they come: the list there marks each as received, late or missing.{' '}
            <Link to="/portfolio/monitoring">Monitoring</Link> also shows whether the figures of an
            investment are approved. A workbook with the figures fills the quarter but does not
            bring the report in: file that on the page of the investment, under Documents, with{' '}
            <b>Add a document</b>.
          </>
        ),
      },
      {
        name: 'Values',
        does: (
          <>
            Add the quarter&apos;s values by file, or prepare them on the{' '}
            <Link to="/valuations">valuation board</Link>. A value from a file is Locked as soon as
            it is added; one prepared on the board is Locked after its two approvals. Reports read
            Locked values only.
          </>
        ),
      },
      {
        name: 'What changed',
        does: (
          <>
            The <Link to="/reporting">Weekly report</Link> lists the values that moved over the
            quarter. <Link to="/analytics/performance">Performance</Link> has the returns to date
            and the cash of each year, and{' '}
            <Link to="/analytics/value-creation">Value creation</Link> where our gain came from
            since entry.
          </>
        ),
      },
      {
        name: 'Client packages',
        does: (
          <>
            Under <Link to="/reporting/packages">Packages</Link>, <b>Start package</b> for a client
            and a quarter (choose gross figures: net ones have no file yet), then <b>Generate</b>:
            the figures are read and every check is run. <b>Submit</b> it, have it approved, then{' '}
            <b>Release</b> it. A figure that cannot be worked out fails a check, which says what is
            missing. The package goes no further until it is on record, or an approver accepts it
            with a reason.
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
        does: 'A figure is worked out for one day, today unless the page says otherwise, from the payments and the approved values dated up to that day. Most pages name the day at the top.',
      },
      {
        name: 'No guesses',
        does: `Where something is missing the page shows "${MISSING}" and says why, never a 0 or a guess. A NAV rests on the last approved value, and the page of the investment says of which day.`,
      },
      {
        name: 'Its source',
        does: (
          <>
            <Link to="/data/records">Records</Link> names the file and row, the page of a document
            or the form that a record came from. What was made in the portal itself, such as a value
            from the valuation board or the position of a deal that closed, has no source there. The{' '}
            <Link to="/admin/audit">Audit trail</Link> says who did what, and when.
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
        does: 'An editor adds files and records, and prepares values and packages. A reviewer approves what others prepared. A viewer reads the portfolio, its values and its payments, and is not shown Records, the clients, their packages or the audit trail. The owner may do all of it. The whole book is opened in the browser of each of them, so invite only people who may see all of it.',
      },
      {
        name: 'Inviting somebody',
        does: (
          <>
            Under <Link to="/team">Versions and team</Link> the owner gives a name and a role and
            chooses <b>Invite</b>. The page then shows an address and a code, once: pass both on.
            Each person pairs an authenticator app of their own. Access ends after 30 days unless
            the owner extends it there.
          </>
        ),
      },
      {
        name: 'A second look',
        does: (
          <>
            Whoever prepares a value on the board or a package, or asks to take something back, does
            not approve it: a reviewer or the owner does. An owner who works alone chooses{' '}
            <b>Take a second look</b> at the top of the page (on a phone, in the menu), and the
            audit trail says so.
          </>
        ),
      },
      {
        name: 'Saving',
        does: 'Every change is saved by itself. While the top of the page says Not connected or Not saved, keep the tab open. If two of you change things at the same time, both are kept where they fit together, and the portal names what it could not keep.',
      },
      {
        name: 'Going back',
        does: (
          <>
            The owner can bring back an earlier version. <b>Download a copy</b>, under{' '}
            <Link to="/team">Versions and team</Link>, keeps every record with its history in a file
            of your own. The documents are not in it.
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
