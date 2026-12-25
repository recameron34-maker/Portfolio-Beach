import { encryptBankDetails, maskBankDetails } from '../fieldCrypto.js';
import {
  FIXTURE_BANK_DETAILS,
  FIXTURE_FILE,
  FIXTURE_ISSUE,
  FIXTURE_RELEASE,
  FIXTURE_SECURITIES,
  fixtureCipher,
  fixtureFileValues,
  fixtureIssueContent,
  ids,
  PACKAGE_NOTE_SCOPE,
  securitiesPayload,
} from './fixture.js';

/**
 * The access matrix (docs/12 section 1): expected visible row counts per actor and table on the
 * fixture, and which actors may perform a representative write. Tests are generated from this
 * table so every cell is a positive or negative test (SEC-5.1, SEC-5.2, SEC-5.3, SEC-5.4).
 */
export type ActorName =
  | 'viewer'
  | 'deal_team'
  | 'operations'
  | 'approver'
  | 'investor_relations(A)'
  | 'platform_admin'
  | 'auditor'
  | 'wall_member(deal_team)'
  | 'service';

export const ACTOR_NAMES: ActorName[] = [
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations(A)',
  'platform_admin',
  'auditor',
  'wall_member(deal_team)',
  'service',
];

type Row = Record<ActorName, number>;
const row = (
  v: number,
  dt: number,
  ops: number,
  ap: number,
  ir: number,
  admin: number,
  aud: number,
  wm: number,
  svc: number,
): Row => ({
  viewer: v,
  deal_team: dt,
  operations: ops,
  approver: ap,
  'investor_relations(A)': ir,
  platform_admin: admin,
  auditor: aud,
  'wall_member(deal_team)': wm,
  service: svc,
});

/**
 * Visible row counts. Columns: viewer, deal_team, operations, approver, IR(A), platform_admin,
 * auditor, wall member, service (the system actor: it sees walled records, migration 0008, and
 * holds no client entitlement, no wall membership and no audit or history read).
 */
export const READ_MATRIX: Record<string, Row> = {
  // Five positions: the open one, the walled one, the walled fund position (migration 0025),
  // the position of the walled sponsor (migration 0044), which is on no wall of its own: the
  // row is every signed-in reader's, and what holds it follows the wall of its sponsor; and the
  // walled follow-on in the company of the open one (migration 0060).
  'core.investment': row(2, 2, 2, 2, 2, 2, 2, 5, 5),
  // The second sponsor is behind the wall (the contacts and interactions fixture).
  'core.sponsor': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'core.vehicle': row(1, 1, 1, 1, 1, 1, 1, 1, 1),
  // Client data (SEC-5.2, SEC-5.4): operations, the investment team (the deal team and approvers)
  // and the auditor read every client (pb.sees_all_clients, migration 0017: the owner's decision
  // of 2026-11-11 added the deal team, so the wall member, who is deal team, reads them too);
  // investor relations (A) reads its one client; a viewer, a platform admin and the system actor
  // read none. Three clients, one of them with no commitment and no allocation line.
  'core.client': row(0, 3, 3, 3, 1, 0, 3, 3, 0),
  'core.lp_commitment': row(0, 2, 2, 2, 1, 0, 2, 2, 0),
  // The pooled commitment is everyone's; the separate account of Client Beta follows the client.
  // A third commitment names a walled fund position (migration 0025) and follows its wall: only
  // the wall member and the system actor read it, and every other count is what it was.
  'core.commitment': row(1, 2, 2, 2, 1, 1, 2, 3, 2),
  // Two walls: the fixture wall with its one member, and a second wall nobody in the fixture
  // belongs to (migration 0016).
  'core.wall': row(0, 0, 0, 2, 0, 2, 0, 1, 0),
  'core.wall_member': row(0, 0, 0, 1, 0, 1, 0, 1, 0),
  // The walled investment, the walled opportunity (migration 0013) and the walled fund position
  // (migration 0025) share the fixture wall, and the second wall covers the walled investment
  // too. A member reads the rows of their own walls only (three of the four), and the service
  // role reads them all to carry the walls of a deal to the position it becomes (migration 0016).
  // One more since the walled sponsor of the contacts and interactions fixture, and one more
  // since the walled follow-on of the securities fixture (migration 0060).
  'core.walled_record': row(0, 0, 0, 6, 0, 6, 0, 5, 6),
  'mon.quarterly_performance': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'mon.valuation': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  // Three flows on the two positions, and one keyed by the commitment whose position is walled
  // (migration 0025): it is read through that commitment, so it stays inside the wall.
  'mon.cash_flow': row(2, 2, 2, 2, 2, 2, 2, 4, 4),
  'mon.valuation_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'ops.feature_flag': row(11, 11, 11, 11, 11, 11, 11, 11, 11),
  // An exception about a staged row, a document, an extraction run, a change request or a
  // capitalization table is visible to whoever that record's own policy admits (migrations 0010,
  // 0012, 0014 and 0061): three fixture exceptions are about the open, the walled and the unlinked
  // accounting row (reviewers only), four are about the open and the walled document and run, two
  // about the open and the walled change request (every authenticated user, under the wall), and
  // two about the open and the walled follow-on's Current table (the roles that read the table,
  // under the wall).
  'ops.data_exception': row(3, 6, 6, 6, 3, 3, 6, 11, 11),
  'audit.event': row(0, 0, 2, 2, 0, 2, 2, 0, 0),
  // Staging: reviewers (operations, deal team, approver, auditor) and the service read files, and
  // rows under the wall of the investment they link to (migration 0009); an unlinked row is every
  // reviewer's. Three accounting rows: linked to the open investment, linked to the walled one,
  // unlinked. A securities file is read by a reviewer who reads one of its rows (migration 0060):
  // the open position's file with its twelve rows, the walled follow-on's with its seven (inside
  // the wall only), and a refused one with no row, which no reader is shown.
  'stg.intake_file': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'stg.intake_row': row(0, 14, 14, 14, 0, 0, 14, 22, 22),
  // Weekly values carry the wall of the investment they link to the same way (migration 0010).
  'stg.valuation': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'core.company_alias': row(1, 1, 1, 1, 1, 1, 1, 1, 1),
  // Documents carry the wall of the investment they are attached to, and so do their expected
  // rows, runs and values (migration 0011); every authenticated user reads the rest. A quarterly
  // report per investment, one of them walled, each expected, with one run and two values; and
  // for the next quarter (migration 0023) a report and a capital account statement on the open
  // investment and a statement on the walled one, each with one approved run and no staged value.
  // A document of a deal carries the wall of the deal (migration 0064): a memo on the open deal and
  // one on the walled deal.
  'doc.document': row(4, 4, 4, 4, 4, 4, 4, 7, 7),
  // The statement of the commitment whose position is walled stays inside its wall (migration 0096).
  'doc.expected_document': row(1, 1, 1, 1, 1, 1, 1, 3, 3),
  // Migration 0096. A task is read where its record is: one about the open position, one about
  // nothing, one about client Beta (whoever reads every client), and two inside the wall, of
  // which one is about a company only the walled position and deal stand for. The next steps of the
  // two notes (migration 0064) are read where their note is, by the roles that read notes.
  'ops.task': row(2, 4, 4, 4, 2, 2, 4, 7, 6),
  // Migration 0097. What the team wrote on its schedule is read as a task is: about the open
  // position, about nothing, about client Beta, and one inside the wall. Whom it is for is read by
  // whoever reads it; the one about nothing is the whole team's and names nobody.
  'ops.schedule_entry': row(2, 3, 3, 3, 2, 2, 3, 4, 3),
  'ops.schedule_person': row(1, 2, 2, 2, 1, 1, 2, 3, 2),
  // A comment is read with its record; on a deal by the roles decision 0040 D8 names: the deal
  // team, approvers, the auditor and the system actor.
  'ops.comment': row(1, 3, 2, 3, 2, 1, 3, 4, 3),
  'ops.comment_mention': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'doc.expected_reminder': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'doc.extraction_run': row(3, 3, 3, 3, 3, 3, 3, 5, 5),
  'stg.extracted_value': row(2, 2, 2, 2, 2, 2, 2, 4, 4),
  // The Phase 3 controls (migration 0013). The wire register is an operations control read by
  // operations, approvers, auditors, platform admins and the system actor only, and it is not
  // under the investment wall (both fixture versions are on the open investment); its history
  // reads like every history table. Tickets follow their notice; notices, change requests and
  // every deal table carry the wall of the investment or the opportunity they belong to.
  'mon.wire_instruction': row(0, 0, 2, 2, 0, 2, 2, 0, 2),
  'mon.wire_instruction_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  // The fourth notice is keyed by the commitment whose position is walled (migration 0025).
  'mon.capital_notice': row(2, 2, 2, 2, 2, 2, 2, 4, 4),
  'mon.trade_ticket': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'mon.trade_ticket_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'mon.deal_change_request': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.opportunity': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.opportunity_stage_history': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.diligence_task': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.ic_decision': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  // Five lines: a vehicle-level line on each opportunity and on the open investment, and a line
  // for Client Alpha and for Client Beta on the open opportunity. A vehicle-level line follows its
  // deal; a client line is read by whoever reads that client (migration 0017): every role that
  // reads all clients, investor relations (A) for its client, and the system actor, whose totals
  // read keeps the tie-out the same for every reader. A viewer and a platform admin read the two
  // vehicle-level lines of the visible deals only.
  'deal.allocation': row(2, 4, 4, 4, 3, 2, 4, 5, 5),
  'deal.closing': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.closing_item': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.legal_term': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  // What a deal carries with it (migration 0108), one of each on the open deal and on the walled
  // one: behind the deal's wall, and otherwise read like the deal. A background check is personal
  // too: the deal team, approvers, auditors and the system actor alone. The committee is one
  // setting of the team.
  'deal.pass_follow_up': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.conflict_check': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.background_check': row(0, 1, 0, 1, 0, 0, 1, 2, 2),
  'deal.background_check_history': row(0, 0, 0, 1, 0, 0, 1, 0, 0),
  'deal.paper_part': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.paper_part_history': row(0, 0, 0, 1, 0, 0, 1, 0, 0),
  'deal.paper': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.committee': row(1, 1, 1, 1, 1, 1, 1, 1, 1),
  'deal.ic_vote': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.split': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.split_line': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  'deal.closing_confirmation': row(1, 1, 1, 1, 1, 1, 1, 2, 2),
  // A restricted name is read by who clears a conflict, by auditors and by the system actor, and a
  // match only with the record it names. The check on the open deal has three: the open position,
  // which everyone reads; the walled deal, which its wall member and the system actor read; and
  // the restricted name. The check on the walled deal has the name again, and nobody but the
  // system actor reads both that deal and the register.
  'core.restricted_name': row(0, 0, 0, 1, 0, 0, 1, 0, 1),
  'core.restricted_name_history': row(0, 0, 0, 1, 0, 0, 1, 0, 0),
  'deal.conflict_match': row(1, 1, 1, 2, 1, 1, 2, 2, 4),
  // The Idempotency-Key store (migration 0015): a row is its owner's and nobody else's, the
  // system actor, the auditor and the platform admin included. The fixture holds one completed
  // key of operations and one pending key of the deal team.
  'ops.idempotency_key': row(0, 1, 1, 0, 0, 0, 0, 0, 0),
  // The views that are kept (migration 0100): the one operations shares is everyone's to open, the
  // deal team's own is its owner's alone, and so is which view a page shows a person first.
  'ops.kept_view': row(1, 2, 1, 1, 1, 1, 1, 1, 1),
  'ops.first_view': row(0, 1, 0, 0, 0, 0, 0, 0, 0),
  // Reporting packages and their QA findings (migration 0019, SEC-5.2): client data, and from
  // migration 0027 under the walls of the positions a package holds (SEC-5.3). Four packages:
  // client Alpha's and client Beta's, each holding the open position; a second of client Alpha
  // that also holds the walled position, with one finding; and a Draft of client Alpha with no
  // content. The roles that read every client read the three with no walled line; investor
  // relations (A), entitled to Alpha, reads Alpha's first package and the Draft and not the one
  // with the walled line; the wall member and the system actor, which runs the QA step, read
  // all four. A viewer and a platform admin read none. Findings follow their package. Two more
  // packages are Approved and have no finding (migration 0028): one holds the open position and
  // is read as Alpha's first; the other holds the walled position too and stays inside the wall.
  // Two more are Released and have no finding (migration 0038), read the same way: one holds
  // the open position and the other the walled position too. A ninth holds a position of the
  // sponsor behind the wall, itself on no wall (migration 0044): the screens show that position
  // to nobody who does not read its sponsor, so the package stays inside the sponsor's wall.
  // A tenth holds the open position alone, and its change log names an override set on the
  // walled position before a generation dropped it: an override's element walls the package
  // as its lines do (migration 0044), so it and its one finding stay inside the wall.
  'rpt.package': row(0, 5, 5, 5, 4, 0, 5, 10, 10),
  'rpt.qa_result': row(0, 3, 3, 3, 2, 0, 3, 5, 5),
  // The kept file of an approved package (migration 0028, decision 0031 D10 and D11): read as
  // its package and no wider. One file on each Approved package: whoever reads client Alpha
  // reads the first, and only the wall member and the system actor read the file of the
  // package that holds the walled position. A file of one vehicle (migration 0031) is read as
  // its package too: the column adds no reader. It has no history table: a row never changes.
  // A person reads only the files of the package's current approval (migration 0032): the file
  // of the first package's approval before its send back is a record only the system actor reads.
  // Each Released package (migration 0038) serves the file of its approval, read as the package;
  // the first also keeps the file of an approval it was sent back from, which only the system
  // actor reads.
  'rpt.report_file': row(0, 2, 2, 2, 2, 0, 2, 4, 6),
  // The weekly issue (the weekly issue migration, decision 0031 D29): the weekly report as its issuer read
  // it, read by whoever reads every position in it and by no role in particular. Two issues of
  // one date: every actor reads the open position, so every actor reads the first; the second
  // holds the walled position too and stays inside the wall. A third lists the separate account
  // commitment of Client Beta, which a notice in it is read through: whoever reads that
  // commitment reads it (SEC-5.2, SEC-5.4), so a viewer, investor relations (A) and a platform
  // admin do not; the system actor, which keeps the files, reads every issue. A fourth's
  // pipeline names the walled opportunity: whoever reads every deal it lists reads it (decision
  // 0031, As built: S38), so the wall member and the system actor alone. A fifth's names the
  // open opportunity under the walled sponsor, whose name its issuer read: whoever reads every
  // sponsor it lists reads it, so the same two. A sixth's names the open opportunity under the
  // open sponsor: the pipeline section is read by the roles that read the pipeline and by the
  // system actor, so every actor reads it but a platform admin (SEC-5.4). A seventh holds a
  // position of the sponsor behind the wall and names no deal, so it lists no sponsor: the wall
  // on a sponsor is the wall on its positions (migration 0044), and the wall member and the
  // system actor alone read it. No history table: a row never changes. No issue has a file in
  // the fixture, so rpt.report_file counts as before.
  'rpt.weekly_issue': row(2, 3, 3, 3, 2, 1, 3, 7, 7),
  // Their history is read by operations, approvers and the auditor, and nobody else. A
  // package's history holds every snapshot it ever showed, so investor relations entitled to
  // the client, who read the package itself, do not read its past images, and neither does the
  // deal team. One image per insert: four packages and four findings. The history is no wider
  // than the table (migration 0027): the image of the package with the walled line, and of its
  // finding, stay inside the wall, and none of the three history readers is inside it.
  // The Approved package with no walled line adds one image the three history readers read,
  // and a second when it is approved again after its send back (migration 0032). The Released
  // package with no walled line (migration 0038) adds three: its insert, its approval again
  // after a send back and its release. The image of the package that holds a position of the
  // walled sponsor (migration 0044) stays inside that wall, as the package does, and so do the
  // image of the package whose change log names an override on the walled position and the
  // image of its finding.
  'rpt.package_history': row(0, 0, 8, 8, 0, 0, 8, 0, 0),
  'rpt.qa_result_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  // The underwritten base cases (migration 0021) follow their position: everyone reads the case
  // of the open investment and its two plan points; the two cases of the walled investment (one
  // Confirmed, one Draft) and their four points are read inside the wall and by the system actor
  // only. The history reads like every history table: five images of a case (three inserts and
  // two confirmations) and six of a point.
  'mon.underwriting_case': row(1, 1, 1, 1, 1, 1, 1, 3, 3),
  'mon.underwriting_case_point': row(2, 2, 2, 2, 2, 2, 2, 6, 6),
  'mon.underwriting_case_history': row(0, 0, 5, 5, 0, 0, 5, 0, 0),
  'mon.underwriting_case_point_history': row(0, 0, 6, 6, 0, 0, 6, 0, 0),
  // Valuation suggestions (migration 0023, SEC-5.1, SEC-5.3): operations, the deal team,
  // approvers, auditors and the system actor read them, under the wall of the position; a
  // viewer, investor relations and a platform admin are given nothing, though they can open the
  // position. Two on the open investment (one Superseded, the Open one that replaced it) and an
  // Open one on the walled investment. The history reads like every history table: three inserts
  // and the supersession.
  'mon.valuation_suggestion': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'mon.valuation_suggestion_history': row(0, 0, 4, 4, 0, 0, 4, 0, 0),
  // Securities held in a company (migration 0060, decision 0035, D21, SEC-5.1, SEC-5.3, SEC-5.4):
  // operations, the deal team, approvers, auditors and the system actor read them under the wall
  // of the position they were entered through; a viewer, investor relations and a platform admin
  // read none. The open position has two classes (a preferred class in two versions, the first
  // Superseded, with a right, and a common class); the walled follow-on in the same company has
  // its own preferred class, with a right. The history is no wider than the table:
  // the three history roles read the images of the open position's records only (two class
  // inserts; three version inserts and the supersession; one right).
  'mon.security_class': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'mon.security_class_version': row(0, 3, 3, 3, 0, 0, 3, 4, 4),
  'mon.security_right': row(0, 1, 1, 1, 0, 0, 1, 2, 2),
  'mon.security_class_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'mon.security_class_version_history': row(0, 0, 4, 4, 0, 0, 4, 0, 0),
  'mon.security_right_history': row(0, 0, 1, 1, 0, 0, 1, 0, 0),
  // Capitalization tables, their lines and capital events (migration 0061), read as the classes
  // are: the open position's table in two versions (the first Superseded), each with a line, and
  // two events; the walled follow-on's table with its line, and one event. The history is no
  // wider than the table: the open position's two table inserts and the supersession, its two
  // lines and its two events.
  'mon.capital_table': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'mon.capital_table_line': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'mon.capital_event': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'mon.capital_table_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  'mon.capital_table_line_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'mon.capital_event_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  // Holdings and our share of a vehicle (migration 0062), read as the classes are: the open
  // position's purchase in two versions (the first Superseded) and its share of the vehicle; the
  // walled follow-on's purchase and share. The history is no wider than the table: the open
  // position's two movement inserts and the supersession, and its share's insert.
  'mon.holding_movement': row(0, 2, 2, 2, 0, 0, 2, 3, 3),
  'mon.vehicle_interest': row(0, 1, 1, 1, 0, 0, 1, 2, 2),
  'mon.holding_movement_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  'mon.vehicle_interest_history': row(0, 0, 1, 1, 0, 0, 1, 0, 0),
  // Who said whether the classes on record are all the company has (migration 0062), read as the
  // classes are: one statement of each position.
  'mon.class_list_statement': row(0, 1, 1, 1, 0, 0, 1, 2, 2),
  'mon.class_list_statement_history': row(0, 0, 1, 1, 0, 0, 1, 0, 0),
  // Contacts and interactions (docs/04 M6, SEC-5.3, SEC-5.4, SEC-13.1): the deal team, approvers,
  // operations, the auditor and the system actor read them under the wall of the sponsor; a
  // viewer, investor relations and a platform admin read none. One contact and one interaction
  // (two attendees) at the open sponsor, and the same again behind the wall. An opt-in is read
  // by its own person, the auditor and the system actor: the deal team and the wall member
  // have one each.
  // Beside them two calls written down by hand (migration 0064), each about a deal of the open
  // sponsor, with one attendee: the one about the walled deal is read inside the wall of the deal,
  // though its sponsor is everyone's. Their history is no wider than they are, and holds nothing
  // of a captured message. The next step of each is a task, read where its note is (ops.task above).
  'rel.contact': row(0, 1, 1, 1, 0, 0, 1, 2, 2),
  'rel.interaction': row(0, 2, 2, 2, 0, 0, 2, 4, 4),
  'rel.interaction_attendee': row(0, 3, 3, 3, 0, 0, 3, 6, 6),
  'rel.interaction_history': row(0, 1, 1, 1, 0, 0, 1, 2, 2),
  'rel.capture_optin': row(0, 1, 0, 0, 0, 0, 2, 1, 2),
  // The disclosure library (migration 0034, decision 0031 D25, SEC-5.6): every signed-in role
  // reads the Approved and Retired versions, the published wording (Public in docs/05); a
  // Draft is read by investor relations and approvers alone. Six reference versions seeded by
  // the migration (one retired by the fixture), a written version 2 of basis_gross and a Draft.
  // The history reads like every history table, except that the image of a Draft is read by
  // approvers alone: six seeded images, the retirement and the two inserts.
  'rpt.disclosure': row(7, 7, 7, 8, 8, 7, 7, 7, 7),
  'rpt.disclosure_history': row(0, 0, 8, 9, 0, 0, 8, 0, 0),
  // Report overrides (migration 0036, decision 0031 D23, SEC-5.2, SEC-5.3): read with
  // their package and no wider. Two on the package of client Alpha that failed QA, one withdrawn
  // and one live, so whoever reads that package reads both. The history reads like the
  // package's: two inserts and the withdrawal. A third, on the walled position, is on the
  // package whose latest generation no longer holds that position: the change log of the
  // package names its element, so it and its image stay inside the wall (migration 0044).
  'rpt.override': row(0, 2, 2, 2, 2, 0, 2, 3, 3),
  'rpt.override_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  // The approved statistics register (migration 0037, decision 0031 S29, SEC-5.6): read by
  // investor relations, who propose, approvers, who approve and withdraw, operations and the
  // auditor; by nobody else, the system actor neither. Three fixture statistics, one Approved,
  // one Proposed and one Withdrawn. The history reads like every history table: the three inserts.
  'rpt.approved_statistic': row(0, 0, 3, 3, 3, 0, 3, 0, 0),
  'rpt.approved_statistic_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  // The distribution log (migration 0038, decision 0031 D27): read as its package and no wider
  // (pb.package_visible). One record on each Released package: whoever reads client Alpha reads
  // the first, and only the wall member and the system actor read the record of the package
  // that holds the walled position. No history table: a record never changes.
  'rpt.distribution_log': row(0, 1, 1, 1, 1, 0, 1, 2, 2),
  // What others state about a position (migration 0055, decision 0041 D8): read as a cash flow
  // is, through the position or the commitment it is about. Two on the open position (one
  // superseded, one in force), one on the walled position, one on the commitment whose position
  // is walled, and one on the separate account of Client Beta, which follows the client, so the
  // system actor, which holds no client entitlement, does not read it. The history is no wider
  // than the table: four images its three readers read, the supersession among them.
  'mon.position_statement': row(2, 3, 3, 3, 2, 2, 3, 5, 4),
  'mon.position_statement_history': row(0, 0, 4, 4, 0, 0, 4, 0, 0),
  // Another name of a vehicle, a sponsor or a client (migration 0055) is read by whoever reads
  // the record: one for the vehicle, one for each sponsor, one of them walled, and one for each
  // of two clients. The history is no wider.
  'core.record_alias': row(2, 4, 4, 4, 3, 2, 4, 5, 3),
  'core.record_alias_history': row(0, 0, 4, 4, 0, 0, 4, 0, 0),
  // What a sponsor's fund holds at a date (migration 0057, decision 0041 D22): read by whoever
  // reads the fund's sponsor. Two of the open sponsor's fund (one superseded, one in force) and
  // one of a fund of the sponsor behind the wall. The history is no wider: the three images of
  // the open fund, the supersession among them.
  'mon.fund_holding_value': row(2, 2, 2, 2, 2, 2, 2, 3, 3),
  'mon.fund_holding_value_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  // What a currency was worth in US dollars on a day (migration 0101, decision 0041 D26): of no
  // position and no client, so everyone reads it, the superseded one and the two in force. Four
  // images in the history, which reads like every history.
  'core.exchange_rate': row(3, 3, 3, 3, 3, 3, 3, 3, 3),
  'core.exchange_rate_history': row(0, 0, 4, 4, 0, 0, 4, 0, 0),
  // What investor relations keeps (migration 0102, decision 0041 D40): a person and a record of each
  // of two clients are read by whoever reads the client, and an answer of the firm names no client.
  'rel.client_person': row(0, 2, 2, 2, 1, 0, 2, 2, 0),
  'rel.client_person_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'rel.client_record': row(0, 2, 2, 2, 1, 0, 2, 2, 0),
  'rel.client_record_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'rel.client_answer': row(1, 1, 1, 1, 1, 1, 1, 1, 1),
  'rel.client_answer_history': row(0, 0, 1, 1, 0, 0, 1, 0, 0),
  // What a vehicle plans to commit in a year (migration 0059): everyone reads the pooled
  // commitment of the vehicle, so everyone reads its plan, the superseded one and the one in
  // force. A vehicle with none they read is in terms.test.ts. Three images in the history.
  'mon.pacing_plan': row(2, 2, 2, 2, 2, 2, 2, 2, 2),
  'mon.pacing_plan_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
  // The change history of a vehicle, a sponsor, a fund and a company (migration 0057) reads like
  // every history table, one image per insert; a sponsor's past, and that of its funds with their
  // terms, stay inside the sponsor's wall: one of two sponsors, two of three funds.
  'core.vehicle_history': row(0, 0, 1, 1, 0, 0, 1, 0, 0),
  'core.sponsor_history': row(0, 0, 1, 1, 0, 0, 1, 0, 0),
  'core.sponsor_fund_history': row(0, 0, 2, 2, 0, 0, 2, 0, 0),
  'core.portfolio_company_history': row(0, 0, 3, 3, 0, 0, 3, 0, 0),
};

