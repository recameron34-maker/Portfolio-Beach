# 05: Portfolio Beach Security Requirements

Portfolio Beach holds some of the most sensitive data at the firm:
- **material non-public information (MNPI)** from sponsors, received under LPA and side letter confidentiality
- valuations and client commitments
- LP positions
- wire instructions
- summaries of internal and external communications

This document sets the security bar. It is written to the standard that the leading private-markets software vendors advertise to institutional LPs, so the application can stand up to IT and InfoSec review, internal audit, external audit, and prospective LP operational due diligence (ODD).

Every requirement has an ID (SEC-x.y). Claude Code (Fable) must cite the IDs it satisfies in each pull request. "Must" is mandatory before go-live. "Should" is expected unless a decision record explains otherwise.

---

## 1. Security objectives
1. **Confidentiality:** only authorized firm staff see data, and only the data their role and entitlements allow.
2. **Integrity:** numbers that reach clients, auditors or the accounting system are correct, traceable to their source, and cannot change silently.
3. **Availability:** the app is available during quarter-end and reporting windows. Recovery after an incident is fast and tested.
4. **Accountability:** every change and every sensitive read can be tied to a person, a time and a reason.
5. **Containment:** data never leaves the firm's Microsoft tenant and Azure subscription, except to approved AI endpoints under approved terms.

## 2. Data classification (SEC-2)
| Class | Examples in Portfolio Beach | Handling |
|---|---|---|
| **Restricted: MNPI / client** | Sponsor financials and quarterly reports, valuations, NAV, IRR/MOIC by deal, LP commitments, client positions, side letter terms, IC decisions, pipeline deals under NDA, restricted names | Encrypted, role- and entitlement-gated, audited reads, never in logs, AI only via approved endpoint |
| **Restricted: payment** | Wire instructions, bank details, trade tickets | Field-level encryption, Ops-only full view, dual control (section 12) |
| **Confidential: personal** | Contact names, emails, phones; email metadata and AI summaries; employee activity; that a background check was made and its outcome word (never what it found: no table holds it, decision 0041 D33) | Minimize, role-gated, retention limits, privacy notice to staff |
| **Internal** | Taxonomies, config, templates, approved statistics | Standard access |
| **Public** | Brand assets, published disclosures | No restriction |

- SEC-2.1 (must): every table and column has a classification in `packages/db` metadata. CI fails on an unclassified column.
- SEC-2.2 (must): Microsoft Purview sensitivity labels apply to generated files (reports, exports). Restricted exports carry the "Highly Confidential" label and a watermark with the user and time. Prototype (decision 0031, D15): a generated report file carries a fixed classification line and each download writes an audit event; the label and the watermark wait for a tenant. A list that is taken away says on its first sheet how it is to be treated (`exports.classification` in config), who made it and when (decision 0041, D31).

## 3. Threat model (summary)
| Threat | Example | Primary controls (sections) |
|---|---|---|
| Unauthorized internal access | Non-PE employee or wrong team member views client data | 4, 5 |
| Account takeover | Phished credentials | 4 (MFA, Conditional Access), 13 |
| Data exfiltration | Bulk export, copying to personal storage | 5, 6, 13 |
| Tampering with reported numbers | Valuation changed after approval | 9, 11 |
| AI data leakage | Sponsor PDF sent to a non-approved model or retained by a provider | 8 |
| Prompt injection | Instructions hidden in a sponsor PDF or email | 8 |
| Payment fraud | Changed wire instructions in a spoofed email | 12 |
| Supply chain | Compromised npm/PyPI package | 10 |
| Insider misuse | Snooping on deals or colleagues' emails | 5, 11, 13 |
| Outage at quarter-end | Region failure, bad deployment | 14 |
| Key-person risk | Only one person can run or fix the app | 16 |

