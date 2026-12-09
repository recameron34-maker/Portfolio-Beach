# Contacts and interactions (docs/04 M6, part 1 of 2): the record and the capture

Issue 41. This note is the design the two relationship slices build to. Part 1 (this branch's
commits named "db", "synthetic" and "api") builds the record and the capture service. Part 2
builds the contract routes, the Sponsors page section, the deal's Sponsor tab and the preview.

## 1. Scope

Built:
- The contacts of a sponsor (`rel.contact`): fictional people, one sponsor each.
- Interactions (`rel.interaction`, `rel.interaction_attendee`) captured from the MOCK mail
  adapter's fixtures only (`packages/adapters/src/mail/mock.ts`, docs/14 section 5).
- One summary per interaction, from the mock model through the prompt registry (prompt
  `interaction_summary`, docs/07 section 5).
- Dedupe: one interaction per message, whoever captures it and however often.
- The person's opt-in (`rel.capture_optin`), and removal of an item the person captured.

Not built: the relationship score, warm paths and cooling alerts (no rule in docs/08 yet), the
Outlook add-in, calendar capture, capture while signed out, any Graph adapter, any application
permission, any stored token or subscription, and automatic creation of a contact from an
unknown address.

## 2. Tables (migration `relationships`)

Every column below is classified `confidential_personal` (docs/05 section 2: contact names and
addresses, mail metadata and summaries, employee activity) except the keys and standard columns,
which are internal metadata, and `rel.interaction.prompt_id`, `prompt_version` and `model_id`
(internal). Retention: contacts follow books and records; interactions, attendees and opt-ins are
`operational_2y`, a default Compliance confirms before any real mailbox is connected (SEC-6.5).

| Table | Columns |
|---|---|
| `rel.contact` | `sponsor_id` (core.sponsor), `full_name`, `email` (unique, lowercased), `title` |
| `rel.capture_optin` | `user_id` (unique, core.app_user), `scopes` (text[], a subset of mail and calendar), `opted_in_at` |
| `rel.interaction` | `sponsor_id`, `type` (email, meeting, call, event), `occurred_at`, `subject_hash` (SHA-256 of the normalized subject, never the subject), `ai_summary` (1000 characters at most), `captured_by`, `source_message_id` (unique), `prompt_id`, `prompt_version`, `model_id`, `removed_at` |
| `rel.interaction_attendee` | `interaction_id`, `sponsor_id`, and exactly one of `contact_id` and `user_id` |

There is no column for a body, a subject, a sender line or a recipient line, and no workflow
state: nothing here moves through a machine of docs/18.

## 3. Who reads and writes

Enforced by row-level security, and again by the API in part 2 (SEC-5.1).

| | Reads | Writes |
|---|---|---|
| Contact | deal team, approver, operations, auditor, the system actor | deal team, operations, the system actor |
| Interaction and attendees | the same five | the person capturing (deal team, approver, operations), who is always `captured_by`; that person alone removes it |
| Opt-in | the person, the auditor, the system actor | the person (deal team, approver, operations) |

A viewer, investor relations and a platform admin read none of it: personal data is role-gated
(docs/05 section 2) and configuration rights grant no data (SEC-5.4).

Walls (SEC-5.3). A sponsor can itself be walled (`core.walled_record`, entity `sponsor`): its
contacts, its interactions and their attendees are then read only inside that wall. docs/05 does
not say a contact follows the wall of a deal, and it does not: a contact belongs to the sponsor.
A summary could still give a walled deal away, so capture refuses any message whose subject or
body names a walled deal or the company of a walled position of that sponsor: nothing is stored
and the answer counts it under the same reason as every other excluded message, so the count
does not confirm the wall. A walled sponsor is kept the same way: a message with a participant
who is a contact the person cannot see, or one that names a walled sponsor or one of its people
under another sponsor, is excluded (decision 0032, point 7). No client data is read, so client
entitlement does not arise.

## 4. Rules that hold

1. Rule 4, SEC-6.4, SEC-11.4: a raw body is never written to the database or a log. Only
   metadata and the summary are stored. The body and the subject live in memory for one capture
   run. Log lines carry ids, counts, the prompt id and version, token counts and redaction
   counts. Two scan tests prove it: one over every row of every business table, one over every
   log line of a run.
2. Rule 4, SEC-8.7: redaction (`redact` of `@pb/ai`) runs on the subject and the body before the
   model input is built. A summary that itself carries an address or a bank detail is refused.
3. SEC-8.3: the message is passed as delimited data; the prompt offers no tools.
4. SEC-13.1: capture is opt-in per person. Without an opt-in row the adapter is not called. Only
   messages with a known contact are in scope. Internal-only mail, automated senders, privileged
   or personal markers (config) and anything the model answers `SKIP` to are excluded before or
   at the call, and leave no row. A colleague is named as an attendee only when that colleague
   has opted in too.
