# Decision Records
One file per decision: `NNNN-short-title.md`, using `0000-template.md`.
Required for: stack and engine choices, new permissions, new external services, new tables outside docs/03, security exceptions, workflow changes, agent autonomy changes.
Status values: Proposed, Accepted, Superseded (link the replacement).
- 0006: Read-mostly preview screens built ahead of their phase
- 0007: Derived UI tokens and the Horizon Line design system
- 0008: Shared read models for the aggregate views, and the plan-driven preview engine
- 0009: The intake framework and the validation library (accounting import)
- 0010: The three remaining Phase 1 intakes, company aliases and the data exceptions queue
- 0011: A dependency-free XLSX reader and writer (`packages/xlsx`)
- 0012: Phase 2 plan: the document hub, AI extraction and the monitoring board
- 0013: Phase 3 plan: the controls (valuation workflow, capital activity and wires, change requests, closing and legal terms)
- 0014: Value creation and entry metric analytics
- 0015: A public website for the prototype, and how it is published
- 0016: Security checks on a private repository (free equivalents of code scanning and dependency review)
- 0017: The co-investment map (a drawn, animated world with company head offices)
- 0018: Deal fit measures and the radar chart (seven draft measures, worked out from recorded figures)
- 0019: Microsoft 365 integration: sign-in, Copilot Studio agents, Power Apps (accepted in part by 0028, which answers its four questions)
- 0022: Deal performance against the sponsor's underwritten base case (a draft for the owner to change)
- 0023: Valuation suggestions from capital account statements and sponsor reports (a draft for the owner to change)
- 0024: The Reporting, Packages pages (the release gate in the web app and the static preview)
- 0026: The ledger look (one designed visual language, with motion; supersedes the scene and serif title of 0007 and the map palette of 0017; its three-bar mark and its sign-in without a picture are superseded by 0029, and its palette and its "no serif" by 0036)
- 0027: Outside credit funds first, direct loans second (a commitment to a credit fund is a fund commitment; our account and the fund as its manager reports it; 28 decisions)
- 0028: Easy to install, easy to connect to Microsoft and to other servers (one registry of connections, sign-in with Microsoft, installation as code; 29 decisions; accepts 0019 in part)
- 0029: The marks of record in the app (the stamp, the locked seal, the postmark, the fund stamps and the sign-in picture, drawn from the data they stand for; supersedes the three-bar mark and the sign-in without a picture of 0026)
- 0030: The website follows the marks (the site takes the stamp, read from the web app's tab icon and never drawn again, with its brochures and its recordings' title card; all its media made again; then a calmer page, which issue 33's second pull request completes; its "no serif", the colours of its bands and the recordings' flat title card are superseded by 0036)
- 0031: The files a report package becomes, and the rest of Phase 4 (deterministic TypeScript writers, templates as config, a file made once at approval and kept; 34 decisions; amends 0011, closes the open items of 0024)
- 0032: Contacts and interactions (four `rel` tables, one sponsor per interaction, capture from the mock mailbox with redaction, no raw body stored or logged; 13 decisions)
- 0033: Pipeline finish (the fund-fit flag from the fit scores with floors in config, the pass log searched through the list route, each condition of an IC approval an open diligence task once only; and pacing targets: commitments by vintage against a plan and shares of held NAV against target ranges from `config/pacing.json`, actuals only, no forecast; 23 decisions)
- 0034: Real data: two prepared ways in (a read-only page that shows one approved table or workbook under the reader's own sign-in and keeps nothing, or the install of decision 0028 with its book load and importer rule; accepted on 2026-12-16 for the recommended order, the read-only page first, inside the main app, as step one of the install; slices A7 and A9 wait on the owner's word and every rule text in it is still a proposal; slices A1, A2, A3x and A3 are built)
- 0035: Securities held in a company, and their rights (classes with dated versions of their terms, itemized rights, capitalization tables, capital events and holdings; accrual, PIK in shares, conversion, anti-dilution, the waterfall at a company value, the payoff curve and the implied value at the mark; 32 decisions; accepted by its slice S1 with eight amendments to the rules, each with its reason; specification `docs/handoff/spec-security-terms.md`; since 2026-12-22 the book is the way in and decision 0041, D21 says what is built)
- 0036: The brand's colours and type (the app and the website on the brand's limestone, lake navy, lake blue and brass, with the display face only where the brand speaks: the name, the sign-in greeting and the website's titles; the ledger look's structure stands; supersedes the palette and "no serif" of 0026, the website's palette, "no serif" and the recordings' flat title card of 0030, and the mixed marker's colour of 0017; built in two pull requests, the colours and the type, then the covers (the stamp's standard drawing and the postmark as static files, the recordings' cover and the brochures' covers) with every screenshot, brochure and recording made again)
- 0040: The rest of the front office (Phase 5: diligence templates by fund strategy, task comments and computed reminders, background checks through a stand-in provider with results in a new `restricted_personal` class, IC memo, prescreen and DDQ drafts from the prompt registry, the capture routes with summaries withheld behind walls, relationship scores, cooling and warm paths worked out at read, coverage, advisory seats, the annual meeting calendar and notes, the track record from `mon.fund_report`, the LP ownership exception and the weekly pack as a live section of the weekly report; 32 decisions; Accepted under the instruction to decide, written on a stand-in model and waiting for the builder model's review after 2026-12-23; specification `docs/handoff/spec-front-office.md`)
- 0041: The full portal on the owner's own files (the main app's API and its database run in the reader's browser, the book is kept in the private store of the website, one way to write a record from a file or a form, the team's own workbooks and PDFs read by written rules with no AI model; replaces the fixed-template rule of 0034 for this one source)
- 0042: A value and its cash on one date (the latest Locked mark brought to the day by the cash since, and the IRR ending at the date that mark is counted from, on every page, in the reports and in the packages; a mark given for the first payment; the two watchlist flags; 9 decisions)
- 0043: An easy first sign-in that stays safe (the owner's own password starts an empty portal and never opens it without the six digits; a code to scan; an invitation is a link; guesses counted by address; what a stranger can and cannot do; 8 decisions)
