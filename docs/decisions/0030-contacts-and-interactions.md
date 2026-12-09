# 0030: Contacts and interactions (the record and mail capture)

- **Status:** Accepted for the prototype. Issue 41 built the record and the capture service; the routes, the pages and the preview follow in the same issue.
- **Date:** 2026-12-09
- **Deciders:** the build, under the owner's standing instruction of 2026-11-18 (decide, record, build). Design note: `docs/handoff/spec-relationships.md`.

## Context

Module M6 of `docs/04` asks for sponsor contacts and a timeline of interactions captured from mail with no data entry. Rule 4 (SEC-6.4, SEC-11.4) forbids a raw message body in the database or a log, SEC-13.1 limits capture to people who opted in, and decision 0028 gives the prototype a delegated, signed-in mail source only. The prototype reads a synthetic mailbox through the mock mail adapter.

## Decisions

1. **Four tables in schema `rel`:** `contact`, `capture_optin`, `interaction`, `interaction_attendee`. Reason: `docs/03` names the first, third and fourth; the opt-in needs a row the database can check. Set aside: an opt-in flag on the user, which a policy cannot scope to mail and calendar separately.
2. **One sponsor per interaction, and attendees carry the sponsor too.** Reason: the information wall is then one column and one composite key, checked by the database. Set aside: a link table to several sponsors, where one walled sponsor would have to hide a row others may read. A message naming contacts of several sponsors is skipped.
3. **A captured interaction never changes, except to be removed once.** A trigger refuses any other update, and there is no delete grant. Removal clears the summary and the subject hash and keeps the message id. Reason: SEC-13.2 (a person can take a capture back) without the next run capturing it again. Set aside: a delete, which loses the reason the message must stay out.
4. **What is stored:** the sponsor, the type, the time, a hash of the normalized subject, the attendees, the summary, and the prompt and model that wrote it. Never the subject, the body or an address outside `rel.contact`. Reason: rule 4.
5. **Redaction runs before the model, and the model's answer is checked before it is stored** (length, no dash, no identifier pattern). A refused or failed summary stores nothing for that message. Reason: SEC-8.7, and never a half record.
6. **A skipped message leaves no row.** Skipped: internal only, automated sender, no known contact, several sponsors, marked privileged or personal, already captured. Reason: minimization. Cost: it is read again on the next run inside the lookback window.
7. **A message that names a walled deal or company is not captured, and is counted with the excluded.** Reason: fail closed, and the count must not confirm that a wall exists. Set aside: capturing it behind the wall, which would summarize walled content through a person outside the wall.
8. **Capture never creates a contact, and a colleague is named as an attendee only if that colleague opted in.** Reason: SEC-13.1.
9. **Readers:** deal team, approvers, operations, the auditor and the service. Viewers, investor relations and the platform administrator read nothing. Reason: least privilege; a contact is personal data with no client reporting use.
10. **No new switch.** Capture stands behind the existing `adapter.mail` switch, which is off until turned on. Settings (lookback days, automated sender prefixes, exclusion markers) live in `config/definitions.json` under `relationships`. Reason: rules 7 and 9.
11. **The prototype summarizer answers a recorded summary by message key and never reads the body.** Reason: decision 0012's pattern; no instruction inside a message can move it. The injection scenario in the mailbox proves it.
12. **No workflow machine.** An interaction has no states beyond present and removed, and the trigger of decision 3 is the whole rule. Reason: `docs/18` holds workflows, and this is not one.
13. **Production refuses the mock mail adapter** through the existing production guard; nothing new was added, and a test now names the rule for mail.

## Not decided here

A real mail adapter, calendar capture and any app-level permission. Each needs its own decision record before it is built (rule 3).