## 4. Identity and authentication (SEC-4)
- SEC-4.1 (must): **Entra ID single sign-on only** (OIDC / MSAL). No local accounts or passwords.
- SEC-4.2 (must): phishing-resistant **MFA** and **Conditional Access**: compliant or managed device, trusted locations or risk-based sign-in, session timeout (8 hours max, 30 minutes idle for admin pages).
- SEC-4.3 (must): **Entra app roles** assigned via security groups. Group membership is owned by IT or the PE team head, never self-service.
- SEC-4.4 (must): **Privileged Identity Management (PIM)** for admin roles: just-in-time elevation with approval and an expiry. No standing admin access in PROD.
- SEC-4.5 (must): access tokens are validated server side (issuer, audience, signature, expiry, roles) on every request. Short-lived tokens. No tokens in local storage (use MSAL's secure handling).
- SEC-4.6 (must): service-to-service calls use **managed identities**, never shared secrets.
- SEC-4.7 (must): a quarterly **access review** (Entra Access Reviews), plus automatic removal on leaver events within 24 hours.
- SEC-4.8 (should): a break-glass account kept in a vault, monitored, and tested twice a year.
- SEC-4.9 (must): **first sign-in.** A person's row (`core.app_user`) is created only by a valid token that carries at least one application role, and only when the token gives a name and an address. A person is identified by the token's object id alone, never by an address or a name: a token whose address another row already holds is refused and audited, never merged. A token that is not valid writes nothing, so a stranger cannot fill a table. (Decision 0028, D12; built in slice S16.)

**Who enforces which line (decision 0028).** The product enforces SEC-4.1, 4.5 and 4.9, in its own code and with its own tests (the token checks land in slice S15 of that decision, the first sign-in in S16, the browser half in S28; until then the prototype signs in with made-up people, which the production guard refuses, SEC-17.6). SEC-4.6 is specified, to be declared by the infrastructure templates of slices S31 and S34. SEC-4.2, 4.3, 4.4, 4.7 and 4.8 are enforced by the firm's tenant, not by the product. What the product hands the tenant for them is specified and not built yet: the identity template of slice S33 is to set "assignment required" and take one security group per role, and the first-run checks of the install guide (slice S40) are to have IT confirm Conditional Access, group assignment, elevation and the break-glass account. Today the identity template declares one registration and nothing more (slice S2, which proves the tools), no template declares a managed identity, and the install guide does not exist. The product's own switch for a person (`docs/18` section 17) can only take access away; it never grants what the tenant has not assigned.

## 5. Authorization and information barriers (SEC-5)
**Roles:**

| Role | Can do |
|---|---|
| Viewer | Read the portfolio and pipeline, excluding Restricted fields they aren't entitled to |
| Deal Team | Edit pipeline, diligence, commentary and change requests; first-step valuation approval |
| Operations | Valuations, closings, capital activity, imports, full wire details |
| Approver (team head) | Final approvals, IC decisions |
| Investor Relations | Client reporting, the request library, client data for their entitled clients |
| Platform Admin | Configuration only, with no automatic access to Restricted data |
| Auditor | Read-only access plus audit logs |

- SEC-5.1 (must): **defense in depth.** The UI hides what a user can't use, the API enforces role checks, and **PostgreSQL row-level security** enforces the same rules at the data layer. A bug in one layer must not expose data.
- SEC-5.2 (must): **entitlements** beyond roles. Client-specific data is visible only to users entitled to that client. By the owner's decision of 2026-11-11 operations and the investment team (the deal team and approvers) are entitled to all clients, as the auditor is for review, while viewers and platform admins are entitled to none and investor relations to its named clients only; the client-level allocation lines of a deal follow the same rule, and every reader is given the deal's totals and the number of lines not shown (migration 0017). The system actor has no client of its own; it reads the records of every client only while it works out or carries out what a file wrote and what rests on it (`pb.in_correction()`, migration 0092, decision 0041 D39), and what a person is told of that is held against what that person reads. Deals under NDA or in a restricted pipeline stage are visible only to the deal team, approvers and Operations.
- SEC-5.3 (must): **information barriers / MNPI walls.** Support "restricted lists" and "walled deals" where only named users can see the record, and searches and AI answers never reveal that the record exists to others. (Leading vendors position ethical walls enforced at the architecture level as a core control. Portfolio Beach must match that.) Walls restrict people: the system actor (`service` role, never a sign-in role) sees walled records to process the whole book, and everything it produces is filtered per reader (decision 0009). The walls are written into the read policies of the tables, asked once for a query and not once for a row (migration 0068, decision 0041 D30); a test reads a whole made-up book as everybody in it and compares, row by row, with what the policies before gave. A wall follows the record: when a walled deal closes, the position it becomes is put behind every wall of the deal in the same transaction (migration 0016). A commitment follows the wall of its position: a pooled commitment that names a walled position is read only inside the wall, and its capital notices and cash flows with it (migration 0025, decision 0027). A document of a deal is read inside the wall of the deal and nowhere else, before and after the deal closes: its row, its file, its readings, its hits in a search and its name in the audit trail (migration 0064, decision 0041 D24). Who adds a file that a deal behind a wall already has is not told so: the same content is a document of its own outside. A note about a deal or a position is read inside that record's wall and its sponsor's, with its history and its next step (the same migration). A wall on a sponsor is the wall on its positions wherever a position is read with its sponsor: the portfolio grid, a position's page, the live weekly report and every other screen that reads a position through the one loader (`loadInvestmentRows`, a position with its company, its sponsor and its vehicle) leave such a position out for a reader outside the wall, and a package or a weekly issue that holds one is read, moved and downloaded only by whoever reads each of its positions that way (`pb.position_readable` inside `pb.content_lines_visible`, migration 0044; decision 0031, "Amended: D17"). A package is walled by every position it names, not only by the lines of its latest content: the element of an override in its change log keeps the package, the override, its reason and the finding that names the position inside that position's wall after a later generation no longer holds it (`pb.change_log_visible`, the same migration). Stated and not changed here: a record keyed by a position alone (a mark, a cash flow, a document of the position) asks the position's own wall, so a wall meant to cover those is put on the position; whether a wall on a sponsor should reach them too changes what roles read and is the owner's to say (`docs/handoff/README.md`, section 8). A sponsor that was closed because it was one with another (migration 0095, decision 0041 D39) stands behind every wall around the one that stands for it, also one put there later: what still names it, a staged row, a history or a request, is read by whoever reads the other. How two papers about the same stand (migration 0099, the same decision) is read by whoever may open both: outside the wall of one of them, the page of the other names no second paper and does not say that it was replaced. A count follows the walls as a record does: a weekly issue tells each reader how many of the positions they can read on its as-of date it holds, counted under the reader's own row-level security, and an issue made since migration 0039 keeps no count of the whole book in its row, its files or its audit event; the database refuses one from the role every request runs as (decision 0031, D29 as amended). The one function that counts past the walls, for "every position or no package" (`pb.client_position_counts`), gives no count either: it is told the count of the caller's own read and answers yes or no, only to investor relations entitled to the client and to the system actor, and only the role every request runs as may execute it (migration 0044; decision 0031, "Amended: S11"). It counts the positions sold as well (migration 0056; decision 0041, D16): a package has a line for one while something is owed for it, so a preparer outside the wall of a position sold long ago is refused like one outside the wall of a position still held, and is told no more than that. A generation also asks, as the system actor, which release the package ties to (the quarter and the version of the last one released to the client on the basis, and nothing else of it), and refuses a preparer whose own read does not hold that release, in a sentence that names nothing (decision 0031, "Amended: S11, the release a package ties to"): a release behind a wall is never passed over for an older one, nor for none. And the start of a package asks, as the system actor, for the version and the state of the latest package of the client, quarter and basis, and answers an entitled preparer who cannot read that package as it answers one who can (409 while it is in progress, a new version with a reason once it is released): they are told that a package of the key exists and nothing of what it holds (decision 0031, "Amended: starting over a package the caller cannot read"). A weekly issue is named to its readers by its as-of date and its issue time, and by no number (decision 0031, "Amended: D29", the version, and "As built: issue 68"): its row keeps the order of its date's issues, counted over every issue of the date, read or not, which an issue made since version 4 of the weekly templates shows in no answer, page, file name, file or audit event, and which no log line carries, so nothing a reader reads of an issue made since says that an issue of its date they cannot read exists. A file kept before version 4 keeps the number in its name and on its cover, since a kept file never changes, and the audit event of an issue made before keeps it in its details, which the audit trail's list does not answer. By design, and not a residual: the audit trail lists to its four roles (auditors, approvers, operations and platform admins, migration 0006) the event of every record whatever the walls, by its action, its id, its actor and its time, never its details, so the event of a walled record, an issue's among them, tells those roles that the record exists and nothing of what it holds. What the record is called, what changed and why are said to whoever may read the record alone (decision 0041, D18): a fund is named to who reads its sponsor, and a company to who may know that it is held, as in the lists of both (D39). The owner decided on 2026-12-16 that the trail stays whole for those roles, for accountability and transparency (decision 0031, "Amended: D29", the audit trail). The register of restricted names (`core.restricted_name`, migration 0108, decision 0041 D33) is read by approvers, auditors and the system actor, and so is a row of a file that waits to become one. Nobody else learns that a name is on it: the way to the committee asks every deal for the same look in the same words, a refusal and a count do not differ, and neither the audit trail nor a log line holds a name. What a deal's names were compared with is kept row by row and read only by whoever may read the record a row names, and its manager where it has one, and everything a deal sets beside itself (earlier deals, positions, the log of offers, the decisions, the closings of a month) is read under the reader's own access, so a deal behind a wall is in none of it for a person outside. A paper of a deal is for everyone who can open the deal, so it leaves out what some of them may not read, and it opens only for whoever may read every record it names (`pb.named_record_visible`): a wall that goes up later closes the papers sent before it. That such a paper was sent, its number and its hash stay on the deal for everyone who can open it, and what it names is not said. In the private portal, where every member's browser opens the whole book, these rules decide what is shown and not what can be reached (decision 0041, Consequences).
- SEC-5.4 (must): **least privilege for Platform Admin.** Configuration rights do not grant data access. Elevation to data access goes through PIM with a reason. A fund manager's quarterly report is a third party's confidential material: it is read by five roles (operations, the deal team, approvers, auditors and investor relations) and the system actor, by one database function, from its tracker row and its document to its extraction run, its staged values and its kept record; a viewer and a platform admin read none of it (migration 0026, decision 0027).
- SEC-5.5 (must): the **export controls** follow the same rules as screen access. Bulk exports over a set threshold (config) need a reason, are logged, are labeled, and alert security. Prototype (decision 0031, D11 and D15): a report file is read only by whoever reads the package and every position in it, each as the screens read it, with its sponsor (migration 0044); the route gives one file per request and there is no "all files" route, so the bulk threshold does not arise. For every list (decision 0041, D31): the page makes the file out of the answers its reader is given, and `POST /exports` first settles that their role reads the list and they the record, keeps one `list.export` event (the list, its filters, how many rows; of words that were typed only that there were some), and refuses more than `exports.reasonAboveRows` rows without a reason, and a reason that names what is behind a wall, because the event is about no record and everyone who reads the trail reads it. Such a large file also writes a warning line, "bulk export", with the list, the rows and the request id, for the alert rule of SEC-11.3.
- SEC-5.6 (must): **segregation of duties.** The person who prepares a valuation, wire instruction or report package cannot be its final approver. Nor does whoever asks for a file or a form to be taken back approve it: the database refuses it, and a person who is not shown every row of it does not decide on it at all (migration 0092, decision 0041 D39). The same holds for two records that are joined and for undoing it (migration 0095); two of which only one is behind a wall, or each behind another one, are not joined, for whoever reads the one would read what is said of the other. Since migration 0108 the same holds for a deal (decision 0041, D33), in the API and in the database: its lead does not say whether there is a conflict, the person who sends a split that is not the policy's does not approve it, and the person who asks for a background check does not record its outcome.

## 6. Data protection (SEC-6)
- SEC-6.1 (must): **encryption in transit** with TLS 1.2 or higher everywhere (1.3 preferred) and HSTS on the web app.
- SEC-6.2 (must): **encryption at rest** for PostgreSQL, Blob Storage, AI Search, backups and queues. Use **customer-managed keys** in Key Vault (HSM-backed) for PROD, with key rotation.
- SEC-6.3 (must): **field-level encryption** (application layer) for bank details and other payment fields. The keys can only be used by the payment service identity.
- SEC-6.4 (must): **minimization.**
  - Raw email bodies are never stored. Only metadata plus the AI summary is kept. What a person writes down about a call or a meeting is their own words, in a column a captured message cannot fill: the database refuses it (migration 0064, decision 0041 D24).
  - Document text is held only for processing, then deleted. Extracted values plus citations (page number and a short span) are kept instead.
  - Personal data is limited to what workflows need.
- SEC-6.5 (must): **retention policies** per table and document type, approved by Compliance and aligned with the firm's books-and-records obligations. Support legal hold and eDiscovery (documents stay in SharePoint so Purview covers them).
- SEC-6.6 (must): **no real data outside approved environments.** DEV uses synthetic data only. TEST uses approved data only (`docs/10`). PROD data is never copied down to lower environments without masking and Compliance approval.
- SEC-6.7 (must): **data residency** in a US Azure region (paired region for DR). AI processing stays in the US where the endpoint allows it.

## 7. Network and infrastructure (SEC-7)
- SEC-7.1 (must): **private endpoints** for PostgreSQL, Storage, Key Vault, AI Search and Service Bus. No public network access to data services.
- SEC-7.2 (must): the web front end sits behind **Azure Front Door with WAF** (OWASP rule set, bot protection, rate limiting). Admin routes can be restricted to the corporate network.
- SEC-7.3 (must): outbound traffic goes through an **egress allow-list** (Microsoft Graph, the approved AI endpoint, package mirrors in CI only). Everything else is denied.
- SEC-7.4 (must): containers are minimal images that run as non-root with read-only file systems, are scanned before deploy, and are pinned by digest.
- SEC-7.5 (must): **infrastructure as code only.** Manual changes in the portal are blocked by policy (Azure Policy deny plus drift detection).
- SEC-7.6 (must): **Microsoft Defender for Cloud** is enabled on all resources. Secure score findings are tracked to closure.
- SEC-7.7 (should): separate subscriptions (or management groups) for PROD and non-PROD.

## 8. AI security (SEC-8)
- SEC-8.1 (must): an **approved endpoint registry.** Anthropic models (Fable or Opus, per approval) are called only through the endpoint IT approves (for example Azure AI Foundry, or Anthropic's API under an enterprise agreement). Confirm in writing: **no training on firm data, zero data retention where available**, US processing, and the list of sub-processors.
- SEC-8.2 (must): **confidentiality check.** Compliance confirms that LPA and side letter confidentiality terms allow processing GP materials through the approved AI service (some agreements allow an "agency" provision; get a legal view).
- SEC-8.3 (must): **prompt injection defense.**
  - Document and email content is passed as clearly delimited data.
  - System prompts say embedded instructions must be ignored.
  - Extraction calls have **no tools**.
  - Assistant tools are **read-only and permission-scoped** to the requesting user.
- SEC-8.4 (must): **output validation.** Outputs follow strict JSON schemas, units are declared, values are range-checked, and every number carries a page citation. Failed outputs never write. They go to review.
- SEC-8.5 (must): **AI respects permissions.** "Ask Portfolio Beach" and search only retrieve what the user can already see (row-level security and walls are applied *before* retrieval). Walled records never appear in answers.
- SEC-8.6 (must): **human in the loop** for anything reaching clients, the accounting system, valuations or payments.
- SEC-8.7 (must): **redaction before AI** of bank details, personal identifiers and privileged legal content, using deterministic filters.
- SEC-8.8 (must): **evals as release gates.** Each prompt has an eval set, including an injection suite. Release is blocked if accuracy drops or any injection case succeeds.
- SEC-8.9 (must): **AI logging without content.** Log the model, prompt version, token counts, latency, the requesting user and the record IDs. Never log prompts or outputs that contain Restricted data.
- SEC-8.10 (should): a kill switch per AI feature (config flag) to disable it instantly.

## 9. Data integrity and financial controls (SEC-9)
- SEC-9.1 (must): **staging, validation, approval, then production** for every external or AI-sourced value.
- SEC-9.2 (must): **versioning and history.** Every financial record keeps its full history (system-versioned tables), including restatements. What is taken out of the book is kept with it: the row stays in its table under the mark of the correction that took it out, no page, figure or report is shown it, and only a correction that a second person approved sets the mark or gives a final record the values it had before (migration 0092, decision 0041 D39). Two records that are joined keep both rows and both histories; which record each link named before is kept with the join (migration 0095).
- SEC-9.3 (must): **approval locks.** Approved valuations and report packages are locked with a content hash. Any change creates a new version, reopens approval, and alerts the approver.
- SEC-9.4 (must): **click-to-source lineage.** Every reported number links to its source document, page and extraction run (parity with the vendor "click-to-audit" capability).
- SEC-9.5 (must): **reconciliation controls.** These include the NAV roll-forward, the prior-report tie-out, the QTD basis check and the accounting system tie-out (`docs/04` M14). Release is blocked on failure unless an approver overrides with a reason.
- SEC-9.6 (must): **calculation integrity.** The calculation library is tested against golden files and cross-checked against an independent implementation. Calculation version is stored with results.

## 10. Application and supply chain security (SEC-10)
- SEC-10.1 (must): build to **OWASP ASVS Level 2** and cover the OWASP Top 10, including the OWASP Top 10 for LLM applications for AI features.
- SEC-10.2 (must): input validation at every boundary (Zod / Pydantic), parameterized queries only (ORM), output encoding, a strict Content Security Policy, and CSRF protection where cookies are used.
- SEC-10.3 (must): **file upload safety.**
  - Allow-listed types only (PDF, XLSX, DOCX, PPTX, CSV, MSG/EML). A file is what it holds, whatever its name says: an Office file is the type of its main part, and one that holds a macro or may (its own table of contents says so) is refused, as are the older formats of Office, with what to save it as (decision 0041, D24).
  - Size limits. One for every way a document comes in (`documents.maxFileBytes`), said before a file is sent.
  - **Malware scanning** (Defender for Storage) before processing.
  - Office macros are never executed.
  - Parsers run in an isolated sandbox container.
- SEC-10.4 (must): **CI security:** SAST (CodeQL), secret scanning with push protection, dependency scanning (Dependabot), container and IaC scanning, license allow-list, and an SBOM per release.
- SEC-10.5 (must): **dependency policy.** Lockfiles are required. New dependencies need review. Pin versions, and use a private package mirror for PROD builds.
- SEC-10.6 (must): **DAST** against TEST before each release, and an **independent penetration test** before go-live and annually after that (web app, API, Outlook add-in, Teams app).
- SEC-10.7 (must): the Outlook add-in and Teams app use Entra single sign-on (nested app authentication), request least-privilege Graph scopes, and are deployed centrally by IT (not sideloaded).
- SEC-10.8 (must): **testing a connection.** "Test connection" takes nothing from the browser but the connection's key: no address, no setting and no credential, and a request carrying any other field is refused. No health check and no test writes to the other system: a folder is the same, byte for byte, after its check as before it. (Decision 0028, D25; built in slices S9 and S17, with a property test for the first half and a before-and-after comparison for the second.)

## 11. Logging, monitoring and audit (SEC-11)
- SEC-11.1 (must): an **audit trail** in `audit.event`. It is append-only (no update or delete permissions even for admins) and records who, what, when, before/after hashes and the reason. It covers: create, update and delete of business records; approvals; overrides; exports; sensitive reads (Restricted records opened); role changes; and config changes. The trail is read by role, across walls, so the name of a record, the reason given and the old and new values are told only to a reader who may open that record (SEC-5.3; decision 0041, D31).
- SEC-11.2 (must): **immutable retention.** Audit events are exported daily to immutable (WORM) storage and kept for the retention period Compliance sets.
- SEC-11.3 (must): **security monitoring.** App, database, Entra and Defender signals flow to the firm's SIEM (for example Microsoft Sentinel). Alert rules cover:
  - impossible travel
  - bulk exports
  - repeated authorization failures
  - access to walled records
  - wire instruction changes
  - admin elevation
  - AI injection detections
- SEC-11.4 (must): **logs never contain Restricted content** (document text, email bodies, values, bank details). Log IDs and status codes only.
- SEC-11.5 (must): an **ODD evidence pack** export: access list by role, access review results, approval history, change history for reported numbers, exceptions, pen test summary and the incident log.

## 12. Payment and wire fraud controls (SEC-12)
- SEC-12.1 (must): wire details are **never** taken from email text or AI output. The extractor may only flag that wire instructions are present.
- SEC-12.2 (must): a **wire instruction register** with versioning. Any new or changed instruction requires a **callback to an independently sourced phone number**, made by a person other than the requester. The call is logged with date, number source and result.
- SEC-12.3 (must): **dual control** on trade tickets. The preparer and approver must be different people. A ticket can't be released if the instruction is unverified or was recently changed without a second approval. Inside the hold window after a verified change (`capitalActivity.wireChangeHoldDays`), the release needs a third person: neither the proposer of the change nor the person whose callback verified it may approve the ticket.
- SEC-12.4 (must): alerts for changed instructions, urgency language, look-alike sender domains, and due dates under 2 business days.

## 13. Privacy and acceptable use (SEC-13)
- SEC-13.1 (must): **email and calendar capture is opt-in** per user. The scope is limited to messages with known external sponsor contacts. Internal-only, personal, HR and privileged content is excluded. A privacy notice is approved by HR, Legal and Compliance before rollout.
- SEC-13.2 (must): users can see what was captured from their mailbox and remove items. A note they wrote by hand they correct and take back as well. A captured message that is removed leaves nothing of its content; a note that is taken back leaves the record, while its history and the audit trail keep what it said, for those who may read the sponsor and what it was about (decision 0041, D24).
- SEC-13.3 (must): **Graph application permissions**, if used, are restricted to opted-in mailboxes through an Exchange application access policy (or RBAC for Applications).
- SEC-13.4 (should): insider risk signals (Purview) for unusual downloads of Restricted data.

## 14. Resilience, backup and disaster recovery (SEC-14)
- SEC-14.1 (must): zone-redundant high availability for PostgreSQL and the app tier in PROD.
- SEC-14.2 (must): **backups** with point-in-time restore (35 days) plus long-term retention (monthly, 7 years or per Compliance), and geo-redundant copies in the paired region.
- SEC-14.3 (must): **targets:** RPO 15 minutes or less, RTO 4 hours or less for core functions. Quarter-end freeze windows apply: no risky deployments in the last 5 business days before reporting deadlines.
- SEC-14.4 (must): a **restore test** each quarter and a DR failover exercise each year, with documented results.
- SEC-14.5 (must): **safe deployments.** Blue/green or staged rollouts with automatic rollback. Database migrations are backward compatible.

## 15. Third parties and sub-processors (SEC-15)
- SEC-15.1 (must): keep an inventory of every external service (Microsoft Azure / Microsoft 365, the AI model provider, any data enrichment provider such as PitchBook if added). Each needs a vendor risk assessment by the firm's vendor management process.
- SEC-15.2 (must): contracts or terms in place covering confidentiality, no training on firm data, breach notification, data deletion on exit, and audit rights or a SOC 2 report.
- SEC-15.3 (should): any future outsourced data operations (for example offshore review support) only through Portfolio Beach roles and audit, never by sending files outside the app.
- SEC-15.4 (must): **only registered, cleared connections.** A connection that is not in the connection registry (`config/connections.json`) cannot enter the adapter set, and a real implementation of one cannot start before its data clearance gate is open for the installation (`docs/10`): start is refused, naming the connection and the gate in words. (Decision 0028, D1 and D24; built in slices S5, S6 and S20, with a parity test that fails if the adapter set and the registry differ by one slot.)

## 16. Governance, change and continuity (SEC-16)
- SEC-16.1 (must): named **System Owner** (business), **Technical Owner** (IT or the owner), and a trained **backup** for each. Two people minimum can deploy, restore and rotate keys.
- SEC-16.2 (must): **change management.** Changes go through pull requests with human review, a CI security gate, a change record for PROD releases, and Compliance review for client-facing output changes.
- SEC-16.3 (must): **runbooks** for deploy, rollback, restore, key rotation, incident response, user onboarding and offboarding, and quarter-end.
- SEC-16.4 (must): **incident response plan** aligned with the firm's plan: detect, contain (kill switches, disable integrations, revoke tokens), assess client impact, notify Compliance and Legal, then remediate and review. Regulatory and client notification decisions are made by Compliance and Legal (for example under the SEC's amended Regulation S-P requirements where applicable).
- SEC-16.5 (must): annual security review against a recognized framework (NIST CSF 2.0 or ISO 27001 Annex A control mapping), with findings tracked.
- SEC-16.6 (must): **the serving identity cannot alter the schema.** In a real installation the identity the API runs as is a member of the application's database role (`pb_app`) and of nothing else. Migrations run as a separate identity in a separate job, and in production the API never migrates itself: when the schema is behind, it says so and is not ready. (Decision 0028, D17; built in slice S34, with a test that reads the grant script and fails on any other grant.)

## 17. Secure development with Claude Code (Fable)
- SEC-17.1 (must): **Prototype stage:** Claude Code runs in Anthropic's cloud sandbox against a private repo on a GitHub account registered to the owner's work email, outside the employer's GitHub organization. Because the employer cannot manage that account, the repo and sessions contain **no employer information of any kind** (`docs/10`): synthetic data only, no credentials to any real system, network limited to package registries and docs (`docs/16`). The repo moves into the employer's GitHub organization before any employer data, branding or integration is added.
- SEC-17.6 (must): **mock adapters and mock identity can never run in production:** build exclusion plus a startup assertion, both tested (`docs/17` section 6).
- SEC-17.7 (must): an automated employer-information check (`scripts/check-employer-data.sh` + local deny-list) runs before every push and in CI.
- SEC-17.5 (must): GitHub controls in place (personal repo: 2FA, private visibility, secret scanning with push protection, Dependabot, CodeQL; org repo adds SSO, teams and protected environments): org SSO, branch protection, CODEOWNERS, required human review (Claude cannot approve its own PRs), secret scanning with push protection, CodeQL, Dependabot, SHA-pinned actions, and OIDC-only Azure deployment from protected environments.
- SEC-17.2 (must): `.claude/settings.json` blocks reading secrets, applying infrastructure, deploying, and targeting TEST or PROD.
- SEC-17.3 (must): all AI-generated code goes through the same review and CI gates as human code. Security-sensitive areas (auth, row-level security, payment, audit, AI tool scoping) need a second human reviewer.
- SEC-17.4 (must): before the repo moves into the employer's environment, IT, InfoSec and Legal approve the code transfer, Claude Code cloud use and the model (gate G0).

## 18. AI operations agents (SEC-18, see docs/15)
- SEC-18.1 (must): each ops agent has its own least-privilege managed identity; no Owner or Contributor rights on PROD.
- SEC-18.2 (must): agents act only through named, tested, reversible runbooks with rate limits. No free-form shell or CLI in PROD.
- SEC-18.3 (must): ops agents read telemetry only and cannot read business tables, documents or Restricted content.
- SEC-18.4 (must): log, ticket and chat text is untrusted input; injection test cases are in each ops agent's eval set.
- SEC-18.5 (must): agents can never grant access, change roles, delete data or backups, disable audit or security tooling, or change their own prompts, tools or autonomy level.
- SEC-18.6 (must): L3 actions require human approval with PIM; every agent action is audited with its reasoning.
- SEC-18.7 (must): a global ops kill switch drops all agents to observe-only.

## 19. Go-live security acceptance (all must pass)
- [ ] Data classification complete; Purview labels on exports
- [ ] Entra SSO, MFA, Conditional Access, PIM, access review configured
- [ ] Row-level security and walls proven by automated tests (positive and negative cases)
- [ ] Private networking, WAF, egress allow-list, Defender enabled
- [ ] CMK encryption, field-level encryption for payment data
- [ ] AI endpoint approval letter on file; injection suite passing
- [ ] Audit trail immutable; SIEM alerts live
- [ ] Backup restore and DR test passed
- [ ] Penetration test with no open critical or high findings
- [ ] Runbooks, owners and backups named; incident plan approved
- [ ] Compliance sign-off on retention, privacy notice and data gates
- [ ] Beach Ops agents at approved autonomy levels; kill switch tested; IT escalation path agreed

## 20. Per-change security checklist (every pull request)
- [ ] Which SEC IDs does this change touch? Listed in the PR.
- [ ] New data? Classified, minimized, retention set.
- [ ] New access path? Enforced in the API **and** row-level security; negative test added.
- [ ] Secrets only in Key Vault / managed identity?
- [ ] AI involved? Approved endpoint, delimited input, schema-validated output, eval updated, no content in logs.
- [ ] New dependency or permission? Reviewed and recorded.
- [ ] Audit events emitted for business-significant actions?
