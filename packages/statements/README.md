# @pb/statements

Reads the papers a private equity investor receives, by labels and rules and no AI model (decision 0041, D10): capital account statements, capital call notices, distribution notices, and quarterly reports on a company or a fund. Each figure comes back with its page, the words it was read from, and whether it is sure. What the paper does not say, or does not say clearly, is a gap with the reason. A person checks every figure before it reaches the record (rule 5).

Pure TypeScript: no clock, no file, no network, so the same code answers in the API, in a test and in the browser. It is listed with the domain packages in the lint config.

## How to use it

```ts
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node'; // in the browser: see the README of @pb/pdf
import { papersIn, paperOfPdf, readPaper } from '@pb/statements';

const file = paperOfPdf(await readPdf(bytes, { inflate: nodeInflate }));
const readings = papersIn(file).map((paper) => readPaper(paper));
```

- `paperOfPdf(pdf)` and `paperOfGrid(grid)` make a `Paper`: lines of cells in reading order with where each stands. A sheet of a workbook is a paper of one page.
- `readPaper(paper, { as? })` answers a `PaperReading`: the kind and the words that decided it, the fund, the investor, the manager and the company, the currency, a `ReadFigure` for each figure the kind is read for, the checks, the notes and the holdings. `as` reads the paper as the kind a person names, which is how the second half of a notice that sets a payment off against a call is read.
- `papersIn(paper)` gives each paper of a file that holds several: a statement for each of our vehicles, the notices of a year, a report with our own statement behind it. A page that has the title of a statement or a notice and figures of its own begins a new paper when it names another investor, fund or day than the page before; a name with no label beside it counts only where the balance or the amount is another too. `readPaper` on the whole file reads its first paper and says in a note what else is there.
- `PAPER_KINDS` is the one list of the figures of each kind, with the words a person sees and the field of the record each one fills. The page, the record and the reader all go by it. For the two kinds that `config/extraction_schema.json` knows, the keys are the schema's, and a test holds them together.

### A figure

| Field    | What it holds                                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `value`  | As printed, in plain digits: money in the unit of the paper, a percentage as a share of one, a date as year, month and day. Null is a gap |
| `unit`   | `USD`, `USD_K`, `USD_M`, `USD_B`, `PCT`, `COUNT` or `DATE`. Null for money in another currency or in none the paper names, for a multiple and for a name |
| `amount` | Money in whole units of the paper's own currency, whatever that is                                                               |
| `page`   | From 1                                                                                                                           |
| `quote`  | The words on that page, exactly as its text has them, at most 150 characters                                                     |
| `sure`   | The label, the column and the unit are known, nothing on the paper says otherwise, and the sums that cover the figure come out   |
| `why`    | Why it is a gap, or why it is not sure                                                                                           |

### In the place of the recorded answers

`labelExtractor(papers, schema?)` is an `ExtractFn` for the two extraction prompts that exist. The function is synchronous, so read the file first and keep the reading by the content hash of the document:

```ts
client.register('quarterly_extraction', labelExtractor(readingOf, 'quarterly_financials'));
client.register('capital_account_extraction', labelExtractor(readingOf, 'capital_account_statement'));
```

A document nobody read is an `AiError` with the code `no_fixture`, as for the recorded answers. A paper of another kind than the schema asks for is answered with gaps. The confidence is 0.95 for a sure figure, 0.5 for one that is not and 0 for a gap, so what is not sure is flagged on the review page. Money that is not in US dollars has no unit in those schemas, so it is a gap that keeps its page and its words; `amount` still has it. Notices and fund reports have no schema: read them with `readPaper`.

## How it decides

**It never guesses.** Two figures that could both be the answer and differ: the first is given, not sure, and the other is quoted. None: a gap.