/** The clients the count is asked about, in order: Alpha and Beta, committed to the vehicle, and Delta, committed to nothing. */
export const POSITION_COUNT_CLIENTS: readonly string[] = [ids.clientA, ids.clientB, ids.clientC];

/** The counts a caller gives as its own read, each asked about every client above. */
export const POSITION_READS: readonly number[] = [0, 1, 2, 3, 4];

type Answers = readonly (boolean | null)[];
const answersOf = (june: readonly Answers[], december: readonly Answers[]) => ({
  '2024-06-30': june,
  '2023-12-31': december,
});
/** Not answered, whatever the count: the caller is not one the generation of a package runs as. */
const UNANSWERED: Answers = POSITION_READS.map(() => null);
/** Answered no, whatever the count: the caller does not read every position on record. */
const NEVER: Answers = POSITION_READS.map(() => false);
/** Answered yes for the one count that is the count on record, by a caller who reads each of them. */
const only = (count: number): Answers => POSITION_READS.map((read) => read === count);
const NOT_ASKED = answersOf(
  [UNANSWERED, UNANSWERED, UNANSWERED],
  [UNANSWERED, UNANSWERED, UNANSWERED],
);

/**
 * What pb.client_position_counts answers each actor (migrations 0035, 0044 and 0056, decision 0031 S11
 * as amended), for the clients of POSITION_COUNT_CLIENTS on two quarter ends and each count of
 * POSITION_READS given as the caller's own read: whether that count is the count on record, the
 * walled positions in it (three on 2024-06-30, two of them walled; two on 2023-12-31, before the
 * third was entered; none for the client committed to nothing), and the caller reads each of
 * them. It answers yes or no and never a number, and only to the two callers a generation runs
 * as: investor relations entitled to the client, and the system actor. Investor relations (A)
 * reads one position of client Alpha and so is told no for every count: the count on record
 * cannot be found by trying. Every other role, the roles that read every client among them,
 * gets null.
 */
export const POSITION_ANSWERS: Record<
  ActorName,
  Readonly<Record<'2024-06-30' | '2023-12-31', readonly Answers[]>>
> = {
  viewer: NOT_ASKED,
  deal_team: NOT_ASKED,
  operations: NOT_ASKED,
  approver: NOT_ASKED,
  'investor_relations(A)': answersOf(
    [NEVER, UNANSWERED, UNANSWERED],
    [NEVER, UNANSWERED, UNANSWERED],
  ),
  platform_admin: NOT_ASKED,
  auditor: NOT_ASKED,
  'wall_member(deal_team)': NOT_ASKED,
  service: answersOf([only(3), only(3), only(0)], [only(2), only(2), only(0)]),
};

export interface WriteCase {
  name: string;
  sql: string;
  /**
   * A statement the same actor sends first, in the same transaction, when the write is one no
   * service sends alone (a plan point is written by whoever has just claimed its Draft). Row-level
   * security may hide its row from the actor, and then it does nothing; the write is still judged
   * on its own.
   */
  before?: string;
  allowed: ActorName[];
  /**
   * What a guard trigger says to an actor whose rules let it write the row, where the column itself
   * is open to the application for the step of an approved correction alone (migration 0095).
   */
  guardSays?: Partial<Record<ActorName, RegExp>>;
}

