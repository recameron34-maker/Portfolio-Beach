import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { EVERYTHING } from '@pb/contracts';
import { Card, PageHeader, SectionHeader } from '../components/ui.js';
import { MISSING } from '../lib/format.js';
import { PREFERENCES_LINK } from '../app/nav.js';
import { INVESTORS_LINK, RELATIONS_LINK } from './nav.js';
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
        does: (
          <>
            Under <b>To settle</b> stands what the file leaves open, in a few questions: a name
            written in two ways, an amount with the other sign, a word that is in no list. One
            answer holds for every row it is about. The portal does not guess. You can add what is
            ready first: the rest waits, and adding the same file again asks about it. Nothing is
            added twice.
          </>
        ),
      },
      {
        name: 'Add it to the book',
        does: (
          <>
            Choose <b>Add to the book</b>, or <b>Send for review</b>: the file then waits on the
            same page, under <b>Taken in before</b>, until somebody opens it and adds its rows. The
            next page says when your work is saved and the tab can be closed, and what to do next.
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
      {
        name: 'Put the logos in',
        does: (
          <>
            Add the file of logos you were given under <Link to="/data/logos">Logos</Link>, once.
            They then stand beside the names of your sponsors, funds and companies, also of those
            that come later. Where a match is likely and not certain, that page asks. The names are
            matched here in the portal, and none is sent anywhere. For a picture of your own, press{' '}
            <b>Add a logo</b> on the page of an investment or a sponsor; the page Logos takes many
            at once.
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
        name: 'What waits for you',
        does: (
          <>
            Open <Link to="/work">My work</Link> first: it lists what waits for you over the whole
            book, by day, and each line leads to the page where it is done. Add your own with{' '}
            <b>Add a task</b>, for yourself or for a colleague, about any record or none. What
            nobody has yet, or somebody had who left, stands under <b>Nobody&apos;s</b>.
          </>
        ),
      },
      {
        name: 'What is due',
        does: (
          <>
            <Link to="/schedule">Team schedule</Link> shows the days the book names, by week, by
            month or as a list, for one person or for everyone. <b>Calendar file</b> takes them
            along to your own calendar as they stand that day: a date that moves later does not move
            there.
          </>
        ),
      },
      {
        name: 'Who is where',
        does: (
          <>
            Meetings, trips and time away are yours to add there, with <b>Add to the schedule</b>:
            for one person, for several or for the whole team, once or every week. A schedule you
            keep in Excel comes over with <b>Paste from Excel</b>. Everybody you invited can be
            named from the start. Time away needs no reason, and whoever plans a meeting is told who
            is away that day.
          </>
        ),
      },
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
            Choose <b>New opportunity</b> in the <Link to="/pipeline">Pipeline</Link>, and say what
            comes next and by when an answer is due: the board, the work of its lead and the team
            schedule show both. The page of the deal says what you know from before about its
            manager and its company.
          </>
        ),
      },
      {
        name: 'Before the committee',
        does: (
          <>
            On the page of the deal somebody other than its lead says whether there is a conflict.
            While you work alone, the page offers you <b>Take a second look</b> to answer it
            yourself. The portal finds the same names elsewhere in the book, and among the
            restricted names you keep under <Link to="/data/records">Records</Link>. The paper is
            made there from what is on record: write the parts that need your judgement, then choose{' '}
            <b>Send to the committee</b>. What was sent is kept as it was.
          </>
        ),
      },
      {
        name: 'The decision',
        does: (
          <>
            One recorded decision is enough. If several of you decide together, name who votes under{' '}
            <Link to="/pipeline/decisions">Decisions</Link>: each then votes on the page of the
            deal. Every answer you gave is listed there with its reason.
          </>
        ),
      },
      {
        name: 'A deal that closes',
        does: (
          <>
            Its position is opened in each vehicle that takes part, and the page of the deal offers
            to add its payment and its first value.{' '}
            <Link to="/pipeline/closings">Closings by month</Link> says what still waits for
            somebody to confirm it.
          </>
        ),
      },
      {
        name: 'Deals you answered before',
        does: (
          <>
            Fill in the Deals sheet of the entry workbook, each with its outcome, and add it like
            any other file. <Link to="/analytics/offers">Offers</Link> then says what each manager
            offered you and how often you took it, and{' '}
            <Link to="/pipeline/coming-back">Coming back</Link> whose next fund is near.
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
            the book reads as if it had never come, and the right file goes in as a new one. While
            you work alone, the page offers you <b>Take a second look</b> to approve it yourself.
            The page of the file and the audit trail keep saying what happened.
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
            The day after a quarter ends, <Link to="/documents/expected">Expected documents</Link>{' '}
            lists what it waits for: you do not open it. Add the statements and reports as PDF as
            they come, and each line is marked as received, late or missing. Figures from a workbook
            answer the line of a report too, and then there is no document to open: file the report
            on the page of the investment, under Documents, with <b>Add a document</b>.{' '}
            <Link to="/portfolio/monitoring">Monitoring</Link> also shows whether the figures of an
            investment are approved.
          </>
        ),
      },
      {
        name: 'What is late',
        does: (
          <>
            <Link to="/documents/expected">Expected documents</Link> lists it by manager. Choose{' '}
            <b>Write a reminder</b>, copy the text or open it in your own mail program, and send it
            there: the portal sends nothing. Then choose <b>Record that you sent it</b>, so that
            your colleagues see it was asked for. Documents you had before you began this book stand
            there too, until you add them.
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
    title: 'Find it and take it with you',
    aside: 'On every page',
    inOrder: false,
    steps: [
      {
        name: 'Larger words',
        does: (
          <>
            <b>Text size</b> at the top of the page (on a phone, in the menu) makes the words and
            everything around them larger or smaller. It is kept in that browser alone, so each of
            you chooses your own.
          </>
        ),
      },
      {
        name: 'A page you like to look at',
        does: (
          <>
            <Link to={PREFERENCES_LINK.to}>{PREFERENCES_LINK.label}</Link>, at the foot of the menu,
            has three looks (navy and ivory, light, and a dark one for the evening), plain titles,
            closer rows, which cards <Link to="/">Home</Link> shows and in what order, and the page
            the portal opens on. Every change is there at once, for you alone: your colleagues keep
            theirs. <b>Back to the standard</b> undoes them all.
          </>
        ),
      },
      {
        name: 'Anything by its name',
        does: (
          <>
            Choose <b>Search</b> at the top of the page, or press / or Ctrl K, and type how the name
            begins: of a vehicle, an investment, a manager, a client, a deal, a person, a task. A
            document is found by the beginning of its text too, and a note by all it says.
          </>
        ),
      },
      {
        name: 'The same rows again',
        does: (
          <>
            The search, the filters and the order of a list stand in the address of its page, so a
            link shows a colleague the same rows. <b>Keep this view</b> gives them a name, for you
            or for the team, and the page can open on it. A viewer opens the views the team shares
            and keeps none.
          </>
        ),
      },
      {
        name: 'A list in Excel',
        does: (
          <>
            <b>Download</b>, over a list or under a table, gives every row under its filters with
            each figure in full. The first sheet says what the file is, of which day and who made
            it. The book keeps who took which list, so a download makes a saved version. What a
            viewer takes is not kept, because a viewer saves nothing.
          </>
        ),
      },
      {
        name: 'Your own models',
        does: (
          <>
            <b>{EVERYTHING.title}</b>, on the page{' '}
            <Link to="/data/dictionary">Data dictionary</Link>, is one file of every record and what
            the portal works out from it, as a workbook or for Power BI. {EVERYTHING.without} Its
            sheets and columns keep their names, so a model linked to one file works with the next.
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
        name: 'Another currency',
        does: (
          <>
            A record keeps the currency it was given in, and a file that names none is read in that
            of what each row is about. What adds up several vehicles is in US dollars, each amount
            at the exchange rate of its own day. The rates go on the sheet Exchange rates of the
            entry workbook, or one at a time under <Link to="/data/records">Records</Link>.{' '}
            <Link to="/data/missing">What is missing</Link> lists the days one is needed for, and
            until it is there the figure stays open.
          </>
        ),
      },
      {
        name: 'Its source',
        does: (
          <>
            <Link to="/data/records">Records</Link> names the file and row, the page of a document
            or the form that a record came from. What was made in the portal itself, such as a value
            from the valuation board or the position of a deal that closed, has no source there. The{' '}
            <Link to="/admin/audit">Audit trail</Link> says who did what, and when: narrow it by
            person, action, record and dates, and take it away as evidence.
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
            chooses <b>Invite</b>. The page then shows a message with a link, once: send it to that
            person alone. They open the link, scan the code it shows with an authenticator app and
            enter the six digits. They sign in with the link each time, so they keep the message.
            Access ends after 30 days unless the owner extends it there.
          </>
        ),
      },
      {
        name: 'A second look',
        does: (
          <>
            Whoever prepares a value on the board or a package, or asks to take something back, does
            not approve it, and whoever leads a deal does not say whether there is a conflict: a
            reviewer or the owner does. An owner who works alone chooses <b>Take a second look</b>{' '}
            at the top of the page (on a phone, in the menu), and the audit trail says so.
          </>
        ),
      },
      {
        name: 'Investor relations',
        does: (
          <>
            <Link to={RELATIONS_LINK.to}>Investor relations</Link> has what is due with the clients
            and prospects, and the way to the page of each: its people, meetings, requests, reports,
            special terms and dates.{' '}
            <Link to={INVESTORS_LINK.to}>Prompts and a blank workbook</Link> help that team to
            collect it from its own mail and files.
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