- **Labels.** `vocabulary.ts` is the written list of the ways each line is named. Two lines never share a name there, and words that people use in two ways ("Commitment balance") are left out on purpose.
- **Columns.** The heading over a figure says its time (this quarter, the year, since inception, the quarter before) and whose it is. The figure in the right column is taken wherever that column stands.
- **Whose.** Beside the whole fund's figure ours is told by its heading, our name, our percentage, our commitment, or a line that says so. The whole fund's figure is never answered as ours. A statement that has only the fund's balances is answered with them and our share of the fund together (`investor_share_pct`), which is how the record takes them; without that share they are gaps. An amount that nothing calls ours is not sure where another line is exactly our share of it, or where it calls itself a total and the paper gives our share.
- **Unit and currency** come from the paper, a table or a column. A paper that never names its unit and would be impossibly small or large is answered and not sure. An amount printed with its own unit ("$25.0 million") says nothing of the amounts beside it.
- **Signs.** `(1,234)` and `1,234-` are below nought. A fee or a distribution printed that way is the same amount as one printed without, and the sum it stands in proves it. Where neither a name nor a sum says why an amount of a notice is below nought, it is not sure.
- **Which way the money goes** (`ways.ts`). The name of an amount may say it: "Amount payable to you", or "Called / (distributed)" with a figure in brackets. A call whose money comes back to us is a gap with those words, never a call, and the same holds for a payment that is asked of us.
- **Checks.** The opening balance, contributions, distributions and gain against the closing balance; the commitment less what was paid in against what is left; our percentage against our balance and the whole fund's; DPI and RVPI against TVPI, and each against its amounts; the parts of a notice against its amount, and its two days in order; debt less cash against net debt, enterprise value less net debt against equity, and a printed margin against revenue and EBITDA. When one does not come out it says by how much, and its figures are not sure.
- **Bank details** are never answered, quoted or put in a note. A note says that the paper has them.
- **A schedule of investments** is given as rows only when they add up to its printed total. Otherwise a note says that it was seen and not read.
- **Scans.** A page with no text is named in a note. A page whose words were recognized by a machine is read, and nothing on it is sure.
- **Pages printed sideways** are read upright. Text that runs another way than its page (a stamp, a note up the margin) is no part of the rows it crosses.

## What it does not do

- It does not link a name to a record, and it writes nothing.
- A PDF that is encrypted is refused by `@pb/pdf`, also when it opens without a password. Printing it to a new PDF helps.
- A name at the head of a paper with no word that says whose it is, is given and not sure.
- An account in classes or series is answered by its total, and is not sure where the paper has none. Two accounts by name are never added.
- A company's sales and earnings are asked for over twelve months. A quarter's figure is a gap that says so.
- Several reports in one file are read as one: only statements and notices are parted.
- Figures that touch are parted where a currency sign, a bracket, a percent sign or an `x` stands
  between them. Without one they are a gap, and so are figures followed by `CR` or `DR`.
- On a page of cards the names may stand over their figures or under them. Where nothing tells
  which, the figure is not sure and the reason gives both names.

## Layout

| Files | Cover |
| ----- | ----- |
| `paper.ts` | Runs into cells: gaps, columns, footnote marks, text drawn twice |
| `lines.ts`, `comments.ts`, `charts.ts`, `strays.ts` | What is a figure, a label, running text, a remark or the numbers of a chart |
| `tables.ts`, `cards.ts`, `headings.ts`, `labels.ts`, `words.ts`, `vocabulary.ts` | Tables, cards, the headings over their columns, and the names of their rows |
| `amounts.ts`, `scale.ts`, `dates.ts`, `dated.ts`, `period.ts`, `days.ts` | Amounts, units, currencies and days |
| `facts.ts`, `parts.ts`, `whose.ts`, `strips.ts`, `sheet.ts` | Each figure with its label, time, unit and owner |
| `account.ts`, `balances.ts`, `commitment.ts`, `returns.ts`, `roll.ts` | Statements |
| `notice.ts`, `notice-*.ts`, `stated.ts`, `prose.ts` | Notices, in tables and in sentences |
| `report.ts`, `holdings.ts` | Reports on a company or a fund |
| `kind.ts`, `file.ts`, `names.ts`, `bank.ts`, `quotes.ts` | What the paper is, the papers of a file, its names, what is never quoted |
| `answers.ts`, `draft.ts`, `say.ts`, `reading.ts`, `read.ts` | Choosing between figures, doubt, words, the reading |
| `figures.ts`, `extractor.ts`, `groups.ts` | The list of figures, the reader behind the two prompts, a small helper |

## Tests

Every paper in `src/test` is made up and drawn with the writer of `@pb/pdf`: 22 statements, 18 notices and 14 reports in different administrators' manners, a scan and a letter among them. Each test asserts the whole reading: every figure, page, quote, check and note. `synthetic.test.ts` reads every statement, notice and report that `tools/synthetic` makes and compares it with what was recorded.

```bash
pnpm vitest run --project statements
pnpm --filter @pb/statements build
```