/** The claim an edit of a Draft makes: its sender becomes the last person to change the figures. */
const CLAIM_WALLED_DRAFT =
  "update mon.underwriting_case set entered_by = pb.current_user_id(), entered_at = now() where id = 'd0000000-0000-4000-8000-000000000003'";

/** A decision on a valuation suggestion names whoever takes it, and when. */
const SUGGESTION_DECIDED = 'decided_by = pb.current_user_id(), decided_at = now()';

/**
 * A record that a Released package's file was sent (migration 0038), by the person named, on the
 * day the fixture's packages were released.
 */
const distributionOf = (packageId: string, fileId: string, recordedBy: string): string =>
  `insert into rpt.distribution_log (package_id, file_id, version, file_sha256, recipient, sent_on, recorded_by, recorded_at) values ('${packageId}', '${fileId}', 1, '${FIXTURE_FILE.sha256}', 'Morgan Ellery', '${FIXTURE_RELEASE.releasedOn}', ${recordedBy}, now())`;

/**
 * The ids of the securities records the writes below try (migrations 0060 to 0062): a first
 * version is its own key.
 */
const SECURITIES_WRITE = {
  table: 'f7000000-0000-4000-8000-0000000000e1',
  event: 'f7000000-0000-4000-8000-0000000000e2',
  movement: 'f7000000-0000-4000-8000-0000000000e3',
  vehicleShare: 'f7000000-0000-4000-8000-0000000000e4',
  right: 'f7000000-0000-4000-8000-0000000000e5',
} as const;

/**
 * A person's word on whether the classes of a position are all the company has (migration 0062):
 * the second of the position, by the person named.
 */
const classListOf = (investmentId: string, classId: string, statedBy: string): string =>
  `insert into mon.class_list_statement (investment_id, portfolio_company_id, is_complete, class_ids, stated_by, stated_at, sequence) values ('${investmentId}', '${ids.company1}', true, '{${classId}}', ${statedBy}, now(), 2)`;

