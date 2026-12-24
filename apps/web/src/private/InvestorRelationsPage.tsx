import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { Link } from '@tanstack/react-router';
import { WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import { Card, PageHeader, SectionHeader } from '../components/ui.js';
import { downloadBytes, downloadStartedWords } from '../lib/download.js';
import { CLIENT_PROMPTS } from './investor-relations.js';
import type { ClientPrompt } from './investor-relations.js';
import { CLIENT_WORKBOOK_NAME, clientWorkbook, STAYS_OUT } from './investor-workbook.js';
import { Said } from './team-parts.js';
import type { Outcome } from './team-parts.js';
import '../pages/book/book.css';
import './private.css';

const STEPS: readonly { name: string; does: ReactNode }[] = [
  {
    name: 'Use the assistant your firm approved',
    does: 'Signed in with your work account, so that it searches your own mail, calendar and files. In Microsoft 365 Copilot choose Work. If it only reads files you attach, attach the mails and documents.',
  },
  {
    name: 'Run prompt 1 once',
    does: 'It lists your clients and the people there. Correct that list first: every other prompt uses its names.',
  },
  {
    name: 'Run prompts 2 and 3 for each client',
    does: 'Each time in a new chat. Start with a year. If the answer looks thin, ask again quarter by quarter: the assistant does not read every mail in a long period.',
  },
  {
    name: 'Run prompt 4 once',
    does: 'With the questionnaires you have sent. It collects the answers your firm has approved.',
  },
  {
    name: 'Check, then paste',
    does: 'Open three or four of the sources in every table, and every amount, date and Signed. Then paste the table into the sheet of the same name, from row 3, values only.',
  },
  {
    name: 'Add the workbook',
    does: (
      <>
        Under <Link to="/data/add">Add files</Link>. Today the portal takes the client commitments
        from it. It names the other sheets and leaves them out, so keep the workbook: they are read
        once the pages for them are here.
      </>
    ),
  },
  {
    name: 'Run prompt 5 every week or two',
    does: 'It lists only what is new.',
  },
];

function Prompt({ prompt, number }: { prompt: ClientPrompt; number: number }): ReactNode {
  const [copied, setCopied] = useState(false);
  const [said, say] = useState<Outcome | null>(null);
  const { title, when, text } = prompt;
  return (
    <section data-testid="client-prompt" className="pb-client-prompt">
      <h3>{title}</h3>
      <p>{`Prompt ${number}. ${when}.`}</p>
      <Button
        size="small"
        onClick={() => {
          void navigator.clipboard.writeText(text).then(
            () => {
              say(null);
              setCopied(true);
            },
            () => {
              say({
                tone: 'bad',
                text: 'The browser did not copy it. Select the prompt and copy it yourself.',
              });
            },
          );
        }}
      >
        {copied ? 'Copied' : 'Copy the prompt'}
      </Button>
      <Said said={said} />
      <details>
        <summary>Read it</summary>
        <p className="pb-client-text">{text}</p>
      </details>
    </section>
  );
}

/** How investor relations brings what it knows of its clients: prompts to paste, and the workbook. */
export default function InvestorRelationsPage(): ReactNode {
  const [said, say] = useState<Outcome | null>(null);
  return (
    <>
      <PageHeader
        title="Investor relations"
        meta="Collect client details from your own mail and files"
      />
      <Card>
        <SectionHeader aside="In this order">What to do</SectionHeader>
        <Button
          appearance="primary"
          onClick={() => {
            downloadBytes(CLIENT_WORKBOOK_NAME, clientWorkbook(), WORKBOOK_MEDIA_TYPE);
            say({ tone: 'good', text: `${downloadStartedWords(CLIENT_WORKBOOK_NAME)}.` });
          }}
        >
          Download the blank workbook
        </Button>
        <Said said={said} />
        <ol className="pb-start-list pb-guide" aria-label="What to do">
          {STEPS.map(({ name, does }) => (
            <li key={name}>
              <span className="pb-start-name">{name}</span>
              <span className="pb-start-gives">{does}</span>
            </li>
          ))}
        </ol>
      </Card>
      <Card>
        <SectionHeader aside="Copy one whole, and replace what stands in square brackets">
          The prompts
        </SectionHeader>
        {CLIENT_PROMPTS.map((prompt, at) => (
          <Prompt key={prompt.title} prompt={prompt} number={at + 1} />
        ))}
      </Card>
      <Card>
        <SectionHeader aside="Not in the answers, not in the workbook">
          What never goes in
        </SectionHeader>
        <ul className="pb-client-rules">
          {STAYS_OUT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>
          The original mails stay where they are. This record does not replace them, and does not
          replace what compliance asks you to keep.
        </p>
      </Card>
    </>
  );
}