5. SEC-13.2: the person sees what was captured from the person's mailbox and removes an item.
   Removal blanks the summary and the subject hash, deletes the attendees and keeps the message
   id, so the same message is never captured again.
6. Rule 3 and decision 0028 D28: delegated only, and only while the person is signed in. Capture
   is a request the signed-in person makes for the person's own mailbox. No token is stored, no
   subscription exists, no background job runs.
7. Rule 13: the mail fixtures are a mock adapter (`mail.fixtures`, kind `mock`). The production
   guard refuses to start with it, and a test says so by name.
8. The kill switch `adapter.mail` (off by default) stops capture, and the model call with it.

## 5. Decisions

- An interaction belongs to one sponsor. Reason: the wall rule is then one column and one
  foreign key. A message with contacts of several sponsors is not captured in this version.
- Attendees carry `sponsor_id` with two composite foreign keys. Reason: the database, not code,
  refuses an attendee from another sponsor.
- A message that names a walled deal is not captured. Reason: fail closed. Set aside: linking
  the interaction to the deal and reading it inside the wall, which needs deal links first.
- A skipped message leaves no row. Reason: minimization. Cost: it is read again on the next run.
- A failed or refused summary stores nothing for that message. Reason: never a half record.
- A summary that repeats its message (a whole sentence, or a run of its words; limits in config)
  is refused whatever the model answered. Reason: rule 4 must not rest on the model.
- `source_message_id` is the adapter's id as given, and the port requires that id to be the same
  in every mailbox that holds the message. Reason: docs/03, and removal needs it.
- Capture never creates a contact. Reason: SEC-13.1 limits scope to known sponsor contacts.
- The prototype summarizer answers a recorded summary by message key and never reads the body.
  Reason: decision 0012's pattern, so no instruction inside a message can move it.
- The seed holds a captured history (interactions) and a mailbox of new messages (fixtures).
  Reason: the timeline is full on first sight and a capture run still has work to show.
- Settings live in `config/definitions.json` under `relationships` (lookback days, automated
  sender prefixes, exclusion markers). Reason: rule 9.

## 6. Slices

1. db: the migration, typed schema, classification, access matrix rows, docs/03, this note.
2. synthetic: contacts, opt-ins, interactions and the mailbox fixtures; the seed loader; the
   prompt and the prototype summarizer.
3. api: the capture service (opt in, opt out, capture, remove) with the rule tests; the decision
   record (`docs/decisions`, "contacts and interactions").
4. Part 2: contract routes, API controller, Sponsors page section, Sponsor tab, preview routes.

## 7. Part 2 as built: the read side and the pages

Routes (`packages/contracts`, tag `relationships`; `apps/api/src/relationships/relationships.*`):

| Route | Answers |
|---|---|
| `GET /api/v1/sponsors/{id}/contacts` | The contacts by name, each with the count and the latest date of its interactions |
| `GET /api/v1/sponsors/{id}/interactions` | The interactions newest first, paged on (occurred at, id): type, date, the draft summary, the contacts and the colleagues on it, and whose mailbox it came from |

Both are read by the deal team, approvers, operations and the auditor; every other role is
answered 403 (section 3, SEC-5.4). A sponsor behind a wall, an unknown id and a malformed id are
the same 404 (SEC-5.3). The subject hash, the message id and the lineage columns never leave the
API; a removed interaction is in no list and no counter. The reads are not audited: the data is
confidential, not Restricted (SEC-11.1), and the open of the sponsor already is.

Pages: `apps/web/src/pages/sponsors/Relationships.tsx` shows both lists in full on the Sponsors
page and in brief (contacts, the latest three interactions) on the deal's Sponsor tab. Each
summary carries the "AI draft" mark of docs/06. A role answered 403 is told once who reads the
data. What M6 still owes (the score, warm paths, cooling alerts, coverage) is one line under the
lists. The preview records both routes for every user (`apps/web/scripts/preview-plan.mjs`), so
each credential replays the API's own 200, 403 or 404.

Decisions of part 2:
- No command route in this slice: capture, the opt-in and removal stay service methods with
  their own tests. Reason: the preview answers a command only through code it shares with the
  API, and the capture rules live in the API service; a button that the preview could not answer
  the same way would break that rule. Next: move the rules of `capture` that need no database
  into a shared module, then add `POST /relationships/capture`, the opt-in routes and the
  removal, and simulate them in `apps/web/src/preview/routes`.
- Two lists, not one combined read. Reason: the timeline pages, the contacts do not.
- The counters are counted on read, not stored. Reason: one source, and removal needs no upkeep.
- The email address shows on the Sponsors page and not on a deal. Reason: the deal tab is a
  brief; the address is one click away for the same readers.