/** Representative writes. Everyone not listed must be rejected by RLS or a missing grant. */
export const WRITE_MATRIX: WriteCase[] = [
  {
    name: 'insert a sponsor',
    sql: "insert into core.sponsor (name, canonical_name, tier) values ('New Sponsor', 'new sponsor', 'sponsor_tier.new')",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'insert a client (Restricted)',
    sql: "insert into core.client (name) values ('Client Gamma')",
    allowed: ['operations', 'service'],
  },
  {
    name: 'flip a feature flag',
    sql: "update ops.feature_flag set enabled = true where key = 'ai.extraction'",
    // Kill switches: an administrator, or the system actor on behalf of Beach Ops (docs/15).
    allowed: ['platform_admin', 'service'],
  },
  // My work (migration 0096): a task, a comment and a reminder follow the record they are about.
  {
    name: 'give a task about the open position',
    sql: `insert into ops.task (regarding_entity, regarding_id, title) values ('core.investment', '${ids.investment1}', 'Ask for the budget')`,
    allowed: [
      'deal_team',
      'operations',
      'approver',
      'investor_relations(A)',
      'wall_member(deal_team)',
      'service',
    ],
  },
  {
    name: 'give a task about the walled position',
    sql: `insert into ops.task (regarding_entity, regarding_id, title) values ('core.investment', '${ids.investmentWalled}', 'Ask for the budget')`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'record a question of client Beta',
    sql: `insert into ops.task (regarding_entity, regarding_id, title, asked_by, asked_on) values ('core.client', '${ids.clientB}', 'What is left to call?', 'Their controller', '2024-10-07')`,
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)'],
  },
  // What is kept of a client (migration 0102) is written as every record of the book is.
  {
    name: 'record a person at client Beta',
    sql: `insert into rel.client_person (client_id, full_name) values ('${ids.clientB}', 'Kim Example')`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'record a key date of client Beta',
    sql: `insert into rel.client_record (client_id, kind, subject, on_date) values ('${ids.clientB}', 'date', 'Meeting of their board', '2024-12-03')`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'record an answer of the firm',
    sql: `insert into rel.client_answer (question, answer) values ('How long is a fund?', 'Ten years.')`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'take a task about the walled value',
    sql: `update ops.task set owner_id = pb.current_user_id() where id = '${ids.taskWalled}'`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  // The schedule of the team (migration 0097): whoever writes a task writes on it, and the
  // system writes nothing there.
  {
    name: 'put a meeting about nothing on the schedule',
    sql: `insert into ops.schedule_entry (kind, title, first_day, last_day) values ('meeting', 'Weekly call', '2024-10-07', '2024-10-07')`,
    allowed: [
      'deal_team',
      'operations',
      'approver',
      'investor_relations(A)',
      'wall_member(deal_team)',
    ],
  },
  {
    name: 'put a meeting about the walled position on the schedule',
    sql: `insert into ops.schedule_entry (kind, title, first_day, last_day, regarding_entity, regarding_id) values ('meeting', 'Weekly call', '2024-10-07', '2024-10-07', 'core.investment', '${ids.investmentWalled}')`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'move the walled meeting to another day',
    sql: `update ops.schedule_entry set first_day = '2024-10-11', last_day = '2024-10-11' where id = '${ids.scheduleWalled}'`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: "take somebody else's time away off the schedule",
    sql: `update ops.schedule_entry set cancelled_at = now(), cancelled_by = '${ids.users.operations}' where id = '${ids.scheduleAboutNothing}'`,
    allowed: [
      'deal_team',
      'operations',
      'approver',
      'investor_relations(A)',
      'wall_member(deal_team)',
    ],
  },
  {
    name: 'name somebody for the open entry of the schedule',
    sql: `insert into ops.schedule_person (entry_id, user_id) values ('${ids.scheduleOpen}', '${ids.users.auditor}')`,
    allowed: [
      'deal_team',
      'operations',
      'approver',
      'investor_relations(A)',
      'wall_member(deal_team)',
    ],
  },
  {
    name: 'take somebody off the walled entry of the schedule',
    sql: `delete from ops.schedule_person where entry_id = '${ids.scheduleWalled}'`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'comment on the open position',
    sql: `insert into ops.comment (entity, entity_id, body, created_by) values ('core.investment', '${ids.investment1}', 'Seen.', pb.current_user_id())`,
    allowed: [
      'deal_team',
      'operations',
      'approver',
      'investor_relations(A)',
      'wall_member(deal_team)',
    ],
  },
  {
    name: 'comment on the open deal',
    sql: `insert into ops.comment (entity, entity_id, body, created_by) values ('deal.opportunity', '${ids.opportunityOpen}', 'Seen.', pb.current_user_id())`,
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)'],
  },
  {
    name: 'comment on the walled position',
    sql: `insert into ops.comment (entity, entity_id, body, created_by) values ('core.investment', '${ids.investmentWalled}', 'Seen.', pb.current_user_id())`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'comment in the name of somebody else',
    sql: `insert into ops.comment (entity, entity_id, body, created_by) values ('core.investment', '${ids.investment1}', 'Seen.', '${ids.users.auditor}')`,
    allowed: [],
  },
  {
    name: 'say that operations have opened what names them',
    sql: `update ops.comment_mention set opened_at = now() where comment_id = '${ids.commentOpen}' and user_id = '${ids.users.operations}'`,
    allowed: ['operations'],
  },
  {
    name: 'name somebody in a comment another person wrote',
    sql: `insert into ops.comment_mention (comment_id, user_id) values ('${ids.commentOpen}', '${ids.users.approver}')`,
    // The deal team wrote it; the wall member is deal team too, and another person.
    allowed: ['deal_team'],
  },
  {
    name: 'record a reminder for the walled commitment',
    sql: `insert into doc.expected_reminder (sending_id, sponsor_id, commitment_id, period_end, doc_type, sent_on, created_by) values (gen_random_uuid(), '${ids.sponsor}', '${ids.commitmentFundWalled}', '2024-06-30', 'doc_type.capital_account_statement', '2024-09-20', pb.current_user_id())`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'record a reminder for the open position',
    sql: `insert into doc.expected_reminder (sending_id, sponsor_id, investment_id, period_end, doc_type, sent_on, created_by) values (gen_random_uuid(), '${ids.sponsor}', '${ids.investment1}', '2024-06-30', 'doc_type.quarterly_financials', '2024-09-20', pb.current_user_id())`,
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)'],
  },
  // The Idempotency-Key store (migration 0015): each case names one owner, so only that actor may.
  {
    name: 'reserve an idempotency key that names the viewer as its owner',
    sql: "insert into ops.idempotency_key (user_id, method, path, key, request_hash) values ('10000000-0000-4000-8000-000000000001', 'POST', '/api/v1/valuations', 'matrix-key-viewer', 'sealed')",
    allowed: ['viewer'],
  },
  {
    name: 'insert an idempotency key that already carries an answer',
    sql: `insert into ops.idempotency_key (user_id, method, path, key, request_hash, response_status, response_body) values (pb.current_user_id(), 'POST', '/api/v1/valuations', 'matrix-key-forged', 'sealed', 201, '{}')`,
    // A key is reserved first and completed by the request that ran: nobody writes an answer outright.
    allowed: [],
  },
  {
    name: "complete the deal team's pending idempotency key",
    sql: `update ops.idempotency_key set response_status = 200, response_body = '{"ok": true}' where key = 'fixture-key-pending'`,
    allowed: ['deal_team'],
  },
  {
    name: "release the deal team's pending idempotency key",
    sql: "delete from ops.idempotency_key where key = 'fixture-key-pending'",
    allowed: ['deal_team'],
  },
  {
    name: 'rewrite the answer of the completed idempotency key of operations',
    sql: `update ops.idempotency_key set response_body = '{"rewritten": true}' where key = 'fixture-key-completed'`,
    // A stored answer never changes, not even for its owner.
    allowed: [],
  },
  {
    name: 'delete the completed idempotency key of operations',
    sql: "delete from ops.idempotency_key where key = 'fixture-key-completed'",
    allowed: [],
  },
  // The views that are kept (migration 0100): shared or not, a view is changed by its owner alone.
  {
    name: 'keep a view that names the viewer as its owner',
    sql: `insert into ops.kept_view (owner_id, page, name, filters) values ('${ids.users.viewer}', '/portfolio', 'Another', '{}')`,
    allowed: ['viewer'],
  },
  {
    name: 'rename the view that operations shares',
    sql: `update ops.kept_view set name = 'Every position' where id = '${ids.viewShared}'`,
    allowed: ['operations'],
  },
  {
    name: 'hand the view that operations shares to the deal team',
    sql: `update ops.kept_view set owner_id = '${ids.users.dealTeam}' where id = '${ids.viewShared}'`,
    allowed: [],
  },
  {
    name: "remove the deal team's own view",
    sql: `delete from ops.kept_view where id = '${ids.viewOwn}'`,
    allowed: ['deal_team'],
  },
  {
    name: 'have a page show the shared view first',
    sql: `insert into ops.first_view (user_id, page, view_id) values (pb.current_user_id(), '/portfolio', '${ids.viewShared}')`,
    allowed: ACTOR_NAMES,
  },
  {
    // Known by its id to someone who may not read it, a view is still refused.
    name: "have a page show the deal team's own view first",
    sql: `insert into ops.first_view (user_id, page, view_id) values (pb.current_user_id(), '/sponsors', '${ids.viewOwn}') on conflict (user_id, page) do update set view_id = excluded.view_id`,
    allowed: ['deal_team'],
  },
  {
    name: 'choose the first view of a page for the viewer',
    sql: `insert into ops.first_view (user_id, page, view_id) values ('${ids.users.viewer}', '/portfolio', '${ids.viewShared}')`,
    allowed: ['viewer'],
  },
  {
    name: 'change the request an idempotency key was reserved for',
    sql: "update ops.idempotency_key set request_hash = 'another' where key = 'fixture-key-pending'",
    // Only the answer columns are granted for update (column grant).
    allowed: [],
  },
  {
    name: 'insert a taxonomy term',
    sql: "insert into core.taxonomy_term (domain, code, label) values ('sector', 'sector.test', 'Test')",
    allowed: ['operations', 'platform_admin'],
  },
  {
    name: 'create a wall',
    sql: "insert into core.wall (name) values ('Project Dune')",
    allowed: ['approver', 'platform_admin'],
  },
  {
    name: 'insert a cash flow on a visible investment',
    sql: "insert into mon.cash_flow (investment_id, flow_date, flow_type, amount) values ('30000000-0000-4000-8000-000000000001', '2024-09-30', 'flow_type.distribution', 1000000)",
    allowed: ['operations', 'service'],
  },
  {
    name: 'update a visible investment',
    sql: "update core.investment set is_active = true where id = '30000000-0000-4000-8000-000000000001'",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'append an audit event',
    sql: "insert into audit.event (actor_type, action, entity) values ('user', 'test', 'test')",
    allowed: ACTOR_NAMES,
  },
  {
    name: 'insert a valuation on the walled investment',
    sql: "insert into mon.valuation (investment_id, period_end, version, method, fair_value) values ('30000000-0000-4000-8000-000000000002', '2024-09-30', 1, 'valuation_method.cost', 1)",
    // Only the system actor, which promotes approved staging rows for every position (migration 0008).
    allowed: ['service'],
  },
  {
    name: 'insert a staging file',
    sql: "insert into stg.intake_file (source, file_name, content_hash) values ('accounting', 'accounting-export-2024-09-30.csv', 'fixture-hash-0002')",
    // Import is operations' and the service's; the deal team reviews what was imported (migration 0007).
    allowed: ['operations', 'service'],
  },
  {
    name: 'update the status of a staged row linked to the open investment',
    sql: "update stg.intake_row set status = 'approved' where id = '80000000-0000-4000-8000-000000000002'",
    allowed: ['operations', 'deal_team', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'update the status of a staged row linked to the walled investment',
    sql: "update stg.intake_row set status = 'approved' where id = '80000000-0000-4000-8000-000000000003'",
    // The wall on the investment is the wall on its staged row (migration 0009): only a member or
    // the system actor can act on it; everyone else is shown no such row.
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'put a staged row into the securities file of the walled position',
    sql: `insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status) values ('${ids.securitiesFileWalled}', 90, 'INV-0005|matrix', 'security_class_version', '${securitiesPayload(ids.investmentSharedWalled, 'INV-0005')}', 'new')`,
    // A row would open its file to whoever reads the row, so a file takes a row only from someone
    // who reads it, or from the system actor that stages it (migration 0060). Operations outside
    // the wall reads nothing of the walled file; the wall member is deal team, which imports nothing.
    allowed: ['service'],
  },
  {
    name: 'insert a company alias',
    sql: "insert into core.company_alias (portfolio_company_id, alias) values ('20000000-0000-4000-8000-000000000003', 'Saltmarsh Holdings Group')",
    // The system actor keeps the name a person said is the same company, once the row that
    // carries it is approved (migration 0055).
    allowed: ['operations', 'platform_admin', 'service'],
  },
  {
    name: 'insert a staged weekly value',
    sql: "insert into stg.valuation (row_no, report_date, investment_number, reported_value) values (9, '2024-07-12', 'INV-0001', 1)",
    allowed: ['operations', 'service'],
  },
  {
    name: 'update the status of a staged weekly value linked to the open investment',
    sql: "update stg.valuation set status = 'approved' where id = '80000000-0000-4000-8000-000000000005'",
    allowed: ['operations', 'deal_team', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'update the status of a staged weekly value linked to the walled investment',
    sql: "update stg.valuation set status = 'approved' where id = '80000000-0000-4000-8000-000000000006'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'acknowledge a data exception about a visible row',
    sql: "update ops.data_exception set state = 'acknowledged' where id = '90000000-0000-4000-8000-000000000001'",
    // Operations works the exception queue (docs/18 section 9, migration 0010).
    allowed: ['operations'],
  },
  {
    name: 'acknowledge a data exception about the walled row',
    sql: "update ops.data_exception set state = 'acknowledged' where id = '90000000-0000-4000-8000-000000000002'",
    // The select policy hides it from everyone outside the wall; the wall member is deal team and
    // may not update exceptions, so nobody in the fixture can (migration 0010).
    allowed: [],
  },
  {
    name: 'set the external ticket of a data exception',
    sql: "update ops.data_exception set external_ticket = 'HD-10452' where id = '90000000-0000-4000-8000-000000000003'",
    allowed: ['operations'],
  },
  {
    name: 'change what a data exception expected',
    sql: "update ops.data_exception set expected = 'something else' where id = '90000000-0000-4000-8000-000000000003'",
    // The figures an exception carries are written once by the intake that opened it (column grant).
    allowed: [],
  },
  {
    name: 'index a document',
    sql: "insert into doc.document (source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at) values ('local_folder', 'inbox/scan_0001.pdf', 'scan_0001.pdf', 'inbox', 'scan_0001', 'fixture-doc-hash-0003', 4096, '2024-08-12T09:00:00Z')",
    // The index is operations' and the service's (migration 0011).
    allowed: ['operations', 'service'],
  },
  {
    name: 'classify the document attached to the open investment',
    sql: "update doc.document set review_status = 'Classified', doc_type = 'doc_type.quarterly_letter' where id = 'a0000000-0000-4000-8000-000000000001'",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'classify the document attached to the walled investment',
    sql: "update doc.document set review_status = 'Classified', doc_type = 'doc_type.quarterly_letter' where id = 'a0000000-0000-4000-8000-000000000002'",
    // The wall on the investment is the wall on its document: everyone else is shown no such row.
    allowed: ['wall_member(deal_team)', 'service'],
  },
  // The papers of a deal (migration 0064, SEC-5.3): as any document, inside the wall of the deal.
  {
    name: 'file a document for the open deal',
    sql: `insert into doc.document (source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at, opportunity_id) values ('local_folder', 'uploads/matrix.docx', 'matrix.docx', 'uploads', 'matrix', 'matrix-hash', 4096, now(), '${ids.opportunityOpen}')`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'file a document for the walled deal',
    sql: `insert into doc.document (source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at, opportunity_id) values ('local_folder', 'uploads/matrix.docx', 'matrix.docx', 'uploads', 'matrix', 'matrix-hash', 4096, now(), '${ids.opportunityWalled}')`,
    allowed: ['service'],
  },
  {
    name: 'classify the document of the open deal',
    sql: `update doc.document set doc_type = 'doc_type.cim' where id = '${ids.documentDealOpen}'`,
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'classify the document of the walled deal',
    sql: `update doc.document set doc_type = 'doc_type.cim' where id = '${ids.documentDealWalled}'`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'move the document of the open deal to the walled one',
    sql: `update doc.document set opportunity_id = '${ids.opportunityWalled}' where id = '${ids.documentDealOpen}'`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'insert an expected document',
    sql: "insert into doc.expected_document (investment_id, period_end, doc_type, due_date) values ('30000000-0000-4000-8000-000000000001', '2024-09-30', 'doc_type.quarterly_financials', '2024-11-14')",
    allowed: ['operations', 'service'],
  },
  {
    name: 'insert an expected document on the walled investment',
    sql: "insert into doc.expected_document (investment_id, period_end, doc_type, due_date) values ('30000000-0000-4000-8000-000000000002', '2024-09-30', 'doc_type.quarterly_financials', '2024-11-14')",
    // Operations outside the wall cannot attach a row to a position it cannot see; the service can.
    allowed: ['service'],
  },
  {
    name: 'queue an extraction run on the open document',
    sql: "insert into doc.extraction_run (document_id, investment_id, period_end, schema_id, prompt_id, prompt_version) values ('a0000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', '2024-06-30', 'quarterly_financials', 'quarterly_extraction', '1')",
    allowed: ['operations', 'service'],
  },
  {
    name: 'approve the extraction run on the open investment',
    sql: "update doc.extraction_run set approved_by = '10000000-0000-4000-8000-000000000002', approved_at = now() where id = 'a0000000-0000-4000-8000-000000000005'",
    // The deal team approves what it reviewed; operations and the service drive the run.
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'approve the extraction run on the walled investment',
    sql: "update doc.extraction_run set approved_by = '10000000-0000-4000-8000-000000000008', approved_at = now() where id = 'a0000000-0000-4000-8000-000000000006'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'insert an extracted value',
    sql: "insert into stg.extracted_value (run_id, investment_id, field, value, unit, page, quote, confidence) values ('a0000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000001', 'ev', '360.00', 'USD_M', 2, 'Enterprise value 360.00', 0.9)",
    // Only the system actor writes what a model answered (SEC-9.1).
    allowed: ['service'],
  },
  {
    name: 'record a decision on an extracted value of the open run',
    sql: "update stg.extracted_value set decision = 'accepted', reviewer_id = '10000000-0000-4000-8000-000000000002', decided_at = now() where id = 'a0000000-0000-4000-8000-000000000008'",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'record an edit with its own unit on an extracted value of the open run',
    sql: "update stg.extracted_value set decision = 'edited', edited_value = '30000', edited_unit = 'USD_K', reviewer_id = '10000000-0000-4000-8000-000000000002', decided_at = now() where id = 'a0000000-0000-4000-8000-000000000008'",
    // The edit keeps its own unit beside the model's (migration 0012), under the same review policy.
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'record a decision on an extracted value of the walled run',
    sql: "update stg.extracted_value set decision = 'accepted', reviewer_id = '10000000-0000-4000-8000-000000000008', decided_at = now() where id = 'a0000000-0000-4000-8000-00000000000a'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  // The Phase 3 controls (migration 0013).
  {
    name: 'propose a wire instruction version on the open investment',
    sql: `insert into mon.wire_instruction (investment_id, counterparty_name, version, bank_details_enc, bank_details_masked, proposed_by) values ('30000000-0000-4000-8000-000000000001', 'Harborlight Fund IV', 3, '${encryptBankDetails(fixtureCipher, FIXTURE_BANK_DETAILS)}', '${maskBankDetails(FIXTURE_BANK_DETAILS)}', '10000000-0000-4000-8000-000000000003')`,
    // The register is operations' and the system actor's (SEC-12.2).
    allowed: ['operations', 'service'],
  },
  {
    name: 'record the callback on the proposed wire instruction',
    sql: "update mon.wire_instruction set state = 'Verified', callback_by = '10000000-0000-4000-8000-000000000009', callback_at = now(), callback_number_source = 'prior_instruction', callback_result = 'confirmed', verified_at = now() where id = 'b0000000-0000-4000-8000-000000000013'",
    // Operations and approvers verify; auditors and platform admins read the register only.
    allowed: ['operations', 'approver', 'service'],
  },
  {
    name: 'draft a trade ticket on the open distribution notice',
    sql: "insert into mon.trade_ticket (capital_notice_id, amount, funding_date, prepared_by) values ('b0000000-0000-4000-8000-00000000001a', 500000, '2024-10-15', '10000000-0000-4000-8000-000000000003')",
    allowed: ['operations', 'service'],
  },
  {
    name: 'move the funding date of the ticket on the open notice',
    sql: "update mon.trade_ticket set funding_date = '2024-09-16' where id = 'b0000000-0000-4000-8000-000000000016'",
    allowed: ['operations', 'approver', 'service'],
  },
  {
    name: 'approve the drafted ticket on the walled notice',
    sql: "update mon.trade_ticket set state = 'Approved', approved_by = '10000000-0000-4000-8000-000000000004', approved_at = now(), wire_instruction_id = 'b0000000-0000-4000-8000-000000000012' where id = 'b0000000-0000-4000-8000-000000000017'",
    // The ticket follows its notice into the wall; the wall member is deal team and may not approve.
    allowed: ['service'],
  },
  {
    name: 'submit a change request on the open investment',
    sql: "insert into mon.deal_change_request (investment_id, change_type, effective_date, summary, submitted_by) values ('30000000-0000-4000-8000-000000000001', 'change_type.name_change', '2024-09-01', 'Company renamed after the merger', '10000000-0000-4000-8000-000000000002')",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'submit a change request on the walled investment',
    sql: "insert into mon.deal_change_request (investment_id, change_type, effective_date, summary, submitted_by) values ('30000000-0000-4000-8000-000000000002', 'change_type.name_change', '2024-09-01', 'Company renamed after the merger', '10000000-0000-4000-8000-000000000008')",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'route the change request on the open investment',
    sql: "update mon.deal_change_request set state = 'Routed', owner_id = '10000000-0000-4000-8000-000000000003' where id = 'b0000000-0000-4000-8000-000000000018'",
    // Operations works the request (docs/18 section 8).
    allowed: ['operations', 'service'],
  },
  {
    name: 'create an opportunity',
    sql: "insert into deal.opportunity (name, company_name, sponsor_id, deal_type, received_date) values ('Project Driftwood', 'Driftwood Logistics', '20000000-0000-4000-8000-000000000001', 'deal_type.co_invest_equity', '2024-10-01')",
    allowed: ['deal_team', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'set the target commitment of the open opportunity',
    sql: "update deal.opportunity set target_commitment = 15000000 where id = 'b0000000-0000-4000-8000-000000000001'",
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'set the target commitment of the walled opportunity',
    sql: "update deal.opportunity set target_commitment = 9000000 where id = 'b0000000-0000-4000-8000-000000000002'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'record a stage change on the open opportunity',
    sql: "insert into deal.opportunity_stage_history (opportunity_id, from_stage, to_stage, command, changed_by) values ('b0000000-0000-4000-8000-000000000001', 'Closing', 'Closed', 'advance', '10000000-0000-4000-8000-000000000002')",
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'record a stage change on the walled opportunity',
    sql: "insert into deal.opportunity_stage_history (opportunity_id, from_stage, to_stage, command, changed_by) values ('b0000000-0000-4000-8000-000000000002', 'Closing', 'Closed', 'advance', '10000000-0000-4000-8000-000000000008')",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'rewrite a stage history row',
    sql: "update deal.opportunity_stage_history set reason = 'rewritten' where id = 'b0000000-0000-4000-8000-000000000003'",
    // Append-only: no update is granted to anyone.
    allowed: [],
  },
  {
    name: 'add a diligence task on the open opportunity',
    sql: "insert into deal.diligence_task (opportunity_id, workstream, title) values ('b0000000-0000-4000-8000-000000000001', 'diligence_workstream.tax', 'Tax structuring memo')",
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'complete the diligence task on the walled opportunity',
    sql: "update deal.diligence_task set status = 'done' where id = 'b0000000-0000-4000-8000-000000000006'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'record an IC decision on the open opportunity',
    sql: "insert into deal.ic_decision (opportunity_id, decision_date, decision, recorded_by) values ('b0000000-0000-4000-8000-000000000001', '2024-10-20', 'deferred', '10000000-0000-4000-8000-000000000004')",
    allowed: ['approver', 'service'],
  },
  {
    name: 'change an IC decision',
    sql: "update deal.ic_decision set decision = 'declined' where id = 'b0000000-0000-4000-8000-000000000007'",
    // A decision is never edited: a new row supersedes it.
    allowed: [],
  },
  {
    // The third client: the fixture already holds a line for each of the other two (migration 0017).
    name: 'add a client allocation on the open opportunity',
    sql: "insert into deal.allocation (opportunity_id, vehicle_id, client_id, requested) values ('b0000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000005', '40000000-0000-4000-8000-000000000003', 6000000)",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'set the received amount of the Client Beta line on the open opportunity',
    sql: "update deal.allocation set received = 4000000 where id = 'b0000000-0000-4000-8000-00000000001e'",
    // The writers read every client line, so none is left out of a write (migration 0017).
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'delete the Client Alpha line on the open opportunity',
    sql: "delete from deal.allocation where id = 'b0000000-0000-4000-8000-00000000001d'",
    // Investor relations (A) reads this line and still may not write it.
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'delete the allocation on the open opportunity',
    sql: "delete from deal.allocation where id = 'b0000000-0000-4000-8000-000000000009'",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'delete the allocation on the walled opportunity',
    sql: "delete from deal.allocation where id = 'b0000000-0000-4000-8000-00000000000a'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'open a closing on the open investment',
    sql: "insert into deal.closing (investment_id, close_date, commitment_amount) values ('30000000-0000-4000-8000-000000000001', '2022-03-15', 30000000)",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'confirm the closing of the open opportunity',
    sql: "update deal.closing set state = 'OpsConfirmed', ops_confirmed_by = '10000000-0000-4000-8000-000000000003', ops_confirmed_at = now() where id = 'b0000000-0000-4000-8000-00000000000c'",
    // Operations confirms (docs/04 M8).
    allowed: ['operations', 'service'],
  },
  {
    name: 'confirm the closing of the walled opportunity',
    sql: "update deal.closing set state = 'OpsConfirmed', ops_confirmed_by = '10000000-0000-4000-8000-000000000003', ops_confirmed_at = now() where id = 'b0000000-0000-4000-8000-00000000000d'",
    allowed: ['service'],
  },
  {
    name: 'receive the checklist item of the open closing',
    sql: "update deal.closing_item set status = 'received', document_id = 'a0000000-0000-4000-8000-000000000001' where id = 'b0000000-0000-4000-8000-00000000000e'",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'receive the checklist item of the walled closing',
    sql: "update deal.closing_item set status = 'received', document_id = 'a0000000-0000-4000-8000-000000000002' where id = 'b0000000-0000-4000-8000-00000000000f'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'add a legal term on the open closing',
    sql: `insert into deal.legal_term (closing_id, term_type, value) values ('b0000000-0000-4000-8000-00000000000c', 'legal_term_type.mfn', '{"granted": true}')`,
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'confirm the legal term of the walled closing',
    sql: "update deal.legal_term set status = 'confirmed', confirmed_by = '10000000-0000-4000-8000-000000000008', confirmed_at = now() where id = 'b0000000-0000-4000-8000-000000000011'",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  // The walls (migration 0016): the system step carries a wall to a position and to nothing else.
  {
    name: 'put the open investment behind the second wall',
    sql: "insert into core.walled_record (wall_id, entity, entity_id) values ('60000000-0000-4000-8000-000000000002', 'investment', '30000000-0000-4000-8000-000000000001')",
    allowed: ['approver', 'platform_admin', 'service'],
  },
  {
    name: 'put the open opportunity behind the second wall',
    sql: "insert into core.walled_record (wall_id, entity, entity_id) values ('60000000-0000-4000-8000-000000000002', 'opportunity', 'b0000000-0000-4000-8000-000000000001')",
    allowed: ['approver', 'platform_admin'],
  },
  {
    name: 'take the walled investment out from behind the second wall',
    sql: "delete from core.walled_record where wall_id = '60000000-0000-4000-8000-000000000002' and entity = 'investment' and entity_id = '30000000-0000-4000-8000-000000000002'",
    allowed: ['approver', 'platform_admin'],
  },
  // The review fixes (migration 0014).
  {
    name: 'work the quarter-end exception about the open change request',
    sql: "update ops.data_exception set state = 'acknowledged' where id = 'b0000000-0000-4000-8000-00000000001b'",
    allowed: ['operations'],
  },
  {
    name: 'work the quarter-end exception about the walled change request',
    sql: "update ops.data_exception set state = 'acknowledged' where id = 'b0000000-0000-4000-8000-00000000001c'",
    // Hidden from everyone outside the wall (migration 0014); the wall member is deal team and may
    // not work the queue, so nobody in the fixture can.
    allowed: [],
  },
  // Reporting packages (migration 0019, docs/18 section 5).
  {
    name: 'prepare a reporting package for client Alpha',
    sql: "insert into rpt.package (client_id, period_end, as_of, basis, label, prepared_by) values ('40000000-0000-4000-8000-000000000001', '2024-09-30', '2024-11-08', 'net', 'preliminary', '10000000-0000-4000-8000-000000000005')",
    // Investor relations entitled to the client, or the system actor.
    allowed: ['investor_relations(A)', 'service'],
  },
  {
    name: 'prepare a reporting package for client Beta',
    sql: "insert into rpt.package (client_id, period_end, as_of, basis, label, prepared_by) values ('40000000-0000-4000-8000-000000000002', '2024-09-30', '2024-11-08', 'net', 'preliminary', '10000000-0000-4000-8000-000000000005')",
    // Investor relations (A) is not entitled to Beta.
    allowed: ['service'],
  },
  {
    name: 'move the reporting package of client Alpha on',
    sql: "update rpt.package set label = 'preliminary' where id = 'c0000000-0000-4000-8000-000000000001'",
    // The roles the state machine names, each within the clients it reads.
    allowed: ['operations', 'approver', 'investor_relations(A)', 'service'],
  },
  {
    name: 'move the reporting package of client Beta on',
    sql: "update rpt.package set label = 'preliminary' where id = 'c0000000-0000-4000-8000-000000000002'",
    allowed: ['operations', 'approver', 'service'],
  },
  {
    name: 'move the reporting package that holds a walled position on',
    sql: "update rpt.package set label = 'preliminary' where id = 'c0000000-0000-4000-8000-000000000006'",
    // A person who cannot read a package cannot move it (migration 0027): operations, the
    // approver and investor relations (A) are outside the wall, and the wall member is deal
    // team, which moves no package.
    allowed: ['service'],
  },
  {
    name: 'record a QA finding on the package of client Alpha',
    sql: "insert into rpt.qa_result (package_id, run_no, rule, entity_ref, passed, detail) values ('c0000000-0000-4000-8000-000000000001', 2, 'QA-LBL-01', 'status', true, 'The package is labelled final.')",
    // The QA step is the system actor's; no person types a finding.
    allowed: ['service'],
  },
  {
    name: 'override a failed QA finding on the package of client Alpha',
    sql: "update rpt.qa_result set override_reason = 'Agreed with the client', approver_id = '10000000-0000-4000-8000-000000000004', overridden_at = now() where id = 'c0000000-0000-4000-8000-000000000003'",
    allowed: ['approver', 'service'],
  },
  // The kept file (migration 0028, docs/18 section 18): made by the system step of an approval
  // and by nobody else, and never changed or deleted by anyone.
  {
    name: 'keep a second file for the Approved package of client Alpha',
    sql: `insert into rpt.report_file (package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values ('${ids.packageApprovedA}', ${fixtureFileValues('2023-q3-gross-v1-summary.xlsx', { code: 'client_quarterly_summary' })})`,
    // The approver who approves the package does not write its file: the system step does.
    allowed: ['service'],
  },
  {
    // A file of one vehicle of the package (migration 0031) is written as any kept file is.
    name: 'keep a document for one vehicle of the Approved package of client Alpha',
    sql: `insert into rpt.report_file (package_id, vehicle_ref, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values ('${ids.packageApprovedA}', '1', ${fixtureFileValues('2023-q3-gross-v1-vehicle-1.docx', { code: 'vehicle_quarterly_document' }).replace(", 'xlsx', ", ", 'docx', ")})`,
    allowed: ['service'],
  },
  {
    name: 'change the kept file of client Alpha',
    sql: `update rpt.report_file set file_name = 'renamed.xlsx' where id = '${ids.reportFileA}'`,
    allowed: [],
  },
  {
    name: 'delete the kept file of client Alpha',
    sql: `delete from rpt.report_file where id = '${ids.reportFileA}'`,
    allowed: [],
  },
  // The weekly issue (the weekly issue migration, docs/18 section 23): issued by operations, in the
  // issuer's own name, with no count of the positions on record (migration 0039 refuses one from
  // every request's role), and never changed or deleted by anyone.
  {
    name: 'issue the weekly report',
    sql: `insert into rpt.weekly_issue (as_of, period_end, version, content, content_hash, positions_held, positions_on_record, issued_by, issued_at) values ('${FIXTURE_ISSUE.asOf}', '${FIXTURE_ISSUE.periodEnd}', 3, '${fixtureIssueContent(['INV-0001'])}', '${FIXTURE_ISSUE.contentHash}', 1, null, pb.current_user_id(), now())`,
    allowed: ['operations'],
  },
  {
    name: 'change an issued weekly report',
    sql: `update rpt.weekly_issue set positions_on_record = 9 where id = '${ids.weeklyIssueOpen}'`,
    allowed: [],
  },
  {
    name: 'delete an issued weekly report',
    sql: `delete from rpt.weekly_issue where id = '${ids.weeklyIssueOpen}'`,
    allowed: [],
  },
  // The underwritten base cases (migrations 0021 and 0022, docs/18 section 13). The policies say
  // who may write at all: the deal team records a case, the deal team and approvers move a case
  // on, each on a position they can see, and a plan point is written by the deal team member the
  // Draft names as the last person to change its figures. Which of them may send which command
  // is the state machine's. The system actor reads every case and writes none.
  {
    name: 'record a draft base case on the open investment',
    sql: "insert into mon.underwriting_case (investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic, gross_irr, revision_reason, entered_by) values ('30000000-0000-4000-8000-000000000001', 2, 'equity', '2024-06-30', '2028-06-30', 11.5, 2.4, 0.19, 'Re-underwritten after the add-on acquisition', pb.current_user_id())",
    allowed: ['deal_team', 'wall_member(deal_team)'],
  },
  {
    name: 'record a draft base case on the walled investment',
    // One Draft per position: whoever can withdraw the Draft waiting there does so first. Outside
    // the wall that touches no row, and the insert is refused on the position itself.
    before:
      "update mon.underwriting_case set state = 'Withdrawn', withdrawn_reason = 'Replaced by a new draft' where id = 'd0000000-0000-4000-8000-000000000003'",
    sql: "insert into mon.underwriting_case (investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic, gross_irr, revision_reason, entered_by) values ('30000000-0000-4000-8000-000000000002', 3, 'equity', '2025-06-30', '2030-06-30', 10, 1.9, 0.14, 'Re-underwritten after the second year', pb.current_user_id())",
    // Inside the wall only: the deal team outside it is refused, and so is the system actor,
    // which sees the position and is not deal team.
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'withdraw the confirmed base case of the open investment',
    sql: "update mon.underwriting_case set state = 'Withdrawn', withdrawn_reason = 'Confirmed against the wrong model' where id = 'd0000000-0000-4000-8000-000000000001'",
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)'],
  },
  {
    name: 'edit the draft base case on the walled investment',
    sql: "update mon.underwriting_case set gross_moic = 2.1, entered_by = pb.current_user_id(), entered_at = now() where id = 'd0000000-0000-4000-8000-000000000003'",
    // Inside the wall only: the deal team and the approver outside it are shown no such row, and
    // the system actor, which sees it, is neither deal team nor approver.
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'confirm the draft base case on the walled investment',
    sql: "update mon.underwriting_case set state = 'Confirmed', confirmed_by = pb.current_user_id(), confirmed_at = now() where id = 'd0000000-0000-4000-8000-000000000003'",
    allowed: ['wall_member(deal_team)'],
  },
  // A plan point is written by the person who last changed the figures of its Draft (migration
  // 0022), so each writer claims the Draft first, as an edit through the API does. Nobody in the
  // fixture is that person without claiming it: the three rows after these say so.
  {
    name: 'add a plan point to the draft base case on the walled investment, having claimed it',
    before: CLAIM_WALLED_DRAFT,
    sql: "insert into mon.underwriting_case_point (case_id, period_end, revenue_ltm, ebitda_ltm, net_debt) values ('d0000000-0000-4000-8000-000000000003', '2026-06-30', 95000000, 20000000, 52000000)",
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'change a plan point of the draft base case on the walled investment, having claimed it',
    before: CLAIM_WALLED_DRAFT,
    sql: "update mon.underwriting_case_point set net_debt = 61000000 where id = 'd0000000-0000-4000-8000-000000000004'",
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'delete a plan point of the draft base case on the walled investment, having claimed it',
    before: CLAIM_WALLED_DRAFT,
    sql: "delete from mon.underwriting_case_point where id = 'd0000000-0000-4000-8000-000000000004'",
    // Points are replaced as a set while the case is a Draft.
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'add a plan point to a draft base case somebody else entered',
    sql: "insert into mon.underwriting_case_point (case_id, period_end, revenue_ltm, ebitda_ltm, net_debt) values ('d0000000-0000-4000-8000-000000000003', '2026-06-30', 95000000, 20000000, 52000000)",
    // The person who entered it is outside the wall and cannot see it; the wall member can see
    // it and did not enter it.
    allowed: [],
  },
  {
    name: 'change a plan point of a draft base case somebody else entered',
    sql: "update mon.underwriting_case_point set net_debt = 61000000 where id = 'd0000000-0000-4000-8000-000000000004'",
    allowed: [],
  },
  {
    name: 'delete a plan point of a draft base case somebody else entered',
    sql: "delete from mon.underwriting_case_point where id = 'd0000000-0000-4000-8000-000000000004'",
    allowed: [],
  },
  {
    name: 'delete a base case',
    sql: "delete from mon.underwriting_case where id = 'd0000000-0000-4000-8000-000000000003'",
    // A case is withdrawn, never deleted: no delete is granted to anyone.
    allowed: [],
  },
  // Valuation suggestions (migration 0023, docs/18 section 14). Only the system actor writes
  // one. A person in operations accepts or dismisses, the system actor supersedes, each on a
  // position they can see, and neither can take the other's decision: the two update policies
  // judge the row as it will be. The figures of a suggestion are not granted for update at all.
  {
    name: 'write a valuation suggestion for the next quarter of the open investment',
    sql: `insert into mon.valuation_suggestion (investment_id, period_end, basis, method, reason_code, workings, source_document_id, extraction_run_id, calc_version) values ('30000000-0000-4000-8000-000000000001', '2024-12-31', 'capital_account_balance', 'valuation_method.sponsor_mark', 'no_ending_balance', '{"inputs": []}', 'e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000003', 'matrix')`,
    allowed: ['service'],
  },
  {
    name: 'dismiss the open suggestion on the open investment',
    sql: `update mon.valuation_suggestion set state = 'Dismissed', decision_reason = 'The statement is for another vehicle', ${SUGGESTION_DECIDED} where id = 'e0000000-0000-4000-8000-000000000008'`,
    allowed: ['operations'],
  },
  {
    name: 'accept the open suggestion on the open investment onto a draft valuation',
    // Whoever may open a draft valuation does so first (operations and the system actor); for
    // everyone else that insert is refused. The system actor is then refused the acceptance.
    before:
      "insert into mon.valuation (id, investment_id, period_end, version, method, fair_value) values ('e0000000-0000-4000-8000-00000000000a', '30000000-0000-4000-8000-000000000001', '2024-09-30', 1, 'valuation_method.sponsor_mark', 46500000)",
    sql: `update mon.valuation_suggestion set state = 'Accepted', valuation_id = 'e0000000-0000-4000-8000-00000000000a', ${SUGGESTION_DECIDED} where id = 'e0000000-0000-4000-8000-000000000008'`,
    allowed: ['operations'],
  },
  {
    name: 'supersede the open suggestion on the open investment',
    sql: `update mon.valuation_suggestion set state = 'Superseded', superseded_reason = 'mark_locked', ${SUGGESTION_DECIDED} where id = 'e0000000-0000-4000-8000-000000000008'`,
    allowed: ['service'],
  },
  {
    name: 'dismiss the open suggestion on the walled investment',
    sql: `update mon.valuation_suggestion set state = 'Dismissed', decision_reason = 'The statement is for another vehicle', ${SUGGESTION_DECIDED} where id = 'e0000000-0000-4000-8000-000000000009'`,
    // Nobody in the fixture: operations is outside the wall and is shown no such row, the wall
    // member is deal team, and the system actor, which sees it, decides nothing for a person.
    allowed: [],
  },
  {
    name: 'supersede the open suggestion on the walled investment',
    sql: `update mon.valuation_suggestion set state = 'Superseded', superseded_reason = 'position_closed', ${SUGGESTION_DECIDED} where id = 'e0000000-0000-4000-8000-000000000009'`,
    allowed: ['service'],
  },
  {
    name: 'rewrite the value of the open suggestion on the open investment',
    sql: "update mon.valuation_suggestion set suggested_value = 50000000 where id = 'e0000000-0000-4000-8000-000000000008'",
    // Only the decision columns are granted for update (column grant).
    allowed: [],
  },
  {
    name: 'move the open suggestion on the open investment to another position',
    sql: "update mon.valuation_suggestion set investment_id = '30000000-0000-4000-8000-000000000002' where id = 'e0000000-0000-4000-8000-000000000008'",
    allowed: [],
  },
  {
    name: 'delete a valuation suggestion',
    sql: "delete from mon.valuation_suggestion where id = 'e0000000-0000-4000-8000-000000000008'",
    // A suggestion is dismissed or superseded, never deleted: no delete is granted to anyone.
    allowed: [],
  },
  // The position of a pooled commitment (migration 0025). Writing a commitment is operations' and
  // the system actor's, as before. A commitment that names a walled position is shown only inside
  // the wall, so operations outside it changes nothing on it and books nothing against it; the
  // wall member is deal team and writes no commitment, notice or cash flow anywhere.
  {
    name: 'change the amount of the pooled commitment',
    sql: "update core.commitment set amount = 26000000 where id = '50000000-0000-4000-8000-000000000001'",
    allowed: ['operations', 'service'],
  },
  {
    name: 'change the amount of the commitment whose position is walled',
    sql: "update core.commitment set amount = 13000000 where id = 'f0000000-0000-4000-8000-000000000004'",
    allowed: ['service'],
  },
  {
    name: 'record a notice on the commitment whose position is walled',
    sql: "insert into mon.capital_notice (notice_type, vehicle_id, commitment_id, issue_date, due_date, amount) values ('notice_type.capital_call', '20000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000004', '2024-10-01', '2024-10-15', 600000)",
    allowed: ['service'],
  },
  {
    name: 'book a cash flow on the commitment whose position is walled',
    sql: "insert into mon.cash_flow (commitment_id, flow_date, flow_type, amount) values ('f0000000-0000-4000-8000-000000000004', '2024-10-15', 'flow_type.contribution', -600000)",
    allowed: ['service'],
  },
  {
    name: 'book a cash flow on the pooled commitment',
    sql: "insert into mon.cash_flow (commitment_id, flow_date, flow_type, amount) values ('50000000-0000-4000-8000-000000000001', '2024-10-15', 'flow_type.contribution', -600000)",
    allowed: ['operations', 'service'],
  },
  // Contacts and interactions (docs/04 M6). The system actor maintains contacts and never
  // captures: capture is a signed-in person's own act, after that person opted in.
  {
    name: 'insert a contact at the open sponsor',
    sql: "insert into rel.contact (sponsor_id, full_name, email) values ('20000000-0000-4000-8000-000000000001', 'Ines Varga', 'ines.varga@harborlight.example')",
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'insert a contact at the walled sponsor',
    sql: "insert into rel.contact (sponsor_id, full_name, email) values ('e1000000-0000-4000-8000-000000000001', 'Ines Varga', 'ines.varga@kestrelpoint.example')",
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'opt in to capture as themselves',
    before: 'delete from rel.capture_optin where user_id = pb.current_user_id()',
    sql: "insert into rel.capture_optin (user_id, scopes) values (pb.current_user_id(), '{mail}')",
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)'],
  },
  {
    name: 'opt the approver in',
    sql: "insert into rel.capture_optin (user_id, scopes) values ('10000000-0000-4000-8000-000000000004', '{mail}')",
    // Only the approver: an opt-in is never given on another person's behalf.
    allowed: ['approver'],
  },
  {
    name: 'capture an interaction as themselves',
    sql: "insert into rel.interaction (sponsor_id, type, occurred_at, subject_hash, captured_by, source_message_id) values ('20000000-0000-4000-8000-000000000001', 'email', '2024-10-01T10:00:00Z', repeat('c', 64), pb.current_user_id(), 'matrix-message')",
    // The two people who have opted in; operations and the approver have the role and no opt-in.
    allowed: ['deal_team', 'wall_member(deal_team)'],
  },
  {
    name: "capture an interaction in the deal team's name",
    sql: "insert into rel.interaction (sponsor_id, type, occurred_at, subject_hash, captured_by, source_message_id) values ('20000000-0000-4000-8000-000000000001', 'email', '2024-10-01T10:00:00Z', repeat('c', 64), '10000000-0000-4000-8000-000000000002', 'matrix-message')",
    allowed: ['deal_team'],
  },
  {
    name: 'remove the interaction the deal team captured',
    sql: "update rel.interaction set removed_at = now(), ai_summary = null, subject_hash = null where id = 'e1000000-0000-4000-8000-000000000004'",
    allowed: ['deal_team'],
  },
  {
    name: 'add an attendee to the interaction the deal team captured',
    sql: "insert into rel.interaction_attendee (interaction_id, sponsor_id, user_id) values ('e1000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003')",
    allowed: ['deal_team'],
  },
  {
    name: 'delete an interaction',
    sql: "delete from rel.interaction where id = 'e1000000-0000-4000-8000-000000000004'",
    // Removal is an update that keeps the message id, so nobody holds the delete grant.
    allowed: [],
  },
  // What a person writes down by hand (migration 0064, decision 0041 D24): in their own name, with
  // no opt-in, inside the walls of the sponsor and of the deal. Only its writer corrects it.
  {
    name: 'write down a call as themselves',
    sql: `insert into rel.interaction (sponsor_id, type, occurred_at, note, captured_by) values ('${ids.sponsor}', 'call', '2024-10-01T12:00:00Z', 'They will send the letter.', pb.current_user_id())`,
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)'],
  },
  {
    name: "write down a call in the deal team's name",
    sql: `insert into rel.interaction (sponsor_id, type, occurred_at, note, captured_by) values ('${ids.sponsor}', 'call', '2024-10-01T12:00:00Z', 'They will send the letter.', '${ids.users.dealTeam}')`,
    allowed: ['deal_team'],
  },
  {
    name: 'write down a call about the walled deal',
    sql: `insert into rel.interaction (sponsor_id, opportunity_id, type, occurred_at, note, captured_by) values ('${ids.sponsor}', '${ids.opportunityWalled}', 'call', '2024-10-01T12:00:00Z', 'They will send the letter.', pb.current_user_id())`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'write down a call about the walled position',
    sql: `insert into rel.interaction (sponsor_id, investment_id, type, occurred_at, note, captured_by) values ('${ids.sponsor}', '${ids.investmentWalled}', 'call', '2024-10-01T12:00:00Z', 'They will send the letter.', pb.current_user_id())`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'correct the note the deal team wrote',
    sql: `update rel.interaction set note = 'The sponsor expects to sign in November.' where id = '${ids.noteDealOpen}'`,
    allowed: ['deal_team'],
  },
  {
    name: 'correct the note the wall member wrote',
    sql: `update rel.interaction set note = 'The seller asked for a longer exclusivity.' where id = '${ids.noteDealWalled}'`,
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'add a next step to the open note',
    sql: `insert into ops.task (regarding_entity, regarding_id, title) values ('rel.interaction', '${ids.noteDealOpen}', 'Call again')`,
    // Investor relations write tasks and read no note, so they add none to one.
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'add a next step to the walled note',
    sql: `insert into ops.task (regarding_entity, regarding_id, title) values ('rel.interaction', '${ids.noteDealWalled}', 'Call again')`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'finish the next step of the walled note',
    sql: `update ops.task set state = 'done' where id = '${ids.nextStepWalled}'`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  // The disclosure library (migration 0034, docs/18 section 20, SEC-5.6, SEC-9.1). Investor
  // relations write a Draft in their own name; an approver approves another person's Draft or
  // retires an Approved version. Nobody writes a version of origin reference or an Approved
  // version, changes the wording or the origin of a version, moves a Retired one or deletes one.
  {
    name: 'write a Draft disclosure version in their own name',
    sql: `insert into rpt.disclosure (code, version, text, effective_from, applies_to, written_by) values ('no_mark', 2, 'Not calculable: no locked mark on or before the quarter end.', '2025-01-01', '${PACKAGE_NOTE_SCOPE}', pb.current_user_id())`,
    allowed: ['investor_relations(A)'],
  },
  {
    name: "write a Draft disclosure version in the approver's name",
    sql: `insert into rpt.disclosure (code, version, text, effective_from, applies_to, written_by) values ('no_mark', 2, 'Not calculable: no locked mark on or before the quarter end.', '2025-01-01', '${PACKAGE_NOTE_SCOPE}', '10000000-0000-4000-8000-000000000004')`,
    allowed: [],
  },
  {
    name: 'write a disclosure version of origin reference',
    sql: `insert into rpt.disclosure (code, version, text, effective_from, applies_to, state, origin) values ('no_mark', 2, 'Not calculable: no locked mark on or before the quarter end.', '2025-01-01', '${PACKAGE_NOTE_SCOPE}', 'Approved', 'reference')`,
    allowed: [],
  },
  {
    name: 'write an Approved disclosure version',
    sql: `insert into rpt.disclosure (code, version, text, effective_from, applies_to, state, written_by, approved_by, approved_at) values ('no_mark', 2, 'Not calculable: no locked mark on or before the quarter end.', '2025-01-01', '${PACKAGE_NOTE_SCOPE}', 'Approved', pb.current_user_id(), '10000000-0000-4000-8000-000000000004', now())`,
    allowed: [],
  },
  {
    name: 'approve the Draft of classification once its reference version is retired',
    before:
      "update rpt.disclosure set state = 'Retired', effective_to = '2024-06-30' where code = 'classification' and version = 1",
    sql: `update rpt.disclosure set state = 'Approved', approved_by = pb.current_user_id(), approved_at = now() where id = '${ids.disclosureClassificationDraft}'`,
    allowed: ['approver'],
  },
  {
    name: 'retire a reference disclosure version with an end date',
    sql: "update rpt.disclosure set state = 'Retired', effective_to = '2030-12-31' where code = 'no_mark' and version = 1",
    allowed: ['approver'],
  },
  {
    name: 'change the text of a disclosure version',
    sql: "update rpt.disclosure set text = 'Not calculable this quarter.' where code = 'no_mark' and version = 1",
    allowed: [],
  },
  {
    name: 'make a written disclosure version one of origin reference',
    sql: `update rpt.disclosure set origin = 'reference', written_by = null where id = '${ids.disclosureBasisGrossV2}'`,
    allowed: [],
  },
  {
    name: 'move a Retired disclosure version',
    sql: "update rpt.disclosure set state = 'Approved', effective_to = null where code = 'basis_gross' and version = 1",
    allowed: [],
  },
  {
    name: 'delete a disclosure version',
    sql: `delete from rpt.disclosure where id = '${ids.disclosureClassificationDraft}'`,
    allowed: [],
  },
  // Report overrides (migration 0036, docs/18 section 19, SEC-5.2, SEC-5.6): set and withdrawn
  // by investor relations entitled to the client, in their own name, on a package they read.
  // Nobody else writes one, nobody sets a withdrawn one again or changes what was set, and
  // nobody deletes one.
  {
    name: 'set an override on the Draft package of client Alpha in their own name',
    sql: `insert into rpt.override (package_id, element_id, value, reason, set_by) values ('${ids.packageDraftA}', 'realization:INV-0001', 'partial', 'The sponsor sold part of the holding in the quarter.', pb.current_user_id())`,
    allowed: ['investor_relations(A)'],
  },
  {
    name: "set an override on the Draft package of client Alpha in the approver's name",
    sql: `insert into rpt.override (package_id, element_id, value, reason, set_by) values ('${ids.packageDraftA}', 'realization:INV-0001', 'partial', 'The sponsor sold part of the holding in the quarter.', '${ids.users.approver}')`,
    allowed: [],
  },
  {
    name: 'set an override on the package of client Beta',
    sql: `insert into rpt.override (package_id, element_id, value, reason, set_by) values ('${ids.packageB}', 'realization:INV-0001', 'full', 'The company was sold after the quarter end.', pb.current_user_id())`,
    // Investor relations (A) is not entitled to Beta.
    allowed: [],
  },
  {
    name: 'set an override on the package that holds a walled position',
    sql: `insert into rpt.override (package_id, element_id, value, reason, set_by) values ('${ids.packageWalledA}', 'realization:INV-0002', 'full', 'The company was sold after the quarter end.', pb.current_user_id())`,
    // Investor relations (A) does not read the package (migration 0027), so it writes nothing on it.
    allowed: [],
  },
  {
    name: 'withdraw the live override on the package of client Alpha in their own name',
    sql: `update rpt.override set withdrawn_by = pb.current_user_id(), withdrawn_at = now(), withdraw_reason = 'The sale still waits for the regulator.' where id = '${ids.overrideLiveA}'`,
    allowed: ['investor_relations(A)'],
  },
  {
    name: "withdraw the live override on the package of client Alpha in the approver's name",
    sql: `update rpt.override set withdrawn_by = '${ids.users.approver}', withdrawn_at = now(), withdraw_reason = 'The sale still waits for the regulator.' where id = '${ids.overrideLiveA}'`,
    allowed: [],
  },
  {
    name: 'set a withdrawn override again',
    sql: `update rpt.override set withdrawn_by = null, withdrawn_at = null, withdraw_reason = null where id = '${ids.overrideWithdrawnA}'`,
    // A new override is a new row.
    allowed: [],
  },
  {
    name: 'change the value of a live override',
    sql: `update rpt.override set value = 'full' where id = '${ids.overrideLiveA}'`,
    allowed: [],
  },
  {
    name: 'delete an override',
    sql: `delete from rpt.override where id = '${ids.overrideWithdrawnA}'`,
    allowed: [],
  },
  // The approved statistics register (migration 0037, docs/18 section 21, SEC-5.6, SEC-9.1).
  // Investor relations propose a statistic in their own name; an approver who did not propose it
  // approves it, or withdraws a Proposed or Approved one with a reason, in their own name. Nobody
  // writes one in another state, changes a figure, moves a Withdrawn one or deletes one.
  {
    name: 'propose a statistic in their own name',
    sql: `insert into rpt.approved_statistic (name, query_code, value, unit, as_of, expires_at, proposed_by, proposed_at) values ('co_investments_completed', 'co_investments_completed_v1', 1, 'count', '2024-09-30', '2030-09-30', pb.current_user_id(), now())`,
    allowed: ['investor_relations(A)'],
  },
  {
    name: "propose a statistic in the approver's name",
    sql: `insert into rpt.approved_statistic (name, query_code, value, unit, as_of, expires_at, proposed_by, proposed_at) values ('co_investments_completed', 'co_investments_completed_v1', 1, 'count', '2024-09-30', '2030-09-30', '10000000-0000-4000-8000-000000000004', now())`,
    allowed: [],
  },
  {
    name: 'write an Approved statistic',
    sql: `insert into rpt.approved_statistic (name, query_code, value, unit, as_of, expires_at, state, proposed_by, proposed_at, approver_id, approved_at) values ('co_investments_completed', 'co_investments_completed_v1', 1, 'count', '2024-09-30', '2030-09-30', 'Approved', pb.current_user_id(), now(), '10000000-0000-4000-8000-000000000004', now())`,
    allowed: [],
  },
  {
    name: 'approve the Proposed statistic in their own name',
    sql: `update rpt.approved_statistic set state = 'Approved', approver_id = pb.current_user_id(), approved_at = now() where id = '${ids.statisticProposed}'`,
    allowed: ['approver'],
  },
  {
    name: 'withdraw the Approved statistic with a reason',
    sql: `update rpt.approved_statistic set state = 'Withdrawn', withdrawn_by = pb.current_user_id(), withdrawn_at = now(), withdraw_reason = 'The count was read before a late entry.' where id = '${ids.statisticApproved}'`,
    allowed: ['approver'],
  },
  {
    name: 'change the value of a statistic',
    sql: `update rpt.approved_statistic set value = 2 where id = '${ids.statisticApproved}'`,
    allowed: [],
  },
  {
    name: 'move a Withdrawn statistic',
    sql: `update rpt.approved_statistic set state = 'Approved', withdrawn_by = null, withdrawn_at = null, withdraw_reason = null, approver_id = pb.current_user_id(), approved_at = now() where id = '${ids.statisticWithdrawn}'`,
    allowed: [],
  },
  {
    name: 'delete a statistic',
    sql: `delete from rpt.approved_statistic where id = '${ids.statisticProposed}'`,
    allowed: [],
  },
  // The distribution log (migration 0038, docs/18 section 18, decision 0031 D27). Investor
  // relations entitled to the client, or operations, record in their own name that the file a
  // Released package serves was sent; nobody records one for a package they do not read, or in
  // another person's name, and nobody changes or deletes one.
  {
    name: 'record a distribution of the Released package of client Alpha',
    sql: distributionOf(ids.packageReleasedA, ids.reportFileReleasedA, 'pb.current_user_id()'),
    allowed: ['operations', 'investor_relations(A)'],
  },
  {
    name: "record a distribution in the approver's name",
    sql: distributionOf(ids.packageReleasedA, ids.reportFileReleasedA, `'${ids.users.approver}'`),
    allowed: [],
  },
  {
    name: 'record a distribution of the Released package that holds a walled position',
    // The wall member and the system actor read it, and neither records a distribution.
    sql: distributionOf(
      ids.packageReleasedWalledA,
      ids.reportFileReleasedWalledA,
      'pb.current_user_id()',
    ),
    allowed: [],
  },
  {
    name: 'change a recorded distribution',
    sql: `update rpt.distribution_log set recipient = 'Someone Else' where id = '${ids.distributionReleasedA}'`,
    allowed: [],
  },
  {
    name: 'delete a recorded distribution',
    sql: `delete from rpt.distribution_log where id = '${ids.distributionReleasedA}'`,
    allowed: [],
  },
  // What others state about a position (migration 0055, decision 0041 D8): written by whoever
  // writes a cash flow, inside the wall of its position; restated by superseding, never deleted.
  {
    name: 'record what a schedule states about the open investment',
    sql: `insert into mon.position_statement (investment_id, as_of, source_kind, cost, value) values ('${ids.investment1}', '2024-09-30', 'schedule', 30000000, 46000000)`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'record what a schedule states about the walled investment',
    sql: `insert into mon.position_statement (investment_id, as_of, source_kind, cost, value) values ('${ids.investmentWalled}', '2024-09-30', 'schedule', 20000000, 31000000)`,
    // The wall member is deal team, which writes no statement anywhere.
    allowed: ['service'],
  },
  {
    name: 'record a capital account statement on the commitment whose position is walled',
    sql: `insert into mon.position_statement (commitment_id, as_of, source_kind, paid_in, value) values ('${ids.commitmentFundWalled}', '2024-09-30', 'capital_account', 2400000, 2300000)`,
    allowed: ['service'],
  },
  {
    name: 'record a capital account statement on the separate account of Client Beta',
    sql: `insert into mon.position_statement (commitment_id, as_of, source_kind, paid_in, value) values ('${ids.commitmentSmaB}', '2024-09-30', 'capital_account', 3300000, 3700000)`,
    // The system actor reads a client's commitment only while it is entitled to that client.
    allowed: ['operations'],
  },
  {
    name: 'supersede the statement in force on the open investment',
    sql: `update mon.position_statement set status = 'record_status.superseded' where id = '${ids.statementOpen}'`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'delete a statement',
    sql: `delete from mon.position_statement where id = '${ids.statementOpen}'`,
    allowed: [],
  },
  // Another name of a record (migration 0055) is written by whoever writes the record itself.
  {
    name: 'keep another name for the vehicle',
    sql: `insert into core.record_alias (vehicle_id, alias) values ('${ids.vehicle}', 'Beach Co-Invest One')`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'keep another name for the open sponsor',
    sql: `insert into core.record_alias (sponsor_id, alias) values ('${ids.sponsor}', 'Harborlight Cap')`,
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'keep another name for the walled sponsor',
    sql: `insert into core.record_alias (sponsor_id, alias) values ('${ids.sponsorWalled}', 'Kestrel Pt')`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'keep another name for Client Alpha',
    sql: `insert into core.record_alias (client_id, alias) values ('${ids.clientA}', 'Alpha Pension Fund')`,
    allowed: ['operations', 'service'],
  },
  // The terms of a vehicle and of a fund (migration 0057) are written by whoever writes the
  // record itself, and what a fund holds at a date by whoever writes a statement, inside the wall
  // of the fund's sponsor; it is restated by superseding, never deleted.
  {
    name: "set the end of the vehicle's term",
    sql: `update core.vehicle set term_end = '2031-03-31' where id = '${ids.vehicle}'`,
    allowed: ['operations', 'service'],
  },
  {
    name: "set the management fee of the open sponsor's fund",
    sql: `update core.sponsor_fund set management_fee = 0.0175 where id = '${ids.sponsorFund}'`,
    allowed: ['deal_team', 'operations', 'wall_member(deal_team)', 'service'],
  },
  {
    name: "record what the open sponsor's fund holds at a date",
    sql: `insert into mon.fund_holding_value (sponsor_fund_id, portfolio_company_id, as_of, cost, value) values ('${ids.sponsorFund}', '${ids.company1}', '2024-09-30', 60000000, 95000000)`,
    allowed: ['operations', 'service'],
  },
  {
    name: "record what the walled sponsor's fund holds at a date",
    sql: `insert into mon.fund_holding_value (sponsor_fund_id, portfolio_company_id, as_of, cost, value) values ('${ids.sponsorFundWalled}', '${ids.company2}', '2024-09-30', 40000000, 53000000)`,
    // The wall member is deal team, which writes no figure of a fund anywhere.
    allowed: ['service'],
  },
  {
    name: 'supersede what the open fund holds at a date',
    sql: `update mon.fund_holding_value set status = 'record_status.superseded' where id = '${ids.fundHoldingValueOpen}'`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'delete what the open fund holds at a date',
    sql: `delete from mon.fund_holding_value where id = '${ids.fundHoldingValueOpen}'`,
    allowed: [],
  },
  {
    name: 'record what a currency was worth on a day',
    sql: `insert into core.exchange_rate (rate_date, currency, dollars) values ('2024-09-30', 'EUR', 1.11)`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'supersede what a currency was worth on a day',
    sql: `update core.exchange_rate set status = 'record_status.superseded' where id = '${ids.exchangeRateOpen}'`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'delete what a currency was worth on a day',
    sql: `delete from core.exchange_rate where id = '${ids.exchangeRateOpen}'`,
    allowed: [],
  },
  {
    name: 'plan what a vehicle commits in a year',
    sql: `insert into mon.pacing_plan (vehicle_id, year, target_commitments) values ('${ids.vehicle}', 2026, 50000000)`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'supersede what a vehicle plans to commit in a year',
    sql: `update mon.pacing_plan set status = 'record_status.superseded' where id = '${ids.pacingPlanOpen}'`,
    allowed: ['operations', 'service'],
  },
  {
    name: 'delete what a vehicle plans to commit in a year',
    sql: `delete from mon.pacing_plan where id = '${ids.pacingPlanOpen}'`,
    allowed: [],
  },
  // Securities held in a company (migration 0060, docs/18 section 24, decision 0035). The system
  // actor records a class, a version and a right through a position it reads, supersedes a Current
  // version and corrects the name or the type of a class; an approver who reads the position
  // withdraws a version; nobody else writes, no term and no right is ever changed, and nothing is
  // deleted. What the guard triggers refuse (a version that starts other than Current, one out of
  // order, a staged row of another position) is tested in securities.test.ts, where the message is
  // read.
  {
    name: 'record a class through the open position',
    sql: `insert into mon.security_class (investment_id, portfolio_company_id, short_name, security_type, intake_row_id) values ('${ids.investment1}', '${ids.company1}', 'Series B Preferred', 'security_type.preferred', '${ids.securitiesRowSpare}')`,
    allowed: ['service'],
  },
  {
    name: 'record a class through the walled follow-on',
    sql: `insert into mon.security_class (investment_id, portfolio_company_id, short_name, security_type, intake_row_id) values ('${ids.investmentSharedWalled}', '${ids.company1}', 'Common', 'security_type.common', '${ids.securitiesRowWalledSpare}')`,
    allowed: ['service'],
  },
  {
    name: 'record a later version of the open common class',
    sql: `insert into mon.security_class_version (class_id, version, revision_reason, investment_id, portfolio_company_id, effective_from, name_in_documents, votes_per_share, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${ids.classCommon}', 2, 'The company gave each common share ten votes from 1 April 2024.', '${ids.investment1}', '${ids.company1}', '2024-04-01', 'Common Stock', 10, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowSpare}', '${ids.users.dealTeam}', '${ids.users.operations}', now())`,
    allowed: ['service'],
  },
  {
    name: 'supersede the Current version of the open preferred class',
    sql: `update mon.security_class_version set state = 'Superseded' where id = '${ids.versionPreferredV2}'`,
    allowed: ['service'],
  },
  {
    name: 'withdraw the Current version of the open common class with a reason',
    sql: `update mon.security_class_version set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.versionCommon}'`,
    allowed: ['approver'],
  },
  {
    name: 'withdraw the Current version of the walled preferred class with a reason',
    // The wall member is deal team, and the approver is outside the wall.
    sql: `update mon.security_class_version set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.versionWalledPreferred}'`,
    allowed: [],
  },
  {
    name: 'change a term of a Current class version',
    sql: `update mon.security_class_version set conversion_price = 9 where id = '${ids.versionPreferredV2}'`,
    allowed: [],
  },
  {
    name: 'delete a class version',
    sql: `delete from mon.security_class_version where id = '${ids.versionCommon}'`,
    allowed: [],
  },
  {
    name: 'record a right of the open preferred class',
    sql: `insert into mon.security_right (id, record_key, version, investment_id, portfolio_company_id, security_class_id, right_type, summary, affects_waterfall, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.right}', '${SECURITIES_WRITE.right}', 1, '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', 'right_type.pre_emptive', 'May buy its share of any new issue of shares.', false, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowSpare}', '${ids.users.dealTeam}', '${ids.users.operations}', now())`,
    allowed: ['service'],
  },
  {
    name: 'supersede the Current right of the open preferred class',
    sql: `update mon.security_right set state = 'Superseded' where id = '${ids.rightPreferred}'`,
    allowed: ['service'],
  },
  {
    name: 'withdraw the Current right of the open preferred class with a reason',
    sql: `update mon.security_right set state = 'Withdrawn', withdrawn_reason = 'Entered for the wrong class.' where id = '${ids.rightPreferred}'`,
    allowed: ['approver'],
  },
  {
    name: 'withdraw the right of the walled preferred class with a reason',
    // The wall member is deal team, and the approver is outside the wall.
    sql: `update mon.security_right set state = 'Withdrawn', withdrawn_reason = 'Entered for the wrong class.' where id = '${ids.rightWalledPreferred}'`,
    allowed: [],
  },
  {
    name: 'change a right',
    sql: `update mon.security_right set summary = 'Receives the accounts once a year.' where id = '${ids.rightPreferred}'`,
    allowed: [],
  },
  {
    name: 'delete a right',
    sql: `delete from mon.security_right where id = '${ids.rightPreferred}'`,
    allowed: [],
  },
  {
    name: 'correct the name and the type of a class',
    sql: `update mon.security_class set short_name = 'Preferred A', security_type = 'security_type.other' where id = '${ids.classPreferred}'`,
    allowed: ['service'],
  },
  {
    name: 'move a class to another company',
    sql: `update mon.security_class set portfolio_company_id = '${ids.company2}' where id = '${ids.classPreferred}'`,
    allowed: [],
    guardSays: {
      service: /correcting a security class changes its name or its type and nothing else/,
    },
  },
  {
    name: 'delete a class',
    sql: `delete from mon.security_class where id = '${ids.classCommon}'`,
    allowed: [],
  },
  // Capitalization tables, their lines and capital events (migration 0061), written as class
  // versions are: the system actor records a version or a line through a position it reads and
  // supersedes a Current version; an approver who reads the position withdraws one, and the system
  // a count its form empties; nobody else writes, no count, line or event changes, and nothing is
  // deleted. A first version is its own record key. What the guard triggers refuse is tested in
  // securities.test.ts.
  {
    name: 'record a capitalization table through the open position',
    sql: `insert into mon.capital_table (id, record_key, version, investment_id, portfolio_company_id, as_of_date, is_complete, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.table}', '${SECURITIES_WRITE.table}', 1, '${ids.investment1}', '${ids.company1}', '2024-06-30', true, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowSpare}', '${ids.users.dealTeam}', '${ids.users.operations}', now())`,
    allowed: ['service'],
  },
  {
    name: 'record a capitalization table through the walled follow-on',
    sql: `insert into mon.capital_table (id, record_key, version, investment_id, portfolio_company_id, as_of_date, is_complete, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.table}', '${SECURITIES_WRITE.table}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '2024-09-30', false, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowWalledSpare}', '${ids.users.wallMember}', '${ids.users.approver}', now())`,
    allowed: ['service'],
  },
  {
    name: 'record a line with the Current table of the open position',
    sql: `insert into mon.capital_table_line (capital_table_id, investment_id, portfolio_company_id, security_class_id, outstanding) values ('${ids.capitalTableOpenV2}', '${ids.investment1}', '${ids.company1}', '${ids.classCommon}', 1100000)`,
    allowed: ['service'],
  },
  {
    name: 'supersede the Current table of the open position',
    sql: `update mon.capital_table set state = 'Superseded' where id = '${ids.capitalTableOpenV2}'`,
    allowed: ['service'],
  },
  {
    name: 'withdraw the Current table of the open position with a reason',
    sql: `update mon.capital_table set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.capitalTableOpenV2}'`,
    allowed: ['approver', 'service'],
  },
  {
    name: 'withdraw the table of the walled follow-on with a reason',
    // The wall member is deal team, and the approver is outside the wall.
    sql: `update mon.capital_table set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.capitalTableWalled}'`,
    allowed: ['service'],
  },
  {
    name: 'change a count of a Current table',
    sql: `update mon.capital_table set reserved_unissued_options = 60000 where id = '${ids.capitalTableOpenV2}'`,
    allowed: [],
  },
  {
    name: 'delete a capitalization table',
    sql: `delete from mon.capital_table where id = '${ids.capitalTableOpenV1}'`,
    allowed: [],
  },
  {
    name: 'change a line',
    sql: `update mon.capital_table_line set held_by_management = 0 where id = '${ids.capitalLineOpenV2}'`,
    allowed: [],
  },
  {
    name: 'delete a line',
    sql: `delete from mon.capital_table_line where id = '${ids.capitalLineOpenV2}'`,
    allowed: [],
  },
  {
    name: 'record a capital event through the open position',
    sql: `insert into mon.capital_event (id, record_key, version, investment_id, portfolio_company_id, event_date, event_kind, pool_after, reason, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.event}', '${SECURITIES_WRITE.event}', 1, '${ids.investment1}', '${ids.company1}', '2024-05-01', 'capital_event_kind.pool_change', 80000, 'The board enlarged the option pool.', '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowSpare}', '${ids.users.dealTeam}', '${ids.users.operations}', now())`,
    allowed: ['service'],
  },
  {
    name: 'record a capital event through the walled follow-on',
    sql: `insert into mon.capital_event (id, record_key, version, investment_id, portfolio_company_id, event_date, event_kind, security_class_id, shares, price_per_share, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.event}', '${SECURITIES_WRITE.event}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '2024-09-01', 'capital_event_kind.repurchase', '${ids.classWalledPreferred}', -10000, 11, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowWalledSpare}', '${ids.users.wallMember}', '${ids.users.approver}', now())`,
    allowed: ['service'],
  },
  {
    name: 'supersede the Current issuance of the open position',
    sql: `update mon.capital_event set state = 'Superseded' where id = '${ids.eventIssueOpen}'`,
    allowed: ['service'],
  },
  {
    name: 'withdraw the Current adjustment of the open position with a reason',
    sql: `update mon.capital_event set state = 'Withdrawn', withdrawn_reason = 'The adjustment was entered twice.' where id = '${ids.eventAdjustmentOpen}'`,
    allowed: ['approver'],
  },
  {
    name: 'withdraw the issuance of the walled follow-on with a reason',
    sql: `update mon.capital_event set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.eventIssueWalled}'`,
    allowed: [],
  },
  {
    name: 'change a figure of a Current event',
    sql: `update mon.capital_event set shares = 110000 where id = '${ids.eventIssueOpen}'`,
    allowed: [],
  },
  {
    name: 'delete a capital event',
    sql: `delete from mon.capital_event where id = '${ids.eventIssueOpen}'`,
    allowed: [],
  },
  // Holdings and our share of a vehicle (migration 0062), written as the records of migration 0061
  // are: the system actor records a version through a position it reads and supersedes a Current
  // version; an approver who reads the position withdraws one, and the system a movement that a
  // correction leaves nothing of; nobody else writes, no figure changes, and nothing is deleted. What the guard triggers and checks refuse (a movement through
  // a fund commitment, a class or a cash flow of another position, a sign against its kind) is
  // tested in securities.test.ts.
  {
    name: 'record a holding movement through the open position',
    sql: `insert into mon.holding_movement (id, record_key, version, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.movement}', '${SECURITIES_WRITE.movement}', 1, '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', '2024-06-30', 'movement_kind.sale', 'held_via.vehicle', -20000, -200000, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowSpare}', '${ids.users.dealTeam}', '${ids.users.operations}', now())`,
    allowed: ['service'],
  },
  {
    name: 'record a holding movement through the walled follow-on',
    sql: `insert into mon.holding_movement (id, record_key, version, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, capital_event_key, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.movement}', '${SECURITIES_WRITE.movement}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '${ids.classWalledPreferred}', '${FIXTURE_SECURITIES.walledEntry}', 'movement_kind.purchase', 'held_via.vehicle', 10000, 100000, '${ids.eventIssueWalled}', '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowWalledSpare}', '${ids.users.wallMember}', '${ids.users.approver}', now())`,
    allowed: ['service'],
  },
  {
    name: 'supersede the Current movement of the open position',
    sql: `update mon.holding_movement set state = 'Superseded' where id = '${ids.movementOpenV2}'`,
    allowed: ['service'],
  },
  {
    name: 'withdraw the Current movement of the open position with a reason',
    sql: `update mon.holding_movement set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.movementOpenV2}'`,
    allowed: ['approver', 'service'],
  },
  {
    name: 'withdraw the movement of the walled follow-on with a reason',
    // The wall member is deal team, and the approver is outside the wall.
    sql: `update mon.holding_movement set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.movementWalled}'`,
    allowed: ['service'],
  },
  {
    name: 'change a figure of a Current movement',
    sql: `update mon.holding_movement set shares = 210000 where id = '${ids.movementOpenV2}'`,
    allowed: [],
  },
  {
    name: 'delete a holding movement',
    sql: `delete from mon.holding_movement where id = '${ids.movementOpenV1}'`,
    allowed: [],
  },
  {
    name: 'record our share of the vehicle through the open position',
    sql: `insert into mon.vehicle_interest (id, record_key, version, investment_id, portfolio_company_id, as_of_date, share_of_vehicle, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.vehicleShare}', '${SECURITIES_WRITE.vehicleShare}', 1, '${ids.investment1}', '${ids.company1}', '2023-12-31', 0.45, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowSpare}', '${ids.users.dealTeam}', '${ids.users.operations}', now())`,
    allowed: ['service'],
  },
  {
    name: 'record our share of the vehicle through the walled follow-on',
    sql: `insert into mon.vehicle_interest (id, record_key, version, investment_id, portfolio_company_id, as_of_date, share_of_vehicle, source_note, intake_row_id, entered_by, approved_by, approved_at) values ('${SECURITIES_WRITE.vehicleShare}', '${SECURITIES_WRITE.vehicleShare}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '2024-12-31', 0.2, '${FIXTURE_SECURITIES.sourceNote}', '${ids.securitiesRowWalledSpare}', '${ids.users.wallMember}', '${ids.users.approver}', now())`,
    allowed: ['service'],
  },
  {
    name: 'supersede the Current share of the vehicle of the open position',
    sql: `update mon.vehicle_interest set state = 'Superseded' where id = '${ids.vehicleInterestOpen}'`,
    allowed: ['service'],
  },
  {
    name: 'withdraw the Current share of the vehicle of the open position with a reason',
    sql: `update mon.vehicle_interest set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.vehicleInterestOpen}'`,
    allowed: ['approver'],
  },
  {
    name: 'withdraw the share of the vehicle of the walled follow-on with a reason',
    sql: `update mon.vehicle_interest set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${ids.vehicleInterestWalled}'`,
    allowed: [],
  },
  {
    name: 'change a Current share of the vehicle',
    sql: `update mon.vehicle_interest set share_of_vehicle = 0.6 where id = '${ids.vehicleInterestOpen}'`,
    allowed: [],
  },
  {
    name: 'delete a share of the vehicle',
    sql: `delete from mon.vehicle_interest where id = '${ids.vehicleInterestOpen}'`,
    allowed: [],
  },
  // Whether the classes on record are all the company has (migration 0062): whoever may approve a
  // row of the book says it, in their own name and inside the wall. It is never changed.
  {
    name: 'say in their own name that the classes of the open position are all there are',
    sql: classListOf(ids.investment1, ids.classPreferred, 'pb.current_user_id()'),
    allowed: ['deal_team', 'operations', 'approver', 'wall_member(deal_team)'],
  },
  {
    name: "say it in another person's name",
    sql: classListOf(ids.investment1, ids.classPreferred, `'${ids.users.operations2}'`),
    allowed: [],
  },
  {
    name: 'say it of the walled follow-on',
    sql: classListOf(ids.investmentSharedWalled, ids.classWalledPreferred, 'pb.current_user_id()'),
    allowed: ['wall_member(deal_team)'],
  },
  {
    name: 'change what was said of the classes of the open position',
    sql: `update mon.class_list_statement set is_complete = true where id = '${ids.classListOpen}'`,
    allowed: [],
  },
  {
    name: 'delete what was said of the classes of the open position',
    sql: `delete from mon.class_list_statement where id = '${ids.classListOpen}'`,
    allowed: [],
  },
  // What a deal carries with it (migration 0108). Whoever says something says it in their own name,
  // and what was said is never changed.
  {
    name: 'record what became of the open deal',
    sql: `insert into deal.pass_follow_up (opportunity_id, known_on, what, source, recorded_by) values ('${ids.opportunityOpen}', '2024-11-01', 'The company was sold a year later.', 'A newsletter of the sponsor', pb.current_user_id())`,
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: "record what became of the open deal in another person's name",
    sql: `insert into deal.pass_follow_up (opportunity_id, known_on, what, source, recorded_by) values ('${ids.opportunityOpen}', '2024-11-01', 'The company was sold a year later.', 'A newsletter of the sponsor', '${ids.users.operations2}')`,
    allowed: [],
  },
  {
    name: 'record what became of the walled deal',
    sql: `insert into deal.pass_follow_up (opportunity_id, known_on, what, source, recorded_by) values ('${ids.opportunityWalled}', '2024-11-01', 'The company was sold a year later.', 'A newsletter of the sponsor', pb.current_user_id())`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'change what became of the open deal',
    sql: `update deal.pass_follow_up set what = 'Nothing came of it.' where id = '${ids.followUpOpen}'`,
    allowed: [],
  },
  {
    name: 'put a name on the restricted list',
    sql: "insert into core.restricted_name (name, reason) values ('Trial Cedar Holdings', 'A member of the team sits on its board.')",
    allowed: ['approver', 'service'],
  },
  {
    name: 'end the restriction of a name',
    sql: `update core.restricted_name set ends_on = '2025-01-31' where id = '${ids.restrictedName}'`,
    allowed: ['approver', 'service'],
  },
  {
    // The deal team member leads the open deal, so nobody of the desk clears it here.
    name: 'clear the open deal of a conflict',
    sql: `insert into deal.conflict_check (opportunity_id, company_name, result, checked_by) values ('${ids.opportunityOpen}', 'Example Holdings', 'none', pb.current_user_id())`,
    allowed: ['approver', 'service'],
  },
  {
    name: 'clear the walled deal of a conflict',
    sql: `insert into deal.conflict_check (opportunity_id, company_name, result, checked_by) values ('${ids.opportunityWalled}', 'Example Holdings', 'none', pb.current_user_id())`,
    allowed: ['service'],
  },
  {
    name: 'clear a deal one leads oneself',
    before: `update deal.opportunity set owner_id = pb.current_user_id() where id = '${ids.opportunityOpen}'`,
    sql: `insert into deal.conflict_check (opportunity_id, company_name, result, checked_by) values ('${ids.opportunityOpen}', 'Example Holdings', 'none', pb.current_user_id())`,
    allowed: [],
  },
  {
    name: 'turn a conflict check into another answer',
    sql: `update deal.conflict_check set result = 'none', conditions = null where id = '${ids.conflictCheckOpen}'`,
    allowed: [],
  },
  {
    name: 'ask for a background check on the open deal',
    sql: `insert into deal.background_check (opportunity_id, subject_kind, requested_by) values ('${ids.opportunityOpen}', 'sponsor', pb.current_user_id())`,
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'record the background check of the open deal',
    sql: `update deal.background_check set state = 'Recorded', made_by = 'Sample Checks Ltd', made_on = '2024-10-01', outcome = 'clear', reviewed_by = '${ids.users.approver}' where id = '${ids.backgroundCheckOpen}'`,
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'write a part of the papers of the open deal',
    sql: `insert into deal.paper_part (opportunity_id, part, words) values ('${ids.opportunityOpen}', 'risks', 'One customer is a third of its sales.')`,
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'write a part of the papers of the walled deal',
    sql: `update deal.paper_part set words = 'Two customers are half of its sales.' where id = '${ids.paperPartWalled}'`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'send a paper of the open deal',
    sql: `insert into deal.paper (opportunity_id, kind, version, file_name, media_type, bytes, byte_size, sha256, content, names, sent_by) values ('${ids.opportunityOpen}', 'committee', 2, 'committee-paper-2.docx', 'application/zip', '\\x504b0304', 4, repeat('d', 64), '{}', '[]', pb.current_user_id())`,
    allowed: ['deal_team', 'approver', 'wall_member(deal_team)', 'service'],
  },
  {
    name: 'change a paper that was sent',
    sql: `update deal.paper set file_name = 'another.docx' where id = '${ids.paperOpen}'`,
    allowed: [],
  },
  {
    name: 'set who decides',
    sql: "insert into deal.committee (members, quorum, set_by) values ('{}', 0, pb.current_user_id())",
    allowed: ['approver', 'service'],
  },
  {
    name: 'vote on a deal that is not before the committee',
    sql: `insert into deal.ic_vote (opportunity_id, member_id, vote, comment) values ('${ids.opportunityOpen}', pb.current_user_id(), 'for', 'The price leaves room.')`,
    allowed: [],
  },
  {
    name: 'change a vote',
    sql: `update deal.ic_vote set vote = 'against' where id = '${ids.voteOpen}'`,
    allowed: [],
  },
  {
    name: 'send a split of the walled deal',
    sql: `insert into deal.split (opportunity_id, version, amount, basis, follows_policy, reason, state, prepared_by) values ('${ids.opportunityWalled}', 2, 8000000, 'asked', false, 'The vehicle holds the same company already.', 'Sent', pb.current_user_id())`,
    allowed: ['wall_member(deal_team)', 'service'],
  },
  {
    name: 'send a split that says it is approved without following the policy',
    sql: `insert into deal.split (opportunity_id, version, amount, basis, follows_policy, reason, state, prepared_by, decided_by) values ('${ids.opportunityOpen}', 2, 10000000, 'asked', false, 'The vehicle holds the same company already.', 'Approved', pb.current_user_id(), '${ids.users.operations2}')`,
    allowed: [],
  },
  {
    name: 'approve the split that was sent for the open deal',
    sql: `update deal.split set state = 'Approved', decided_by = '${ids.users.approver}', decided_at = now() where id = '${ids.splitOpen}'`,
    allowed: ['approver', 'service'],
  },
  {
    name: 'confirm the closing of the open deal in its month',
    sql: `insert into deal.closing_confirmation (closing_id, closed_on, commitment_amount, confirmed_by) values ('${ids.closingOpen}', '2024-10-31', 10000000, pb.current_user_id())`,
    allowed: ['operations', 'approver', 'service'],
  },
  {
    name: 'confirm the closing of the walled deal in its month',
    sql: `insert into deal.closing_confirmation (closing_id, closed_on, commitment_amount, confirmed_by) values ('${ids.closingWalled}', '2024-11-15', 8000000, pb.current_user_id())`,
    allowed: ['service'],
  },
];
