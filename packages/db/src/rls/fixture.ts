import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { UserContext } from '../context.js';
import { DEV_FIELD_KEY, encryptBankDetails, FieldCipher, maskBankDetails } from '../fieldCrypto.js';
import type { BankDetails } from '../fieldCrypto.js';
import { SYSTEM_USER_ID } from '../roles.js';
import type { AppRole } from '../roles.js';

/**
 * A small, hand-built dataset for the access matrix (docs/12 section 1): two investments, one of
 * them walled; two clients; one SMA commitment; one staged accounting file with a row linked to
 * each investment and one with no link; one staged weekly value per investment and one unlinked; one
 * company alias; three data exceptions, one about each staged accounting row; one indexed quarterly
 * report per investment with its expected-document row, one extraction run and two extracted values
 * (migration 0011); one data exception about each document and each run (migration 0012); the
 * Phase 3 controls (migration 0013): two opportunities, one of them walled, each with a stage
 * history row, a diligence task, an IC decision, an allocation, a closing with one checklist item and
 * one legal term, plus an allocation on the open investment; two wire instruction versions on the
 * open investment (one Verified and active, one Proposed); three capital notices (two on the open
 * investment, one walled) with a Funded ticket on the first and a Drafted one on the walled; one
 * change request per investment; the review fixes (migration 0014): one quarter-end data exception
 * about each change request; the client lines (migration 0017): a line for each of two clients on
 * the open opportunity beside its vehicle-level line, and a third client named on no line; the
 * underwritten base cases (migration 0021): a Confirmed case on each investment and a Draft
 * re-underwriting on the walled one, each with two plan points; the valuation suggestions
 * (migration 0023): an approved capital account statement for the next quarter on each
 * investment, with the Open suggestion it gave, and on the open investment the report-based
 * suggestion that one replaced; the position of a pooled commitment (migration 0025): a second
 * fund of the same sponsor, a credit fund, with the company that stands for it, a walled fund
 * position in it, the pooled commitment that names that position, and one notice and one cash
 * flow keyed by that commitment, so all four must stay inside the wall; the wall on reading a
 * package (migration 0027): the two packages each hold the open position, a third of client
 * Alpha holds the walled position too, with one finding, and a Draft has no content; the kept
 * file (migration 0028): two Approved packages of client Alpha, one holding the open position
 * and one the walled position too, each with the file kept at its approval; the distribution log
 * (migration 0038): two Released packages of client Alpha, one holding the open position and
 * one the walled position too, each with its served file and one record of its sending; the wall
 * on a sponsor (migration 0044): a position of the sponsor behind the wall, itself on no wall, a
 * package of client Alpha that holds it and a weekly issue that holds it and names no deal;
 * what others state (migration 0055): two statements of one date on the open position, the later
 * one in force, and one each on the walled position, on the commitment whose position is walled
 * and on the separate account of client Beta; another name for the vehicle, for each sponsor and
 * for two clients; what funds hold at a date (migration 0057): two statements of one date by the
 * open sponsor's fund, the later one in force, and one by a fund of the sponsor behind the wall;
 * the securities held in a company (migration 0060): the company of the open position is held by a
 * walled follow-on position too, and each records its own classes from a securities form file,
 * the open one a preferred class corrected once (a Superseded and a Current version, the Current
 * one with a right) and a common class, the walled one a preferred class with a right, each with
 * a spare approved row, beside a refused securities file with no rows; the capitalization tables
 * and capital events (migration 0061): the open position's table of the company corrected once
 * (a Superseded and a Current version, each with a line of the preferred class), an issuance of
 * common and the anti-dilution adjustment it set off, the walled follow-on's own table with a
 * line and the issuance it bought into, and one data exception about each position's Current
 * table; the holdings and shares of a vehicle (migration 0062): each position holds its preferred
 * class through a vehicle, the open one's purchase corrected once (a Superseded and a Current
 * version) and the walled one's purchase belonging to the issuance it bought into, and each
 * records its share of that vehicle; the open common class is held by nobody;
 * my work (migration 0096): a task about the open position, about a value of the walled one, about
 * the company only the walled ones stand for, about nothing and about client Beta, a comment on the
 * open position, on the walled one, on the open deal and on client Alpha, two of them naming
 * somebody, the statement the walled commitment waits for, and one reminder inside and one outside
 * the wall;
 * what a deal carries with it (migration 0108): on the open and on the walled deal one of each of
 * what became of it, a conflict check, a background check, a written part and a sent paper, a
 * vote, a split with its line and a confirmed closing; one restricted name, which both checks
 * compared, and one committee;
 * two views that are kept (migration 0100): one of the deal team's own, which its page
 * shows the deal team first, and one operations shares. Loaded as the owner, outside RLS.
 */
export const ids = {
  users: {
    viewer: '10000000-0000-4000-8000-000000000001',
    dealTeam: '10000000-0000-4000-8000-000000000002',
    operations: '10000000-0000-4000-8000-000000000003',
    approver: '10000000-0000-4000-8000-000000000004',
    investorRelationsA: '10000000-0000-4000-8000-000000000005',
    platformAdmin: '10000000-0000-4000-8000-000000000006',
    auditor: '10000000-0000-4000-8000-000000000007',
    wallMember: '10000000-0000-4000-8000-000000000008',
    operations2: '10000000-0000-4000-8000-000000000009',
  },
  viewOwn: '11000000-0000-4000-8000-000000000001',
  viewShared: '11000000-0000-4000-8000-000000000002',
  sponsor: '20000000-0000-4000-8000-000000000001',
  sponsorFund: '20000000-0000-4000-8000-000000000002',
  company1: '20000000-0000-4000-8000-000000000003',
  company2: '20000000-0000-4000-8000-000000000004',
  vehicle: '20000000-0000-4000-8000-000000000005',
  investment1: '30000000-0000-4000-8000-000000000001',
  investmentWalled: '30000000-0000-4000-8000-000000000002',
  clientA: '40000000-0000-4000-8000-000000000001',
  clientB: '40000000-0000-4000-8000-000000000002',
  /** A client with no commitment and no allocation line (migration 0017). */
  clientC: '40000000-0000-4000-8000-000000000003',
  commitmentPooled: '50000000-0000-4000-8000-000000000001',
  commitmentSmaB: '50000000-0000-4000-8000-000000000002',
  wall: '60000000-0000-4000-8000-000000000001',
  // A second wall with no member (migration 0016): it also covers the walled investment, so a
  // member of the first wall has a wall row they must not read.
  wallOther: '60000000-0000-4000-8000-000000000002',
  valuationLocked: '70000000-0000-4000-8000-000000000001',
  valuationWalledDraft: '70000000-0000-4000-8000-000000000002',
  intakeFile: '80000000-0000-4000-8000-000000000001',
  intakeRowVisible: '80000000-0000-4000-8000-000000000002',
  intakeRowWalled: '80000000-0000-4000-8000-000000000003',
  intakeRowUnlinked: '80000000-0000-4000-8000-000000000004',
  weeklyVisible: '80000000-0000-4000-8000-000000000005',
  weeklyWalled: '80000000-0000-4000-8000-000000000006',
  weeklyUnlinked: '80000000-0000-4000-8000-000000000007',
  companyAlias: '80000000-0000-4000-8000-000000000008',
  exceptionVisibleRow: '90000000-0000-4000-8000-000000000001',
  exceptionWalledRow: '90000000-0000-4000-8000-000000000002',
  exceptionUnlinkedRow: '90000000-0000-4000-8000-000000000003',
  // Documents (migration 0011): one quarterly report per investment, each with its expected-document
  // row, one extraction run and two extracted values.
  documentOpen: 'a0000000-0000-4000-8000-000000000001',
  documentWalled: 'a0000000-0000-4000-8000-000000000002',
  expectedDocumentOpen: 'a0000000-0000-4000-8000-000000000003',
  expectedDocumentWalled: 'a0000000-0000-4000-8000-000000000004',
  extractionRunOpen: 'a0000000-0000-4000-8000-000000000005',
  extractionRunWalled: 'a0000000-0000-4000-8000-000000000006',
  extractedValueOpenRevenue: 'a0000000-0000-4000-8000-000000000007',
  extractedValueOpenEbitda: 'a0000000-0000-4000-8000-000000000008',
  extractedValueWalledRevenue: 'a0000000-0000-4000-8000-000000000009',
  extractedValueWalledEbitda: 'a0000000-0000-4000-8000-00000000000a',
  // Exceptions about the documents and the runs (migration 0012): one per document (DOC-READ-01) and
  // one per run (EXT-RUN-01), so the walled ones must stay inside the wall.
  exceptionOpenDocument: 'a0000000-0000-4000-8000-00000000000b',
  exceptionWalledDocument: 'a0000000-0000-4000-8000-00000000000c',
  exceptionOpenRun: 'a0000000-0000-4000-8000-00000000000d',
  exceptionWalledRun: 'a0000000-0000-4000-8000-00000000000e',
  // My work (migration 0096): tasks about an open and a walled record, about nothing and about a
  // client, comments with who they name, and what a manager was reminded of.
  taskOpen: 'd7000000-0000-4000-8000-000000000001',
  taskWalled: 'd7000000-0000-4000-8000-000000000002',
  taskAboutNothing: 'd7000000-0000-4000-8000-000000000003',
  taskClientB: 'd7000000-0000-4000-8000-000000000004',
  taskWalledCompany: 'd7000000-0000-4000-8000-000000000005',
  commentOpen: 'd7000000-0000-4000-8000-000000000011',
  commentDeal: 'd7000000-0000-4000-8000-000000000012',
  commentWalled: 'd7000000-0000-4000-8000-000000000013',
  commentClientA: 'd7000000-0000-4000-8000-000000000014',
  expectedDocumentWalledCommitment: 'd7000000-0000-4000-8000-000000000021',
  reminderOpen: 'd7000000-0000-4000-8000-000000000022',
  reminderWalled: 'd7000000-0000-4000-8000-000000000023',
  // What the team wrote on its schedule (migration 0097): about an open and a walled position,
  // about a client and about nothing.
  scheduleOpen: 'd7000000-0000-4000-8000-000000000031',
  scheduleWalled: 'd7000000-0000-4000-8000-000000000032',
  scheduleClientB: 'd7000000-0000-4000-8000-000000000033',
  scheduleAboutNothing: 'd7000000-0000-4000-8000-000000000034',
  // The Phase 3 controls (migration 0013). The walled opportunity is walled through the same wall as
  // the walled investment, so the wall member sees both.
  opportunityOpen: 'b0000000-0000-4000-8000-000000000001',
  opportunityWalled: 'b0000000-0000-4000-8000-000000000002',
  stageHistoryOpen: 'b0000000-0000-4000-8000-000000000003',
  stageHistoryWalled: 'b0000000-0000-4000-8000-000000000004',
  diligenceTaskOpen: 'b0000000-0000-4000-8000-000000000005',
  diligenceTaskWalled: 'b0000000-0000-4000-8000-000000000006',
  icDecisionOpen: 'b0000000-0000-4000-8000-000000000007',
  icDecisionWalled: 'b0000000-0000-4000-8000-000000000008',
  allocationOpen: 'b0000000-0000-4000-8000-000000000009',
  allocationWalled: 'b0000000-0000-4000-8000-00000000000a',
  allocationInvestment: 'b0000000-0000-4000-8000-00000000000b',
  closingOpen: 'b0000000-0000-4000-8000-00000000000c',
  closingWalled: 'b0000000-0000-4000-8000-00000000000d',
  closingItemOpen: 'b0000000-0000-4000-8000-00000000000e',
  closingItemWalled: 'b0000000-0000-4000-8000-00000000000f',
  legalTermOpen: 'b0000000-0000-4000-8000-000000000010',
  legalTermWalled: 'b0000000-0000-4000-8000-000000000011',
  wireInstructionVerified: 'b0000000-0000-4000-8000-000000000012',
  wireInstructionProposed: 'b0000000-0000-4000-8000-000000000013',
  capitalNoticeOpen: 'b0000000-0000-4000-8000-000000000014',
  capitalNoticeWalled: 'b0000000-0000-4000-8000-000000000015',
  tradeTicketOpen: 'b0000000-0000-4000-8000-000000000016',
  tradeTicketWalled: 'b0000000-0000-4000-8000-000000000017',
  changeRequestOpen: 'b0000000-0000-4000-8000-000000000018',
  changeRequestWalled: 'b0000000-0000-4000-8000-000000000019',
  // Reporting packages (migration 0019): one for client Alpha that failed QA, with a failed and a
  // passed finding, and one for client Beta with one finding. Investor relations (A) is entitled
  // to Alpha only.
  packageA: 'c0000000-0000-4000-8000-000000000001',
  packageB: 'c0000000-0000-4000-8000-000000000002',
  qaResultFailedA: 'c0000000-0000-4000-8000-000000000003',
  qaResultPassedA: 'c0000000-0000-4000-8000-000000000004',
  qaResultB: 'c0000000-0000-4000-8000-000000000005',
  // The wall on reading a package (migration 0027): a package of client Alpha that holds the
  // open and the walled position, with one finding on the walled line, and a Draft of client
  // Alpha that has no content yet.
  packageWalledA: 'c0000000-0000-4000-8000-000000000006',
  qaResultWalledA: 'c0000000-0000-4000-8000-000000000007',
  packageDraftA: 'c0000000-0000-4000-8000-000000000008',
  // The kept file (migration 0028): two Approved packages of client Alpha, the second holding
  // the walled position too, and the file kept at the approval of each.
  packageApprovedA: 'c0000000-0000-4000-8000-000000000009',
  packageApprovedWalledA: 'c0000000-0000-4000-8000-00000000000a',
  reportFileA: 'c0000000-0000-4000-8000-00000000000b',
  reportFileWalledA: 'c0000000-0000-4000-8000-00000000000c',
  // A send back (migration 0032): the first Approved package was approved once before, sent
  // back and approved again with the same content. The file of that first approval stays as a
  // record that no person reads.
  reportFileSentBackA: 'c0000000-0000-4000-8000-000000000010',
  // The weekly issue (the weekly issue migration): two issues of one date, the second holding the walled
  // position too.
  weeklyIssueOpen: 'c0000000-0000-4000-8000-00000000000d',
  weeklyIssueWalled: 'c0000000-0000-4000-8000-00000000000e',
  // A third, of an earlier date: it lists the separate account commitment of Client Beta, which
  // a notice in it is read through, and holds the open position alone.
  weeklyIssueClient: 'c0000000-0000-4000-8000-00000000000f',
  // A fourth, of content version 2 (decision 0031, As built: S38): it holds the open position
  // alone and its pipeline names the walled opportunity, which it lists.
  weeklyIssuePipeline: 'c0000000-0000-4000-8000-000000000010',
  // A fifth, of content version 2: its pipeline names the open opportunity under the sponsor
  // behind the wall, whose name its issuer read, so it lists that sponsor.
  weeklyIssueSponsor: 'c0000000-0000-4000-8000-000000000011',
  // A sixth, of content version 2: its pipeline names the open opportunity under the open
  // sponsor, so it is read by the roles that read the pipeline, and by no other (SEC-5.4).
  weeklyIssueRoles: 'c0000000-0000-4000-8000-000000000012',
  /** A second notice on the open investment with no ticket yet, so a ticket can be drafted on it. */
  capitalNoticeOpenDistribution: 'b0000000-0000-4000-8000-00000000001a',
  // The review fixes (migration 0014): a quarter-end exception about each change request (CR-QE-01),
  // so the walled one must stay inside the wall.
  exceptionOpenChangeRequest: 'b0000000-0000-4000-8000-00000000001b',
  exceptionWalledChangeRequest: 'b0000000-0000-4000-8000-00000000001c',
  // The client lines (migration 0017): one for each fixture client on the open opportunity, beside
  // its vehicle-level line, so who reads a line depends on the client it names.
  allocationOpenClientA: 'b0000000-0000-4000-8000-00000000001d',
  allocationOpenClientB: 'b0000000-0000-4000-8000-00000000001e',
  // The underwritten base cases (migration 0021): a Confirmed case on each investment, and on the
  // walled one a Draft re-underwriting too, so the open position has room for a new Draft (there
  // is one Draft per position) and the Draft that is edited and confirmed sits inside the wall.
  // Contacts and interactions (docs/04 M6): a second sponsor behind the wall, a contact at each
  // sponsor, and an interaction with each contact. The deal team captured the open one and the
  // wall member the walled one; both have opted in, and nobody else has.
  sponsorWalled: 'e1000000-0000-4000-8000-000000000001',
  contactOpen: 'e1000000-0000-4000-8000-000000000002',
  contactWalled: 'e1000000-0000-4000-8000-000000000003',
  interactionOpen: 'e1000000-0000-4000-8000-000000000004',
  interactionWalled: 'e1000000-0000-4000-8000-000000000005',
  // What a deal carries with it (migration 0108), on the open deal and on the walled one.
  restrictedName: 'b1000000-0000-4000-8000-000000000001',
  followUpOpen: 'b1000000-0000-4000-8000-000000000002',
  followUpWalled: 'b1000000-0000-4000-8000-000000000003',
  conflictCheckOpen: 'b1000000-0000-4000-8000-000000000004',
  conflictCheckWalled: 'b1000000-0000-4000-8000-000000000005',
  conflictMatchOpenPosition: 'b1000000-0000-4000-8000-000000000006',
  conflictMatchOpenWalledDeal: 'b1000000-0000-4000-8000-000000000007',
  conflictMatchOpenRestricted: 'b1000000-0000-4000-8000-000000000008',
  conflictMatchWalledRestricted: 'b1000000-0000-4000-8000-000000000009',
  backgroundCheckOpen: 'b1000000-0000-4000-8000-00000000000a',
  backgroundCheckWalled: 'b1000000-0000-4000-8000-00000000000b',
  paperPartOpen: 'b1000000-0000-4000-8000-00000000000c',
  paperPartWalled: 'b1000000-0000-4000-8000-00000000000d',
  paperOpen: 'b1000000-0000-4000-8000-00000000000e',
  paperWalled: 'b1000000-0000-4000-8000-00000000000f',
  committee: 'b1000000-0000-4000-8000-000000000010',
  voteOpen: 'b1000000-0000-4000-8000-000000000011',
  voteWalled: 'b1000000-0000-4000-8000-000000000012',
  splitOpen: 'b1000000-0000-4000-8000-000000000013',
  splitWalled: 'b1000000-0000-4000-8000-000000000014',
  splitLineOpen: 'b1000000-0000-4000-8000-000000000015',
  splitLineWalled: 'b1000000-0000-4000-8000-000000000016',
  closingConfirmationOpen: 'b1000000-0000-4000-8000-000000000017',
  closingConfirmationWalled: 'b1000000-0000-4000-8000-000000000018',
  underwritingCaseOpen: 'd0000000-0000-4000-8000-000000000001',
  underwritingCaseWalled: 'd0000000-0000-4000-8000-000000000002',
  underwritingCaseWalledDraft: 'd0000000-0000-4000-8000-000000000003',
  underwritingPointWalledDraftEntry: 'd0000000-0000-4000-8000-000000000004',
  // The valuation suggestions (migration 0023). Each investment has a position-level capital
  // account statement for the quarter after its last mark, with one approved run. On the open
  // investment a suggestion from the quarterly report came first and was replaced when the
  // statement was approved; on the walled one the statement's suggestion is the only one.
  documentOpenStatement: 'e0000000-0000-4000-8000-000000000001',
  documentWalledStatement: 'e0000000-0000-4000-8000-000000000002',
  extractionRunOpenStatement: 'e0000000-0000-4000-8000-000000000003',
  extractionRunWalledStatement: 'e0000000-0000-4000-8000-000000000004',
  /** A second report run on the open investment, for the next quarter, approved by the deal team. */
  documentOpenReportQ3: 'e0000000-0000-4000-8000-000000000005',
  extractionRunOpenReportQ3: 'e0000000-0000-4000-8000-000000000006',
  suggestionOpenReplaced: 'e0000000-0000-4000-8000-000000000007',
  suggestionOpen: 'e0000000-0000-4000-8000-000000000008',
  suggestionWalled: 'e0000000-0000-4000-8000-000000000009',
  // The position of a pooled commitment (migration 0025). The fund position is walled through
  // the fixture wall, so the commitment that names it, and the notice and the cash flow keyed by
  // that commitment, are read by the wall member and the system actor only.
  sponsorFundCredit: 'f0000000-0000-4000-8000-000000000001',
  companyFundStandIn: 'f0000000-0000-4000-8000-000000000002',
  investmentFundWalled: 'f0000000-0000-4000-8000-000000000003',
  commitmentFundWalled: 'f0000000-0000-4000-8000-000000000004',
  capitalNoticeFundWalled: 'f0000000-0000-4000-8000-000000000005',
  cashFlowFundWalled: 'f0000000-0000-4000-8000-000000000006',
  // The disclosure library (migration 0034, decision 0031 D25). The migration seeds version 1
  // of each code, of origin reference; the fixture retires that of basis_gross at the end of
  // June 2024 and adds its version 2, written by investor relations and approved by the
  // approver from the next day, and a Draft of version 2 of classification.
  disclosureBasisGrossV2: 'f1000000-0000-4000-8000-000000000001',
  disclosureClassificationDraft: 'f1000000-0000-4000-8000-000000000002',
  // Report overrides (migration 0036, docs/18 section 19, decision 0031 D23). On the
  // package of client Alpha that failed QA, investor relations (A) set the realization of the
  // open position to full and withdrew it, then set it to partial, which is live.
  overrideWithdrawnA: 'f2000000-0000-4000-8000-000000000001',
  overrideLiveA: 'f2000000-0000-4000-8000-000000000002',
  // The approved statistics register (migration 0037, decision 0031 S29), each statistic
  // proposed by investor relations: one approved by the approver as of the end of March 2024,
  // one still Proposed as of the end of June 2024 and one withdrawn by the approver as of the
  // end of December 2023. Each counts the one co-investment on no wall.
  statisticApproved: 'f4000000-0000-4000-8000-000000000001',
  statisticProposed: 'f4000000-0000-4000-8000-000000000002',
  statisticWithdrawn: 'f4000000-0000-4000-8000-000000000003',
  // The distribution log (migration 0038, decision 0031 D27): two Released packages of client
  // Alpha, the first holding the open position and the second the walled position too, each
  // with the file served for it and one record of its sending. The first was approved once
  // before, sent back and approved again, so it also keeps the file of that first approval,
  // which is not served.
  packageReleasedA: 'f3000000-0000-4000-8000-000000000001',
  packageReleasedWalledA: 'f3000000-0000-4000-8000-000000000002',
  reportFileReleasedA: 'f3000000-0000-4000-8000-000000000003',
  reportFileReleasedSentBackA: 'f3000000-0000-4000-8000-000000000004',
  reportFileReleasedWalledA: 'f3000000-0000-4000-8000-000000000005',
  distributionReleasedA: 'f3000000-0000-4000-8000-000000000006',
  distributionReleasedWalledA: 'f3000000-0000-4000-8000-000000000007',
  // The wall on a sponsor is the wall on its positions (migration 0044, decision 0031, D17 as
  // amended). A position of the sponsor behind the wall, entered after the quarter ends the
  // counts are asked about and itself on no wall: every signed-in reader reads its row, and the
  // screens show it to nobody who does not read its sponsor. A package of client Alpha holds it
  // beside the open position, and a weekly issue of content version 2 holds it and names no
  // deal, so no sponsor is listed in it.
  investmentSponsorWalled: '30000000-0000-4000-8000-000000000003',
  packageSponsorWalledA: 'c0000000-0000-4000-8000-000000000014',
  weeklyIssueSponsorPosition: 'c0000000-0000-4000-8000-000000000013',
  // An override's element in the change log walls a package as its lines do (migration 0044).
  // A package of client Alpha whose latest generation holds the open position alone: the walled
  // position left the quarter after its realization was overridden. The change log still names
  // that override, the override is on record, and the QA-OVR-01 finding names the position.
  packageOverrideDroppedA: 'c0000000-0000-4000-8000-000000000015',
  overrideDroppedWalledA: 'f2000000-0000-4000-8000-000000000003',
  qaResultOverrideDroppedA: 'c0000000-0000-4000-8000-000000000016',
  // What others state about a position (migration 0055, decision 0041 D8). A schedule stated the
  // open position twice for one date: the later one is in force and the earlier one stays
  // readable. The other three follow the wall of their position, or the client they belong to.
  statementOpenReplaced: 'f5000000-0000-4000-8000-000000000001',
  statementOpen: 'f5000000-0000-4000-8000-000000000002',
  statementWalled: 'f5000000-0000-4000-8000-000000000003',
  statementFundWalled: 'f5000000-0000-4000-8000-000000000004',
  statementSmaB: 'f5000000-0000-4000-8000-000000000005',
  aliasVehicle: 'f5000000-0000-4000-8000-000000000006',
  aliasSponsor: 'f5000000-0000-4000-8000-000000000007',
  aliasSponsorWalled: 'f5000000-0000-4000-8000-000000000008',
  aliasClientA: 'f5000000-0000-4000-8000-000000000009',
  aliasClientB: 'f5000000-0000-4000-8000-000000000010',
  // What funds hold at a date (migration 0057, decision 0041 D22): the open sponsor's fund stated
  // one company twice for one date, the later row in force; a fund of the sponsor behind the wall
  // stated the other company once, and what is kept of that fund follows its sponsor.
  sponsorFundWalled: 'f5700000-0000-4000-8000-000000000001',
  fundHoldingValueReplaced: 'f5700000-0000-4000-8000-000000000002',
  fundHoldingValueOpen: 'f5700000-0000-4000-8000-000000000003',
  fundHoldingValueWalled: 'f5700000-0000-4000-8000-000000000004',
  // What the vehicle plans to commit in a year (migration 0059, decision 0041 D22): planned twice,
  // the later plan in force.
  pacingPlanReplaced: 'f5900000-0000-4000-8000-000000000001',
  pacingPlanOpen: 'f5900000-0000-4000-8000-000000000002',
  // Exchange rates (migration 0101, decision 0041 D26): the euro's stated twice, the later in force.
  exchangeRateReplaced: 'f9300000-0000-4000-8000-000000000001',
  exchangeRateOpen: 'f9300000-0000-4000-8000-000000000002',
  exchangeRateOther: 'f9300000-0000-4000-8000-000000000003',
  // What investor relations keeps (migration 0102, decision 0041 D40): a person and a record of
  // each of two clients, and one answer the firm gives to all.
  clientPersonA: 'f9400000-0000-4000-8000-000000000001',
  clientPersonB: 'f9400000-0000-4000-8000-000000000002',
  clientRecordA: 'f9400000-0000-4000-8000-000000000003',
  clientRecordB: 'f9400000-0000-4000-8000-000000000004',
  clientAnswer: 'f9400000-0000-4000-8000-000000000005',
  // Securities held in a company (migration 0060, decision 0035, D21). A follow-on co-investment
  // in the company of the open position, walled by the fixture wall, and entered after every
  // date the position counts are asked about. Each position records its own classes, each from
  // a securities form file of its own (one staged row per record, all promoted, and one spare
  // approved row for the writes the matrix tries); a third securities file was refused whole
  // and holds no row, so no reader is shown it.
  investmentSharedWalled: 'f7000000-0000-4000-8000-000000000001',
  securitiesFileOpen: 'f7000000-0000-4000-8000-000000000002',
  securitiesFileWalled: 'f7000000-0000-4000-8000-000000000003',
  securitiesFileRefused: 'f7000000-0000-4000-8000-000000000004',
  securitiesRowPreferred: 'f7000000-0000-4000-8000-000000000005',
  securitiesRowCommon: 'f7000000-0000-4000-8000-000000000006',
  securitiesRowPreferredRevision: 'f7000000-0000-4000-8000-000000000007',
  securitiesRowSpare: 'f7000000-0000-4000-8000-000000000008',
  securitiesRowWalledPreferred: 'f7000000-0000-4000-8000-000000000009',
  securitiesRowWalledSpare: 'f7000000-0000-4000-8000-00000000000a',
  /** Series A Preferred of the open position: version 1 Superseded by version 2, which is Current. */
  classPreferred: 'f7000000-0000-4000-8000-00000000000b',
  classCommon: 'f7000000-0000-4000-8000-00000000000c',
  /** Series A Preferred of the walled position: the same name, a class of its own. */
  classWalledPreferred: 'f7000000-0000-4000-8000-00000000000d',
  versionPreferredV1: 'f7000000-0000-4000-8000-00000000000e',
  versionPreferredV2: 'f7000000-0000-4000-8000-00000000000f',
  versionCommon: 'f7000000-0000-4000-8000-000000000010',
  versionWalledPreferred: 'f7000000-0000-4000-8000-000000000011',
  rightPreferred: 'f7000000-0000-4000-8000-000000000012',
  rightWalledPreferred: 'f7000000-0000-4000-8000-000000000013',
  // Capitalization tables and capital events (migration 0061), each from a staged row of its
  // position's securities file. The open table names the preferred class only, so the common
  // class stays free to withdraw.
  /** The open position's table: version 1 Superseded by version 2, which is Current. */
  capitalTableOpenV1: 'f7000000-0000-4000-8000-000000000014',
  capitalTableOpenV2: 'f7000000-0000-4000-8000-000000000015',
  capitalTableWalled: 'f7000000-0000-4000-8000-000000000016',
  capitalLineOpenV1: 'f7000000-0000-4000-8000-000000000017',
  capitalLineOpenV2: 'f7000000-0000-4000-8000-000000000018',
  capitalLineWalled: 'f7000000-0000-4000-8000-000000000019',
  /** An issuance of common below the preferred's conversion price, and the adjustment it set off. */
  eventIssueOpen: 'f7000000-0000-4000-8000-00000000001a',
  eventAdjustmentOpen: 'f7000000-0000-4000-8000-00000000001b',
  /** The issuance of the walled preferred the follow-on bought into. */
  eventIssueWalled: 'f7000000-0000-4000-8000-00000000001c',
  securitiesRowTable: 'f7000000-0000-4000-8000-00000000001d',
  securitiesRowTableRevision: 'f7000000-0000-4000-8000-00000000001e',
  securitiesRowIssue: 'f7000000-0000-4000-8000-00000000001f',
  securitiesRowAdjustment: 'f7000000-0000-4000-8000-000000000020',
  securitiesRowWalledTable: 'f7000000-0000-4000-8000-000000000021',
  securitiesRowWalledIssue: 'f7000000-0000-4000-8000-000000000022',
  /** An exception about each position's Current table: the walled one stays inside the wall. */
  exceptionOpenCapitalTable: 'f7000000-0000-4000-8000-000000000023',
  exceptionWalledCapitalTable: 'f7000000-0000-4000-8000-000000000024',
  // Holdings and our share of a vehicle (migration 0062), each from a staged row of its
  // position's securities file. Each position holds its preferred class through a vehicle; the
  // common class of the open position is held by nobody, so it stays free to withdraw.
  /** The open position's purchase of the preferred: version 1 Superseded by version 2, which is Current. */
  movementOpenV1: 'f7000000-0000-4000-8000-000000000025',
  movementOpenV2: 'f7000000-0000-4000-8000-000000000026',
  /** The walled follow-on's purchase, part of the issuance it bought into. */
  movementWalled: 'f7000000-0000-4000-8000-000000000027',
  vehicleInterestOpen: 'f7000000-0000-4000-8000-000000000028',
  vehicleInterestWalled: 'f7000000-0000-4000-8000-000000000029',
  securitiesRowMovement: 'f7000000-0000-4000-8000-00000000002a',
  securitiesRowMovementRevision: 'f7000000-0000-4000-8000-00000000002b',
  securitiesRowVehicleInterest: 'f7000000-0000-4000-8000-00000000002c',
  securitiesRowWalledMovement: 'f7000000-0000-4000-8000-00000000002d',
  securitiesRowWalledVehicleInterest: 'f7000000-0000-4000-8000-00000000002e',
  // The right of each position's preferred class, from a staged row of its own.
  securitiesRowRight: 'f7000000-0000-4000-8000-00000000002f',
  securitiesRowWalledRight: 'f7000000-0000-4000-8000-000000000030',
  // Who said that the classes on record are all the company has (migration 0062): the deal team of
  // the open position's, that they are not; the wall member of the walled one's, that they are.
  classListOpen: 'f7000000-0000-4000-8000-000000000031',
  classListWalled: 'f7000000-0000-4000-8000-000000000032',
  // The papers of a deal and what is written down by hand (migration 0064, decision 0041 D24). A
  // memo on each deal, one of them walled. A call the deal team wrote down on the open deal and one
  // the wall member wrote down on the walled deal, whose sponsor everyone reads: the wall of the
  // deal alone keeps it inside. Each has the contact who was on it and a next step.
  documentDealOpen: 'f6400000-0000-4000-8000-000000000001',
  documentDealWalled: 'f6400000-0000-4000-8000-000000000002',
  noteDealOpen: 'f6400000-0000-4000-8000-000000000003',
  noteDealWalled: 'f6400000-0000-4000-8000-000000000004',
  nextStepOpen: 'f6400000-0000-4000-8000-000000000005',
  nextStepWalled: 'f6400000-0000-4000-8000-000000000006',
} as const;

/**
 * The fixture's securities (migration 0060): the dates and the source note of the records, and
 * the payload of a staged securities row linked to a position (the link is what walls the row,
 * migration 0009; the rest of a payload is the staging contract's, slice S10).
 */
export const FIXTURE_SECURITIES = {
  /** The open position's entry, from which its classes' terms run. */
  openEffective: '2022-03-15',
  /** The walled follow-on's entry: after 2024-09-30, the last date the position counts ask about. */
  walledEntry: '2024-11-15',
  /** The date of the open position's capitalization table (migration 0061). */
  openTableDate: '2023-12-31',
  /** The date of the walled follow-on's table: the last the company gave before its entry. */
  walledTableDate: '2024-06-30',
  sourceNote: 'Fixture terms, made up for the access matrix; no document.',
} as const;

/** The payload of a staged securities row of a position, as JSON text for SQL. */
export function securitiesPayload(investmentId: string, investmentNumber: string): string {
  return JSON.stringify({
    link: { status: 'matched', investmentId, investmentNumber },
  });
}

/** What a package note may be cited for, as the reference wording of a package note says. */
export const PACKAGE_NOTE_SCOPE = JSON.stringify({
  reports: ['package'],
  bases: ['gross', 'net'],
  formats: ['xlsx', 'docx', 'pptx'],
});

/** The synthetic bank details every fixture wire instruction carries, encrypted with the prototype key. */
export const FIXTURE_BANK_DETAILS: BankDetails = {
  bankName: 'Harbor Street Bank',
  accountName: 'Harborlight Fund IV',
  accountNumber: '4455667788',
  routingCode: '021000021',
};
export const fixtureCipher = new FieldCipher(DEV_FIELD_KEY);

export interface Actor {
  name: string;
  userId: string;
  roles: AppRole[];
  clientIds?: string[];
}

export const actors: Actor[] = [
  { name: 'viewer', userId: ids.users.viewer, roles: ['viewer'] },
  { name: 'deal_team', userId: ids.users.dealTeam, roles: ['deal_team'] },
  { name: 'operations', userId: ids.users.operations, roles: ['operations'] },
  { name: 'approver', userId: ids.users.approver, roles: ['approver'] },
  {
    name: 'investor_relations(A)',
    userId: ids.users.investorRelationsA,
    roles: ['investor_relations'],
    clientIds: [ids.clientA],
  },
  { name: 'platform_admin', userId: ids.users.platformAdmin, roles: ['platform_admin'] },
  { name: 'auditor', userId: ids.users.auditor, roles: ['auditor'] },
  { name: 'wall_member(deal_team)', userId: ids.users.wallMember, roles: ['deal_team'] },
  // The system actor (migration 0006 inserts its user row; no fixture row is needed).
  { name: 'service', userId: SYSTEM_USER_ID, roles: ['service'] },
];

/** The rows of a table an actor sees under their own row-level security context. */
export async function countAs(handle: DbHandle, actor: Actor, table: string): Promise<number> {
  return withUserContext(
    handle.db,
    {
      userId: actor.userId,
      roles: actor.roles,
      ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
    },
    async (tx) => {
      const r = await tx.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${table}`));
      return r.rows[0]?.n ?? -1;
    },
  );
}

/**
 * What pb.client_position_counts answers a caller about each client on a date, for each count
 * given as the caller's own read (migrations 0035, 0044 and 0056): yes, no, or null for no answer.
 */
export async function positionAnswersAs(
  handle: DbHandle,
  context: UserContext,
  onDate: string,
  clients: readonly string[],
  reads: readonly (number | null)[],
): Promise<(boolean | null)[][]> {
  return withUserContext(handle.db, context, async (tx) => {
    const answers: (boolean | null)[][] = [];
    for (const client of clients) {
      const row: (boolean | null)[] = [];
      for (const read of reads) {
        const r = await tx.execute<{ answer: boolean | null }>(
          sql`select pb.client_position_counts(${client}::uuid, ${onDate}::date, ${read}::integer) as answer`,
        );
        row.push(r.rows[0]?.answer ?? null);
      }
      answers.push(row);
    }
    return answers;
  });
}

/** The user context of a fixture actor, as every test sets it. */
export const contextOf = (actor: Actor): UserContext => ({
  userId: actor.userId,
  roles: actor.roles,
  ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
});

/**
 * The kept file of the fixture (migration 0028): the 22 bytes of an empty zip stand for a
 * workbook, with the SHA-256 of those bytes, and one hash and one approval time stand for the
 * content hash and the approval of both Approved packages. The insert guard compares all three.
 */
const FIXTURE_FILE_BYTES = Buffer.from(`504b0506${'00'.repeat(18)}`, 'hex');
export const FIXTURE_FILE = {
  hex: FIXTURE_FILE_BYTES.toString('hex'),
  byteSize: FIXTURE_FILE_BYTES.length,
  sha256: createHash('sha256').update(FIXTURE_FILE_BYTES).digest('hex'),
  contentHash: createHash('sha256').update('fixture package content').digest('hex'),
  lockedAt: '2023-11-14T10:00:00Z',
  /** The approval of the first Approved package before it was sent back (migration 0032). */
  sentBackAt: '2023-11-13T10:00:00Z',
  mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

/**
 * The dates of the fixture's two Released packages (migration 0038): the first approval of the
 * one that was sent back, the approval both hold, their release, and the day of that release, the
 * first day a distribution may be sent on: one day in UTC and twelve hours behind it alike, which
 * is where the guard counts it (migration 0098).
 */
export const FIXTURE_RELEASE = {
  firstApprovedAt: '2023-05-10T10:00:00Z',
  approvedAt: '2023-05-11T10:00:00Z',
  releasedAt: '2023-05-12T15:00:00Z',
  releasedOn: '2023-05-12',
} as const;

/** The columns of rpt.report_file after id and package_id, as SQL values, for one file name. */
export function fixtureFileValues(
  fileName: string,
  over: Partial<Record<'code' | 'sha256' | 'contentHash' | 'lockedAt', string>> = {},
): string {
  const f = { code: 'client_quarterly_workbook', ...FIXTURE_FILE, ...over };
  return `'${f.code}', 1, 'xlsx', '${fileName}', '${f.mediaType}', ${f.byteSize}, '${f.sha256}', '${f.contentHash}', '\\x${f.hex}', '${f.lockedAt}'`;
}

/**
 * What the fixture's weekly issues share (the weekly issue migration): their dates and the hash
 * the guard reads. Each stands for an issue made before migration 0039: it keeps a count of the
 * positions on record, which only the owner of the database may write (`loadFixture` runs as the
 * owner; the role every request runs as is refused a count, decision 0031, D29 as amended). The
 * one exception is the issue that holds a position of the walled sponsor (migration 0044), made
 * after it: that one keeps no count.
 */
export const FIXTURE_ISSUE = {
  asOf: '2024-08-09',
  periodEnd: '2024-06-30',
  contentHash: createHash('sha256').update('fixture weekly issue content').digest('hex'),
  issuedAt: '2024-08-09T16:00:00Z',
  /** The date and the issue time of the issue that lists a client's commitment. */
  clientAsOf: '2024-08-02',
  clientIssuedAt: '2024-08-02T16:00:00Z',
  /** The date and the issue time of the issue whose pipeline names the walled opportunity. */
  pipelineAsOf: '2024-07-26',
  pipelineIssuedAt: '2024-07-26T16:00:00Z',
  /** The date and the issue time of the issue whose pipeline names the walled sponsor. */
  sponsorAsOf: '2024-07-19',
  sponsorIssuedAt: '2024-07-19T16:00:00Z',
  /** The date and the issue time of the issue whose pipeline names open records alone. */
  rolesAsOf: '2024-07-12',
  rolesIssuedAt: '2024-07-12T16:00:00Z',
  /** The date and the issue time of the issue that holds a position of the walled sponsor. */
  sponsorPositionAsOf: '2024-08-23',
  sponsorPositionIssuedAt: '2024-08-23T16:00:00Z',
} as const;

/**
 * The content of a weekly issue that holds the positions named, as JSON text for SQL, with the
 * commitments its notices are read through (none unless given).
 */
export function fixtureIssueContent(
  refs: readonly string[],
  over: Partial<Record<'asOf' | 'periodEnd', string>> = {},
  commitments: readonly string[] = [],
): string {
  return JSON.stringify({
    contentVersion: 1,
    lines: refs.map((ref) => ({ ref, held: true })),
    commitments,
    report: { asOf: FIXTURE_ISSUE.asOf, periodEnd: FIXTURE_ISSUE.periodEnd, ...over },
  });
}

/**
 * The content of a weekly issue of version 2 (decision 0031, As built: S38), as JSON text for
 * SQL: the positions named as its lines and as the lines of its schedule, a pipeline section
 * whose live deals are those named, each under one sponsor (the open one unless given; none for
 * a sponsor its issuer may not read), and the opportunities and the sponsors it lists (the same
 * deals and that sponsor unless given).
 */
export function fixturePipelineContent(
  refs: readonly string[],
  deals: readonly string[],
  listed: readonly string[] = deals,
  over: Partial<Record<'asOf' | 'periodEnd', string>> = {},
  sponsor: string | null = ids.sponsor,
): string {
  return JSON.stringify({
    contentVersion: 2,
    lines: refs.map((ref) => ({ ref, held: true })),
    commitments: [],
    opportunities: listed,
    sponsors: sponsor === null ? [] : [sponsor],
    report: {
      asOf: FIXTURE_ISSUE.asOf,
      periodEnd: FIXTURE_ISSUE.periodEnd,
      ...over,
      pipeline: {
        opportunities: deals.map((opportunityId) => ({ opportunityId, sponsorId: sponsor })),
        moves: [],
      },
      schedule: [{ lines: refs.map((investmentNumber) => ({ investmentNumber })) }],
    },
  });
}

export async function loadFixture(handle: DbHandle): Promise<void> {
  const u = ids.users;
  await handle.exec(`
    insert into core.app_user (id, external_id, display_name, email) values
      ('${u.viewer}', 'viewer', 'Viewer One', 'viewer@portfolio-beach.example'),
      ('${u.dealTeam}', 'dealteam', 'Deal Team One', 'deal@portfolio-beach.example'),
      ('${u.operations}', 'ops', 'Operations One', 'ops@portfolio-beach.example'),
      ('${u.approver}', 'approver', 'Approver One', 'approver@portfolio-beach.example'),
      ('${u.investorRelationsA}', 'ir', 'IR One', 'ir@portfolio-beach.example'),
      ('${u.platformAdmin}', 'admin', 'Admin One', 'admin@portfolio-beach.example'),
      ('${u.auditor}', 'auditor', 'Auditor One', 'auditor@portfolio-beach.example'),
      ('${u.wallMember}', 'walled', 'Wall Member', 'walled@portfolio-beach.example'),
      ('${u.operations2}', 'ops2', 'Operations Two', 'ops2@portfolio-beach.example');
    insert into core.sponsor (id, name, canonical_name, tier) values ('${ids.sponsor}', 'Harborlight Capital', 'harborlight capital', 'sponsor_tier.core');
    insert into core.sponsor_fund (id, sponsor_id, name, canonical_name, vintage, strategy) values ('${ids.sponsorFund}', '${ids.sponsor}', 'Harborlight Fund IV', 'harborlight fund iv', 2021, 'strategy.buyout');
    insert into core.portfolio_company (id, name, canonical_name, sector, geography) values
      ('${ids.company1}', 'Saltmarsh Holdings', 'saltmarsh holdings', 'sector.software', 'geography.north_america'),
      ('${ids.company2}', 'Tidewater Diagnostics', 'tidewater diagnostics', 'sector.healthcare', 'geography.europe');
    insert into core.vehicle (id, name, vehicle_type, vintage) values ('${ids.vehicle}', 'Beach Co-Invest Fund I', 'vehicle_type.co_invest', 2021);
    insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values
      ('${ids.investment1}', 'INV-0001', '${ids.vehicle}', '${ids.company1}', '${ids.sponsorFund}', '${ids.sponsor}', 'deal_type.co_invest_equity', '2022-03-15'),
      ('${ids.investmentWalled}', 'INV-0002', '${ids.vehicle}', '${ids.company2}', '${ids.sponsorFund}', '${ids.sponsor}', 'deal_type.co_invest_equity', '2023-06-30');
    insert into core.client (id, name) values ('${ids.clientA}', 'Client Alpha'), ('${ids.clientB}', 'Client Beta'), ('${ids.clientC}', 'Client Delta');
    insert into core.lp_commitment (id, client_id, vehicle_id, amount, commitment_date, closing_number, ownership_pct) values
      (gen_random_uuid(), '${ids.clientA}', '${ids.vehicle}', 60000000, '2021-06-30', 1, 0.6),
      (gen_random_uuid(), '${ids.clientB}', '${ids.vehicle}', 40000000, '2021-06-30', 1, 0.4);
    insert into core.commitment (id, vehicle_id, sponsor_fund_id, client_id, amount, commitment_date) values
      ('${ids.commitmentPooled}', '${ids.vehicle}', '${ids.sponsorFund}', null, 25000000, '2021-09-30'),
      ('${ids.commitmentSmaB}', '${ids.vehicle}', '${ids.sponsorFund}', '${ids.clientB}', 5000000, '2021-09-30');
    insert into core.wall (id, name, description) values ('${ids.wall}', 'Project Tidewater', 'Restricted deal');
    insert into core.wall_member (wall_id, user_id) values ('${ids.wall}', '${u.wallMember}');
    insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'investment', '${ids.investmentWalled}');
    insert into core.wall (id, name, description) values ('${ids.wallOther}', 'Project Breakwater', 'Restricted deal, no member in the fixture');
    insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wallOther}', 'investment', '${ids.investmentWalled}');
    insert into mon.quarterly_performance (investment_id, period_end, revenue_ltm, ebitda_ltm, ev, net_debt, status) values
      ('${ids.investment1}', '2024-06-30', 120000000, 30000000, 360000000, 90000000, 'record_status.approved'),
      ('${ids.investmentWalled}', '2024-06-30', 80000000, 16000000, 200000000, 60000000, 'record_status.approved');
    insert into mon.valuation (id, investment_id, period_end, version, method, fair_value, state, lock_hash, prepared_by, deal_team_approved_by, approved_by, approved_at) values
      ('${ids.valuationLocked}', '${ids.investment1}', '2024-06-30', 1, 'valuation_method.sponsor_mark', 45000000, 'Locked', 'abc123', '${u.operations}', '${u.dealTeam}', '${u.approver}', now()),
      ('${ids.valuationWalledDraft}', '${ids.investmentWalled}', '2024-06-30', 1, 'valuation_method.sponsor_mark', 30000000, 'Draft', null, '${u.operations}', null, null, null);
    insert into mon.cash_flow (investment_id, flow_date, flow_type, amount, status) values
      ('${ids.investment1}', '2022-03-15', 'flow_type.contribution', -30000000, 'record_status.approved'),
      ('${ids.investment1}', '2024-01-31', 'flow_type.distribution', 5000000, 'record_status.approved'),
      ('${ids.investmentWalled}', '2023-06-30', 'flow_type.contribution', -20000000, 'record_status.approved');
    insert into audit.event (actor_id, actor_type, action, entity, entity_id) values
      ('${u.operations}', 'user', 'valuation.lock', 'mon.valuation', '${ids.valuationLocked}'),
      ('${u.operations}', 'user', 'cash_flow.promote', 'mon.cash_flow', null);
    insert into stg.intake_file (id, source, file_name, content_hash, received_by, row_count, status) values
      ('${ids.intakeFile}', 'accounting', 'accounting-export-2024-06-30.csv', 'fixture-hash-0001', '${u.operations}', 3, 'validated');
    insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload, status) values
      ('${ids.intakeRowVisible}', '${ids.intakeFile}', 1, 'INV-0001|2024-06-30', 'quarterly_performance',
        '{"link": {"status": "matched", "investmentId": "${ids.investment1}", "investmentNumber": "INV-0001"}}', 'validated'),
      ('${ids.intakeRowWalled}', '${ids.intakeFile}', 2, 'INV-0002|2024-06-30', 'quarterly_performance',
        '{"link": {"status": "matched", "investmentId": "${ids.investmentWalled}", "investmentNumber": "INV-0002"}}', 'validated'),
      ('${ids.intakeRowUnlinked}', '${ids.intakeFile}', 3, 'INV-9999|2024-06-30', 'quarterly_performance',
        '{"link": {"status": "unmatched", "investmentId": null, "investmentNumber": null}}', 'flagged');
    insert into stg.valuation (id, intake_file_id, row_no, report_date, investment_number, investment_id, reported_value, match_status, status) values
      ('${ids.weeklyVisible}', null, 1, '2024-07-05', 'INV-0001', '${ids.investment1}', 46000000, 'matched', 'validated'),
      ('${ids.weeklyWalled}', null, 2, '2024-07-05', 'INV-0002', '${ids.investmentWalled}', 31000000, 'matched', 'validated'),
      ('${ids.weeklyUnlinked}', null, 3, '2024-07-05', 'INV-9999', null, 1, 'unmatched', 'flagged');
    insert into core.company_alias (id, portfolio_company_id, alias) values
      ('${ids.companyAlias}', '${ids.company1}', 'Saltmarsh Group');
    insert into ops.data_exception (id, source, entity, entity_id, rule_id, severity, state) values
      ('${ids.exceptionVisibleRow}', 'accounting_import', 'stg.intake_row', '${ids.intakeRowVisible}', 'TIE-01', 'exception_severity.high', 'open'),
      ('${ids.exceptionWalledRow}', 'accounting_import', 'stg.intake_row', '${ids.intakeRowWalled}', 'TIE-01', 'exception_severity.high', 'open'),
      ('${ids.exceptionUnlinkedRow}', 'accounting_import', 'stg.intake_row', '${ids.intakeRowUnlinked}', 'XREF-01', 'exception_severity.high', 'open');
    insert into doc.document (id, source_system, source_item_id, file_name, folder, title, doc_type, sponsor_id, sponsor_fund_id, investment_id, period_end, content_hash, size_bytes, page_count, received_at, review_status, classification_confidence) values
      ('${ids.documentOpen}', 'local_folder', 'inbox/2024-06-30 Harborlight Fund IV - Quarterly financials - Saltmarsh Holdings.pdf',
        '2024-06-30 Harborlight Fund IV - Quarterly financials - Saltmarsh Holdings.pdf', 'inbox', 'Saltmarsh Holdings quarterly report Q2 2024',
        'doc_type.quarterly_financials', '${ids.sponsor}', '${ids.sponsorFund}', '${ids.investment1}', '2024-06-30', 'fixture-doc-hash-0001', 20480, 4, '2024-08-10T09:00:00Z', 'Classified', 0.97),
      ('${ids.documentWalled}', 'local_folder', 'inbox/2024-06-30 Harborlight Fund IV - Quarterly financials - Tidewater Diagnostics.pdf',
        '2024-06-30 Harborlight Fund IV - Quarterly financials - Tidewater Diagnostics.pdf', 'inbox', 'Tidewater Diagnostics quarterly report Q2 2024',
        'doc_type.quarterly_financials', '${ids.sponsor}', '${ids.sponsorFund}', '${ids.investmentWalled}', '2024-06-30', 'fixture-doc-hash-0002', 20992, 4, '2024-08-11T09:00:00Z', 'Classified', 0.97);
    insert into doc.expected_document (id, investment_id, sponsor_fund_id, period_end, doc_type, due_date, received_document_id) values
      ('${ids.expectedDocumentOpen}', '${ids.investment1}', null, '2024-06-30', 'doc_type.quarterly_financials', '2024-08-14', '${ids.documentOpen}'),
      ('${ids.expectedDocumentWalled}', '${ids.investmentWalled}', null, '2024-06-30', 'doc_type.quarterly_financials', '2024-08-14', '${ids.documentWalled}');
    insert into doc.extraction_run (id, document_id, investment_id, period_end, schema_id, prompt_id, prompt_version, model_id, state, tokens_in, tokens_out, cost_usd, started_at, finished_at, requested_by) values
      ('${ids.extractionRunOpen}', '${ids.documentOpen}', '${ids.investment1}', '2024-06-30', 'quarterly_financials', 'quarterly_extraction', '1', 'mock', 'Succeeded', 1200, 300, 0.0081, '2024-08-12T10:00:00Z', '2024-08-12T10:00:05Z', '${u.operations}'),
      ('${ids.extractionRunWalled}', '${ids.documentWalled}', '${ids.investmentWalled}', '2024-06-30', 'quarterly_financials', 'quarterly_extraction', '1', 'mock', 'Succeeded', 1250, 310, 0.0084, '2024-08-12T10:01:00Z', '2024-08-12T10:01:05Z', '${u.operations}');
    insert into stg.extracted_value (id, run_id, investment_id, field, value, unit, page, quote, confidence, validation_state) values
      ('${ids.extractedValueOpenRevenue}', '${ids.extractionRunOpen}', '${ids.investment1}', 'revenue_ltm', '120.00', 'USD_M', 2, 'LTM revenue 120.00', 0.95, 'clean'),
      ('${ids.extractedValueOpenEbitda}', '${ids.extractionRunOpen}', '${ids.investment1}', 'ebitda_ltm', '30.00', 'USD_M', 2, 'LTM EBITDA 30.00', 0.72, 'flagged'),
      ('${ids.extractedValueWalledRevenue}', '${ids.extractionRunWalled}', '${ids.investmentWalled}', 'revenue_ltm', '80.00', 'USD_M', 2, 'LTM revenue 80.00', 0.95, 'clean'),
      ('${ids.extractedValueWalledEbitda}', '${ids.extractionRunWalled}', '${ids.investmentWalled}', 'ebitda_ltm', '16.00', 'USD_M', 2, 'LTM EBITDA 16.00', 0.95, 'clean');
    insert into ops.data_exception (id, source, entity, entity_id, rule_id, severity, state) values
      ('${ids.exceptionOpenDocument}', 'documents', 'doc.document', '${ids.documentOpen}', 'DOC-READ-01', 'exception_severity.high', 'open'),
      ('${ids.exceptionWalledDocument}', 'documents', 'doc.document', '${ids.documentWalled}', 'DOC-READ-01', 'exception_severity.high', 'open'),
      ('${ids.exceptionOpenRun}', 'extraction', 'doc.extraction_run', '${ids.extractionRunOpen}', 'EXT-RUN-01', 'exception_severity.high', 'open'),
      ('${ids.exceptionWalledRun}', 'extraction', 'doc.extraction_run', '${ids.extractionRunWalled}', 'EXT-RUN-01', 'exception_severity.high', 'open');
  `);
  // The Idempotency-Key store (migration 0015): one completed key of operations and one pending
  // key of the deal team, so the matrix can show that a row is its owner's alone, that a pending
  // row may be completed or released and that a completed one never changes.
  await handle.exec(`
    insert into ops.idempotency_key (user_id, method, path, key, request_hash, response_status, response_body, response_etag) values
      ('${u.operations}', 'POST', '/api/v1/valuations/${ids.valuationLocked}/commands', 'fixture-key-completed', 'sealed-fixture-digest-1', 200, '{"id": "${ids.valuationLocked}", "state": "Locked"}', '"2"'),
      ('${u.dealTeam}', 'POST', '/api/v1/opportunities', 'fixture-key-pending', 'sealed-fixture-digest-2', null, null, null);
  `);
  await handle.exec(`
    insert into ops.kept_view (id, owner_id, page, name, filters, is_shared) values
      ('${ids.viewOwn}', '${u.dealTeam}', '/sponsors', 'Mine', '{"q": "sample"}', false),
      ('${ids.viewShared}', '${u.operations}', '/portfolio', 'Everything ever held', '{"status": "all"}', true);
    insert into ops.first_view (user_id, page, view_id) values ('${u.dealTeam}', '/sponsors', '${ids.viewOwn}');
  `);
  const enc = encryptBankDetails(fixtureCipher, FIXTURE_BANK_DETAILS);
  const masked = maskBankDetails(FIXTURE_BANK_DETAILS);
  await handle.exec(`
    insert into deal.opportunity (id, name, company_name, portfolio_company_id, sponsor_id, sponsor_fund_id, deal_type, sector, geography, stage, owner_id, received_date, target_commitment) values
      ('${ids.opportunityOpen}', 'Project Saltmarsh II', 'Saltmarsh Holdings', '${ids.company1}', '${ids.sponsor}', '${ids.sponsorFund}', 'deal_type.co_invest_equity', 'sector.software', 'geography.north_america', 'Closing', '${u.dealTeam}', '2024-03-01', 10000000),
      ('${ids.opportunityWalled}', 'Project Tidewater II', 'Tidewater Diagnostics', '${ids.company2}', '${ids.sponsor}', '${ids.sponsorFund}', 'deal_type.co_invest_equity', 'sector.healthcare', 'geography.europe', 'Closing', '${u.wallMember}', '2024-04-01', 8000000);
    insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'opportunity', '${ids.opportunityWalled}');
    insert into deal.opportunity_stage_history (id, opportunity_id, from_stage, to_stage, command, changed_by, changed_at) values
      ('${ids.stageHistoryOpen}', '${ids.opportunityOpen}', 'Approved', 'Closing', 'advance', '${u.dealTeam}', '2024-09-20T10:00:00Z'),
      ('${ids.stageHistoryWalled}', '${ids.opportunityWalled}', 'Approved', 'Closing', 'advance', '${u.wallMember}', '2024-09-21T10:00:00Z');
    insert into deal.diligence_task (id, opportunity_id, workstream, title, owner_id, status, required_for_ic) values
      ('${ids.diligenceTaskOpen}', '${ids.opportunityOpen}', 'diligence_workstream.financial', 'Quality of earnings review', '${u.dealTeam}', 'done', true),
      ('${ids.diligenceTaskWalled}', '${ids.opportunityWalled}', 'diligence_workstream.financial', 'Quality of earnings review', '${u.wallMember}', 'open', true);
    insert into deal.ic_decision (id, opportunity_id, decision_date, decision, amount, conditions, recorded_by) values
      ('${ids.icDecisionOpen}', '${ids.opportunityOpen}', '2024-09-15', 'approved', 10000000, '["Close by year end"]', '${u.approver}'),
      ('${ids.icDecisionWalled}', '${ids.opportunityWalled}', '2024-09-16', 'approved', 8000000, '[]', '${u.approver}');
    insert into deal.allocation (id, opportunity_id, investment_id, vehicle_id, client_id, requested, received) values
      ('${ids.allocationOpen}', '${ids.opportunityOpen}', null, '${ids.vehicle}', null, 10000000, null),
      ('${ids.allocationWalled}', '${ids.opportunityWalled}', null, '${ids.vehicle}', null, 8000000, null),
      ('${ids.allocationInvestment}', null, '${ids.investment1}', '${ids.vehicle}', null, 30000000, 30000000),
      ('${ids.allocationOpenClientA}', '${ids.opportunityOpen}', null, '${ids.vehicle}', '${ids.clientA}', 6000000, 6000000),
      ('${ids.allocationOpenClientB}', '${ids.opportunityOpen}', null, '${ids.vehicle}', '${ids.clientB}', 4000000, null);
    insert into deal.closing (id, opportunity_id, investment_id, close_date, commitment_amount, state) values
      ('${ids.closingOpen}', '${ids.opportunityOpen}', null, '2024-10-31', 10000000, 'Open'),
      ('${ids.closingWalled}', '${ids.opportunityWalled}', null, '2024-11-15', 8000000, 'Open');
    insert into deal.closing_item (id, closing_id, item_code, label, required, status) values
      ('${ids.closingItemOpen}', '${ids.closingOpen}', 'signed_documents', 'Signed subscription and transaction documents', true, 'open'),
      ('${ids.closingItemWalled}', '${ids.closingWalled}', 'signed_documents', 'Signed subscription and transaction documents', true, 'open');
    insert into deal.legal_term (id, closing_id, term_type, value, status) values
      ('${ids.legalTermOpen}', '${ids.closingOpen}', 'legal_term_type.management_fee', '{"rate": "0.0100"}', 'draft'),
      ('${ids.legalTermWalled}', '${ids.closingWalled}', 'legal_term_type.management_fee', '{"rate": "0.0125"}', 'draft');
    insert into mon.wire_instruction (id, investment_id, counterparty_name, version, bank_details_enc, bank_details_masked, state, proposed_by, proposed_at, source_note, callback_by, callback_at, callback_number_source, callback_result, verified_at, active) values
      ('${ids.wireInstructionVerified}', '${ids.investment1}', 'Harborlight Fund IV', 1, '${enc}', '${masked}', 'Verified', '${u.operations}', '2024-08-01T09:00:00Z', 'Subscription documents at close', '${u.operations2}', '2024-08-02T15:00:00Z', 'prior_instruction', 'confirmed', '2024-08-02T15:05:00Z', true),
      ('${ids.wireInstructionProposed}', '${ids.investment1}', 'Harborlight Fund IV', 2, '${enc}', '${masked}', 'Proposed', '${u.operations}', '2024-09-02T09:00:00Z', 'Changed instructions received in the notice', null, null, null, null, null, false);
    insert into mon.capital_notice (id, notice_type, vehicle_id, investment_id, issue_date, due_date, amount, state, wire_change_flag, urgency_flag, funded_at, funded_by) values
      ('${ids.capitalNoticeOpen}', 'notice_type.capital_call', '${ids.vehicle}', '${ids.investment1}', '2024-09-01', '2024-09-15', 2000000, 'Funded', true, true, '2024-09-15T14:00:00Z', '${u.operations}'),
      ('${ids.capitalNoticeOpenDistribution}', 'notice_type.distribution', '${ids.vehicle}', '${ids.investment1}', '2024-10-01', '2024-10-15', 500000, 'Reviewed', false, false, null, null),
      ('${ids.capitalNoticeWalled}', 'notice_type.capital_call', '${ids.vehicle}', '${ids.investmentWalled}', '2024-09-05', '2024-09-20', 1000000, 'TicketDrafted', false, false, null, null);
    insert into mon.trade_ticket (id, capital_notice_id, wire_instruction_id, amount, funding_date, prepared_by, prepared_at, approved_by, approved_at, state) values
      ('${ids.tradeTicketOpen}', '${ids.capitalNoticeOpen}', '${ids.wireInstructionVerified}', 2000000, '2024-09-15', '${u.operations}', '2024-09-03T09:00:00Z', '${u.approver}', '2024-09-04T09:00:00Z', 'Funded'),
      ('${ids.tradeTicketWalled}', '${ids.capitalNoticeWalled}', null, 1000000, '2024-09-20', '${u.operations}', '2024-09-06T09:00:00Z', null, null, 'Drafted');
    insert into mon.deal_change_request (id, investment_id, change_type, effective_date, summary, owner_id, submitted_by, state) values
      ('${ids.changeRequestOpen}', '${ids.investment1}', 'change_type.add_on_acquisition', '2024-08-15', 'Add-on acquisition of a regional competitor closed', null, '${u.dealTeam}', 'Submitted'),
      ('${ids.changeRequestWalled}', '${ids.investmentWalled}', 'change_type.recapitalization', '2024-08-20', 'Dividend recapitalization completed', '${u.operations}', '${u.wallMember}', 'Routed');
    insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, content) values
      ('${ids.packageA}', '${ids.clientA}', '2024-06-30', '2024-08-09', 'gross', 'final', 'QAFailed', '${u.investorRelationsA}', '{"lines": [{"ref": "INV-0001"}]}'),
      ('${ids.packageB}', '${ids.clientB}', '2024-06-30', '2024-08-09', 'gross', 'final', 'Generated', '${u.operations}', '{"lines": [{"ref": "INV-0001"}]}'),
      ('${ids.packageWalledA}', '${ids.clientA}', '2024-03-31', '2024-05-10', 'gross', 'final', 'QAPassed', '${u.wallMember}', '{"lines": [{"ref": "INV-0001"}, {"ref": "INV-0002"}]}'),
      ('${ids.packageDraftA}', '${ids.clientA}', '2023-12-31', '2024-02-09', 'gross', 'preliminary', 'Draft', '${u.investorRelationsA}', null);
    insert into rpt.qa_result (id, package_id, run_no, rule, entity_ref, expected, actual, passed, detail) values
      ('${ids.qaResultFailedA}', '${ids.packageA}', 1, 'QA-RF-01', 'INV-0001', '120', '121.01', false, 'Begin NAV, flows and the gain or loss do not roll forward to the end NAV.'),
      ('${ids.qaResultPassedA}', '${ids.packageA}', 1, 'QA-RDY-01', 'INV-0001', null, '121.01', true, 'The position has an end NAV.'),
      ('${ids.qaResultB}', '${ids.packageB}', 1, 'QA-RDY-01', 'INV-0001', null, '80.5', true, 'The position has an end NAV.'),
      ('${ids.qaResultWalledA}', '${ids.packageWalledA}', 1, 'QA-RDY-01', 'INV-0002', null, '64.25', true, 'The position has an end NAV.');
    insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, reviewer_id, approved_at, content_hash, content) values
      ('${ids.packageApprovedA}', '${ids.clientA}', '2023-09-30', '2023-11-10', 'gross', 'final', 'Approved', '${u.investorRelationsA}', '${u.approver}', '${FIXTURE_FILE.sentBackAt}', '${FIXTURE_FILE.contentHash}', '{"lines": [{"ref": "INV-0001"}]}'),
      ('${ids.packageApprovedWalledA}', '${ids.clientA}', '2023-06-30', '2023-08-11', 'gross', 'final', 'Approved', '${u.wallMember}', '${u.approver}', '${FIXTURE_FILE.lockedAt}', '${FIXTURE_FILE.contentHash}', '{"lines": [{"ref": "INV-0001"}, {"ref": "INV-0002"}]}');
    insert into rpt.report_file (id, package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values
      ('${ids.reportFileSentBackA}', '${ids.packageApprovedA}', ${fixtureFileValues('2023-q3-gross-v1.xlsx', { lockedAt: FIXTURE_FILE.sentBackAt })});
    update rpt.package set approved_at = '${FIXTURE_FILE.lockedAt}' where id = '${ids.packageApprovedA}';
    insert into rpt.report_file (id, package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values
      ('${ids.reportFileA}', '${ids.packageApprovedA}', ${fixtureFileValues('2023-q3-gross-v1.xlsx')}),
      ('${ids.reportFileWalledA}', '${ids.packageApprovedWalledA}', ${fixtureFileValues('2023-q2-gross-v1.xlsx')});
    insert into rpt.weekly_issue (id, as_of, period_end, version, content, content_hash, positions_held, positions_on_record, issued_by, issued_at) values
      ('${ids.weeklyIssueOpen}', '${FIXTURE_ISSUE.asOf}', '${FIXTURE_ISSUE.periodEnd}', 1, '${fixtureIssueContent(['INV-0001'])}', '${FIXTURE_ISSUE.contentHash}', 1, 2, '${u.operations}', '${FIXTURE_ISSUE.issuedAt}'),
      ('${ids.weeklyIssueWalled}', '${FIXTURE_ISSUE.asOf}', '${FIXTURE_ISSUE.periodEnd}', 2, '${fixtureIssueContent(['INV-0001', 'INV-0002'])}', '${FIXTURE_ISSUE.contentHash}', 2, 2, '${u.operations2}', '2024-08-09T17:00:00Z'),
      ('${ids.weeklyIssueClient}', '${FIXTURE_ISSUE.clientAsOf}', '${FIXTURE_ISSUE.periodEnd}', 1, '${fixtureIssueContent(['INV-0001'], { asOf: FIXTURE_ISSUE.clientAsOf }, [ids.commitmentSmaB])}', '${FIXTURE_ISSUE.contentHash}', 1, 2, '${u.operations}', '${FIXTURE_ISSUE.clientIssuedAt}'),
      ('${ids.weeklyIssuePipeline}', '${FIXTURE_ISSUE.pipelineAsOf}', '${FIXTURE_ISSUE.periodEnd}', 1, '${fixturePipelineContent(['INV-0001'], [ids.opportunityWalled], undefined, { asOf: FIXTURE_ISSUE.pipelineAsOf })}', '${FIXTURE_ISSUE.contentHash}', 1, 2, '${u.operations}', '${FIXTURE_ISSUE.pipelineIssuedAt}'),
      ('${ids.weeklyIssueSponsor}', '${FIXTURE_ISSUE.sponsorAsOf}', '${FIXTURE_ISSUE.periodEnd}', 1, '${fixturePipelineContent(['INV-0001'], [ids.opportunityOpen], undefined, { asOf: FIXTURE_ISSUE.sponsorAsOf }, ids.sponsorWalled)}', '${FIXTURE_ISSUE.contentHash}', 1, 2, '${u.operations}', '${FIXTURE_ISSUE.sponsorIssuedAt}'),
      ('${ids.weeklyIssueRoles}', '${FIXTURE_ISSUE.rolesAsOf}', '${FIXTURE_ISSUE.periodEnd}', 1, '${fixturePipelineContent(['INV-0001'], [ids.opportunityOpen], undefined, { asOf: FIXTURE_ISSUE.rolesAsOf })}', '${FIXTURE_ISSUE.contentHash}', 1, 2, '${u.operations}', '${FIXTURE_ISSUE.rolesIssuedAt}');
    insert into ops.data_exception (id, source, entity, entity_id, rule_id, expected, actual, severity, state) values
      ('${ids.exceptionOpenChangeRequest}', 'change_request', 'mon.deal_change_request', '${ids.changeRequestOpen}', 'CR-QE-01', 'Applied by 2024-09-30', 'Submitted', 'exception_severity.medium', 'open'),
      ('${ids.exceptionWalledChangeRequest}', 'change_request', 'mon.deal_change_request', '${ids.changeRequestWalled}', 'CR-QE-01', 'Applied by 2024-09-30', 'Routed', 'exception_severity.medium', 'open');
  `);
  // The underwritten base cases (migration 0021). A case starts as a Draft, takes its plan points
  // and is then confirmed by a second person, here as in the product. The Draft on the walled
  // position was entered by the deal team member outside the wall (before the wall went up), so the
  // wall member is a second person and may confirm it.
  await handle.exec(`
    insert into mon.underwriting_case (id, investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic, gross_irr, revision_reason, source_note, entered_by, entered_at) values
      ('${ids.underwritingCaseOpen}', '${ids.investment1}', 1, 'equity', '2022-03-15', '2027-03-15', 12.5, 2.5, 0.2, null, 'Sponsor model, deal team shared drive', '${u.dealTeam}', '2022-04-01T09:00:00Z'),
      ('${ids.underwritingCaseWalled}', '${ids.investmentWalled}', 1, 'equity', '2023-06-30', '2028-06-30', 11, 2.2, 0.17, null, 'Sponsor model, deal team shared drive', '${u.wallMember}', '2023-07-10T09:00:00Z');
    insert into mon.underwriting_case_point (case_id, period_end, revenue_ltm, ebitda_ltm, net_debt) values
      ('${ids.underwritingCaseOpen}', '2022-03-15', 100000000, 24000000, 95000000),
      ('${ids.underwritingCaseOpen}', '2027-03-15', 160000000, 44000000, 60000000),
      ('${ids.underwritingCaseWalled}', '2023-06-30', 76000000, 15000000, 62000000),
      ('${ids.underwritingCaseWalled}', '2028-06-30', 120000000, 28000000, 40000000);
    update mon.underwriting_case set state = 'Confirmed', confirmed_by = '${u.approver}', confirmed_at = '2022-04-04T09:00:00Z' where id = '${ids.underwritingCaseOpen}';
    update mon.underwriting_case set state = 'Confirmed', confirmed_by = '${u.approver}', confirmed_at = '2023-07-12T09:00:00Z' where id = '${ids.underwritingCaseWalled}';
    insert into mon.underwriting_case (id, investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic, gross_irr, revision_reason, source_note, entered_by, entered_at) values
      ('${ids.underwritingCaseWalledDraft}', '${ids.investmentWalled}', 2, 'equity', '2024-06-30', '2029-06-30', 10.5, 2, 0.15, 'Re-underwritten after the first year', 'Sponsor model, deal team shared drive', '${u.dealTeam}', '2024-08-20T09:00:00Z');
    insert into mon.underwriting_case_point (id, case_id, period_end, revenue_ltm, ebitda_ltm, net_debt) values
      ('${ids.underwritingPointWalledDraftEntry}', '${ids.underwritingCaseWalledDraft}', '2024-06-30', 80000000, 16000000, 60000000),
      (gen_random_uuid(), '${ids.underwritingCaseWalledDraft}', '2029-06-30', 118000000, 27000000, 42000000);
  `);
  // The valuation suggestions (migration 0023), written as the product writes them: a suggestion
  // starts Open from an approved run of its own position, and the one that replaces it is written
  // after it is superseded, in the same transaction (the reference to the replacement is checked
  // at commit). The report run on the open investment was approved by the deal team and the
  // statement runs by operations; the system actor superseded the first suggestion.
  await handle.exec(`
    insert into doc.document (id, source_system, source_item_id, file_name, folder, title, doc_type, sponsor_id, sponsor_fund_id, investment_id, period_end, content_hash, size_bytes, page_count, received_at, review_status, classification_confidence) values
      ('${ids.documentOpenReportQ3}', 'local_folder', 'inbox/2024-09-30 Harborlight Fund IV - Quarterly financials - Saltmarsh Holdings.pdf',
        '2024-09-30 Harborlight Fund IV - Quarterly financials - Saltmarsh Holdings.pdf', 'inbox', 'Saltmarsh Holdings quarterly report Q3 2024',
        'doc_type.quarterly_financials', '${ids.sponsor}', '${ids.sponsorFund}', '${ids.investment1}', '2024-09-30', 'fixture-doc-hash-0005', 20480, 4, '2024-11-08T09:00:00Z', 'Classified', 0.97),
      ('${ids.documentOpenStatement}', 'local_folder', 'inbox/2024-09-30 Harborlight Fund IV - Capital account statement - Saltmarsh Holdings.pdf',
        '2024-09-30 Harborlight Fund IV - Capital account statement - Saltmarsh Holdings.pdf', 'inbox', 'Saltmarsh Holdings capital account statement Q3 2024',
        'doc_type.capital_account_statement', '${ids.sponsor}', '${ids.sponsorFund}', '${ids.investment1}', '2024-09-30', 'fixture-doc-hash-0006', 8192, 1, '2024-11-12T09:00:00Z', 'Classified', 0.97),
      ('${ids.documentWalledStatement}', 'local_folder', 'inbox/2024-09-30 Harborlight Fund IV - Capital account statement - Tidewater Diagnostics.pdf',
        '2024-09-30 Harborlight Fund IV - Capital account statement - Tidewater Diagnostics.pdf', 'inbox', 'Tidewater Diagnostics capital account statement Q3 2024',
        'doc_type.capital_account_statement', '${ids.sponsor}', '${ids.sponsorFund}', '${ids.investmentWalled}', '2024-09-30', 'fixture-doc-hash-0007', 8192, 1, '2024-11-12T09:05:00Z', 'Classified', 0.97);
    insert into doc.extraction_run (id, document_id, investment_id, period_end, schema_id, prompt_id, prompt_version, model_id, state, tokens_in, tokens_out, cost_usd, started_at, finished_at, requested_by, approved_by, approved_at) values
      ('${ids.extractionRunOpenReportQ3}', '${ids.documentOpenReportQ3}', '${ids.investment1}', '2024-09-30', 'quarterly_financials', 'quarterly_extraction', '1', 'mock', 'Succeeded', 1210, 305, 0.0082, '2024-11-09T10:00:00Z', '2024-11-09T10:00:05Z', '${u.operations}', '${u.dealTeam}', '2024-11-10T09:00:00Z'),
      ('${ids.extractionRunOpenStatement}', '${ids.documentOpenStatement}', '${ids.investment1}', '2024-09-30', 'capital_account_statement', 'capital_account_extraction', '1', 'mock', 'Succeeded', 600, 180, 0.0045, '2024-11-13T10:00:00Z', '2024-11-13T10:00:04Z', '${u.operations}', '${u.operations2}', '2024-11-14T09:00:00Z'),
      ('${ids.extractionRunWalledStatement}', '${ids.documentWalledStatement}', '${ids.investmentWalled}', '2024-09-30', 'capital_account_statement', 'capital_account_extraction', '1', 'mock', 'Succeeded', 610, 185, 0.0046, '2024-11-13T10:01:00Z', '2024-11-13T10:01:04Z', '${u.operations}', '${u.operations2}', '2024-11-14T09:05:00Z');
    begin;
    insert into mon.valuation_suggestion (id, investment_id, period_end, basis, method, suggested_value, workings, source_document_id, extraction_run_id, source_page, source_reviewer_ids, prompt_version, model_id, calc_version) values
      ('${ids.suggestionOpenReplaced}', '${ids.investment1}', '2024-09-30', 'sponsor_equity_value', 'valuation_method.report_indication', 46666666.67,
        '{"inputs": [{"key": "reference_mark", "value": "45000000.00", "periodEnd": "2024-06-30", "source": {"kind": "valuation", "id": "${ids.valuationLocked}", "page": null}, "edited": false}, {"key": "enterprise_value", "value": "370000000", "periodEnd": "2024-09-30", "source": {"kind": "document", "id": "${ids.documentOpenReportQ3}", "page": 2}, "edited": false}, {"key": "net_debt", "value": "90000000", "periodEnd": "2024-09-30", "source": {"kind": "document", "id": "${ids.documentOpenReportQ3}", "page": 2}, "edited": false}]}',
        '${ids.documentOpenReportQ3}', '${ids.extractionRunOpenReportQ3}', 2, '{${u.dealTeam}}', '1', 'mock', 'fixture');
    update mon.valuation_suggestion set state = 'Superseded', superseded_reason = 'better_source', superseded_by_id = '${ids.suggestionOpen}', decided_by = '${SYSTEM_USER_ID}', decided_at = '2024-11-14T09:00:01Z' where id = '${ids.suggestionOpenReplaced}';
    insert into mon.valuation_suggestion (id, investment_id, period_end, basis, method, suggested_value, workings, source_document_id, extraction_run_id, source_page, source_reviewer_ids, prompt_version, model_id, calc_version) values
      ('${ids.suggestionOpen}', '${ids.investment1}', '2024-09-30', 'capital_account_balance', 'valuation_method.sponsor_mark', 46500000,
        '{"inputs": [{"key": "ending_capital_balance", "value": "46500000", "periodEnd": "2024-09-30", "source": {"kind": "document", "id": "${ids.documentOpenStatement}", "page": 1}, "edited": false}]}',
        '${ids.documentOpenStatement}', '${ids.extractionRunOpenStatement}', 1, '{${u.operations2}}', '1', 'mock', 'fixture'),
      ('${ids.suggestionWalled}', '${ids.investmentWalled}', '2024-09-30', 'capital_account_balance', 'valuation_method.sponsor_mark', 31200000,
        '{"inputs": [{"key": "ending_capital_balance", "value": "31200000", "periodEnd": "2024-09-30", "source": {"kind": "document", "id": "${ids.documentWalledStatement}", "page": 1}, "edited": false}]}',
        '${ids.documentWalledStatement}', '${ids.extractionRunWalledStatement}', 1, '{${u.operations2}}', '1', 'mock', 'fixture');
    commit;
  `);
  // The position of a pooled commitment (migration 0025): a commitment of the vehicle to a credit
  // fund, carried as a fund position that is walled. The company stands for the fund, as the
  // product writes it. The notice and the cash flow name the commitment and no investment, so
  // they are read through the commitment and follow the wall of its position.
  await handle.exec(`
    insert into core.sponsor_fund (id, sponsor_id, name, canonical_name, vintage, strategy) values
      ('${ids.sponsorFundCredit}', '${ids.sponsor}', 'Harborlight Credit Fund II', 'harborlight credit fund ii', 2024, 'strategy.credit');
    insert into core.portfolio_company (id, name, canonical_name, description) values
      ('${ids.companyFundStandIn}', 'Harborlight Credit Fund II', 'harborlight credit fund ii', 'Stands for the fund in a fund commitment.');
    insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values
      ('${ids.investmentFundWalled}', 'INV-0003', '${ids.vehicle}', '${ids.companyFundStandIn}', '${ids.sponsorFundCredit}', '${ids.sponsor}', 'deal_type.primary_fund', '2024-03-28');
    insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'investment', '${ids.investmentFundWalled}');
    insert into core.commitment (id, vehicle_id, sponsor_fund_id, client_id, amount, commitment_date, position_id) values
      ('${ids.commitmentFundWalled}', '${ids.vehicle}', '${ids.sponsorFundCredit}', null, 12000000, '2024-03-28', '${ids.investmentFundWalled}');
    insert into mon.capital_notice (id, notice_type, vehicle_id, investment_id, commitment_id, issue_date, due_date, amount) values
      ('${ids.capitalNoticeFundWalled}', 'notice_type.capital_call', '${ids.vehicle}', null, '${ids.commitmentFundWalled}', '2024-09-10', '2024-09-24', 1200000);
    insert into mon.cash_flow (id, investment_id, commitment_id, flow_date, flow_type, amount, status) values
      ('${ids.cashFlowFundWalled}', null, '${ids.commitmentFundWalled}', '2024-04-15', 'flow_type.contribution', -1800000, 'record_status.approved');
  `);
  // Contacts and interactions (docs/04 M6): a sponsor behind the wall beside the open one, a
  // contact and an interaction at each, each interaction with its contact and its capturer as
  // attendees. The deal team and the wall member have opted in.
  await handle.exec(`
    insert into core.sponsor (id, name, canonical_name, tier) values ('${ids.sponsorWalled}', 'Kestrel Point Partners', 'kestrel point partners', 'sponsor_tier.new');
    insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'sponsor', '${ids.sponsorWalled}');
    insert into rel.contact (id, sponsor_id, full_name, email, title) values
      ('${ids.contactOpen}', '${ids.sponsor}', 'Marta Lindqvist', 'marta.lindqvist@harborlight.example', 'Partner'),
      ('${ids.contactWalled}', '${ids.sponsorWalled}', 'Tomas Okafor', 'tomas.okafor@kestrelpoint.example', 'Principal');
    insert into rel.capture_optin (user_id, scopes, opted_in_at) values
      ('${u.dealTeam}', '{mail}', '2024-08-01T09:00:00Z'),
      ('${u.wallMember}', '{mail}', '2024-08-01T09:00:00Z');
    insert into rel.interaction (id, sponsor_id, type, occurred_at, subject_hash, ai_summary, captured_by, source_message_id, prompt_id, prompt_version, model_id) values
      ('${ids.interactionOpen}', '${ids.sponsor}', 'email', '2024-09-03T14:00:00Z', repeat('a', 64), 'The sponsor confirmed the date of the annual meeting.', '${u.dealTeam}', 'fixture-message-open', 'interaction_summary', '1', 'mock'),
      ('${ids.interactionWalled}', '${ids.sponsorWalled}', 'email', '2024-09-04T10:00:00Z', repeat('b', 64), 'The sponsor asked for a call on the new fund.', '${u.wallMember}', 'fixture-message-walled', 'interaction_summary', '1', 'mock');
    insert into rel.interaction_attendee (interaction_id, sponsor_id, contact_id, user_id) values
      ('${ids.interactionOpen}', '${ids.sponsor}', '${ids.contactOpen}', null),
      ('${ids.interactionOpen}', '${ids.sponsor}', null, '${u.dealTeam}'),
      ('${ids.interactionWalled}', '${ids.sponsorWalled}', '${ids.contactWalled}', null),
      ('${ids.interactionWalled}', '${ids.sponsorWalled}', null, '${u.wallMember}');
  `);
  // The papers of a deal and what is written down by hand (migration 0064).
  await handle.exec(`
    insert into doc.document (id, source_system, source_item_id, file_name, folder, title, doc_type, sponsor_id, opportunity_id, content_hash, size_bytes, received_at, review_status) values
      ('${ids.documentDealOpen}', 'local_folder', 'uploads/fixture-doc-hash-0008.docx', 'Project Saltmarsh II investment memo.docx', 'uploads', 'Project Saltmarsh II investment memo',
        'doc_type.other', '${ids.sponsor}', '${ids.opportunityOpen}', 'fixture-doc-hash-0008', 40960, '2024-09-10T09:00:00Z', 'Classified'),
      ('${ids.documentDealWalled}', 'local_folder', 'uploads/fixture-doc-hash-0009.docx', 'Project Tidewater II investment memo.docx', 'uploads', 'Project Tidewater II investment memo',
        'doc_type.other', '${ids.sponsor}', '${ids.opportunityWalled}', 'fixture-doc-hash-0009', 40960, '2024-09-11T09:00:00Z', 'Classified');
    insert into rel.interaction (id, sponsor_id, opportunity_id, type, occurred_at, note, captured_by) values
      ('${ids.noteDealOpen}', '${ids.sponsor}', '${ids.opportunityOpen}', 'call', '2024-09-12T12:00:00Z', 'The sponsor expects to sign in October.', '${u.dealTeam}'),
      ('${ids.noteDealWalled}', '${ids.sponsor}', '${ids.opportunityWalled}', 'call', '2024-09-13T12:00:00Z', 'The seller asked for a shorter exclusivity.', '${u.wallMember}');
    insert into rel.interaction_attendee (interaction_id, sponsor_id, contact_id) values
      ('${ids.noteDealOpen}', '${ids.sponsor}', '${ids.contactOpen}'),
      ('${ids.noteDealWalled}', '${ids.sponsor}', '${ids.contactOpen}');
    insert into ops.task (id, regarding_entity, regarding_id, title, owner_id, due_date) values
      ('${ids.nextStepOpen}', 'rel.interaction', '${ids.noteDealOpen}', 'Ask for the draft agreement', '${u.dealTeam}', '2024-09-20'),
      ('${ids.nextStepWalled}', 'rel.interaction', '${ids.noteDealWalled}', 'Answer the seller', '${u.wallMember}', '2024-09-20');
  `);
  // The disclosure library (migration 0034): the reference version of basis_gross ends on 30
  // June 2024 and a version 2 written by investor relations and approved by the approver takes
  // effect the next day; investor relations have written a Draft of version 2 of classification.
  await handle.exec(`
    update rpt.disclosure set state = 'Retired', effective_to = '2024-06-30' where code = 'basis_gross' and version = 1;
    insert into rpt.disclosure (id, code, version, text, effective_from, applies_to, state, written_by, approved_by, approved_at) values
      ('${ids.disclosureBasisGrossV2}', 'basis_gross', 2, 'These figures are gross of management fees and carried interest.', '2024-07-01', '{"reports": ["package"], "bases": ["gross"], "formats": ["xlsx", "docx", "pptx"]}', 'Approved', '${u.investorRelationsA}', '${u.approver}', '2024-06-20T10:00:00Z'),
      ('${ids.disclosureClassificationDraft}', 'classification', 2, 'Highly Confidential: client data, prepared only for the client named in this package.', '2024-07-01', '${PACKAGE_NOTE_SCOPE}', 'Draft', '${u.investorRelationsA}', null, null);
  `);
  // Report overrides (migration 0036): investor relations (A) set the realization of the open
  // position on the package of client Alpha that failed QA to full, withdrew it with a reason,
  // and set it again to partial, a new row that is live.
  await handle.exec(`
    insert into rpt.override (id, package_id, element_id, value, reason, set_by, set_at) values
      ('${ids.overrideWithdrawnA}', '${ids.packageA}', 'realization:INV-0001', 'full', 'The sponsor signed the sale of the company after the quarter end.', '${u.investorRelationsA}', '2024-08-12T09:00:00Z');
    update rpt.override set withdrawn_by = '${u.investorRelationsA}', withdrawn_at = '2024-08-12T10:00:00Z', withdraw_reason = 'The sale still waits for the regulator.' where id = '${ids.overrideWithdrawnA}';
    insert into rpt.override (id, package_id, element_id, value, reason, set_by, set_at) values
      ('${ids.overrideLiveA}', '${ids.packageA}', 'realization:INV-0001', 'partial', 'The sponsor sold part of the holding in the quarter.', '${u.investorRelationsA}', '2024-08-12T10:05:00Z');
  `);
  // The approved statistics register (migration 0037): an Approved, a Proposed and a Withdrawn
  // statistic, each proposed by investor relations.
  await handle.exec(`
    insert into rpt.approved_statistic (id, name, query_code, value, unit, as_of, expires_at, state, proposed_by, proposed_at, approver_id, approved_at, withdrawn_by, withdrawn_at, withdraw_reason) values
      ('${ids.statisticApproved}', 'co_investments_completed', 'co_investments_completed_v1', 1, 'count', '2024-03-31', '2030-03-31', 'Approved', '${u.investorRelationsA}', '2024-04-10T12:00:00Z', '${u.approver}', '2024-04-11T15:00:00Z', null, null, null),
      ('${ids.statisticProposed}', 'co_investments_completed', 'co_investments_completed_v1', 1, 'count', '2024-06-30', '2030-06-30', 'Proposed', '${u.investorRelationsA}', '2024-07-10T12:00:00Z', null, null, null, null, null),
      ('${ids.statisticWithdrawn}', 'co_investments_completed', 'co_investments_completed_v1', 1, 'count', '2023-12-31', '2024-12-31', 'Withdrawn', '${u.investorRelationsA}', '2024-01-10T12:00:00Z', null, null, '${u.approver}', '2024-01-12T09:00:00Z', 'The expiry was set a year too short.');
  `);
  // The distribution log (migration 0038): each package keeps its file while Approved, as the
  // approval's system step keeps it, and is then released; the first was approved twice, so the
  // file of its first approval stays as a record nobody is served. Investor relations recorded
  // the sending of the first, and operations that of the second.
  const r = FIXTURE_RELEASE;
  await handle.exec(`
    insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, reviewer_id, approved_at, content_hash, content) values
      ('${ids.packageReleasedA}', '${ids.clientA}', '2023-03-31', '2023-05-05', 'gross', 'final', 'Approved', '${u.investorRelationsA}', '${u.approver}', '${r.firstApprovedAt}', '${FIXTURE_FILE.contentHash}', '{"lines": [{"ref": "INV-0001"}]}'),
      ('${ids.packageReleasedWalledA}', '${ids.clientA}', '2022-12-31', '2023-05-05', 'gross', 'final', 'Approved', '${u.wallMember}', '${u.approver}', '${r.approvedAt}', '${FIXTURE_FILE.contentHash}', '{"lines": [{"ref": "INV-0001"}, {"ref": "INV-0002"}]}');
    insert into rpt.report_file (id, package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values
      ('${ids.reportFileReleasedSentBackA}', '${ids.packageReleasedA}', ${fixtureFileValues('2023-q1-gross-v1.xlsx', { lockedAt: r.firstApprovedAt })});
    update rpt.package set approved_at = '${r.approvedAt}' where id = '${ids.packageReleasedA}';
    insert into rpt.report_file (id, package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values
      ('${ids.reportFileReleasedA}', '${ids.packageReleasedA}', ${fixtureFileValues('2023-q1-gross-v1.xlsx', { lockedAt: r.approvedAt })}),
      ('${ids.reportFileReleasedWalledA}', '${ids.packageReleasedWalledA}', ${fixtureFileValues('2022-q4-gross-v1.xlsx', { lockedAt: r.approvedAt })});
    update rpt.package set state = 'Released', released_at = '${r.releasedAt}', released_by = '${u.investorRelationsA}'
      where id in ('${ids.packageReleasedA}', '${ids.packageReleasedWalledA}');
    insert into rpt.distribution_log (id, package_id, file_id, version, file_sha256, recipient, sent_on, note, recorded_by, recorded_at) values
      ('${ids.distributionReleasedA}', '${ids.packageReleasedA}', '${ids.reportFileReleasedA}', 1, '${FIXTURE_FILE.sha256}', 'Avery Lindqvist', '2023-05-15', 'Sent with the cover letter.', '${u.investorRelationsA}', '2023-05-15T16:00:00Z'),
      ('${ids.distributionReleasedWalledA}', '${ids.packageReleasedWalledA}', '${ids.reportFileReleasedWalledA}', 1, '${FIXTURE_FILE.sha256}', 'Rowan Castellanos', '2023-05-16', null, '${u.operations}', '2023-05-16T16:00:00Z');
  `);
  // The wall on a sponsor (migration 0044): a position of the sponsor behind the wall, on no wall
  // of its own, with the package and the weekly issue that hold it. The issue is one made after
  // migration 0039: it keeps no count of the positions on record.
  await handle.exec(`
    insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values
      ('${ids.investmentSponsorWalled}', 'INV-0004', '${ids.vehicle}', '${ids.company1}', null, '${ids.sponsorWalled}', 'deal_type.co_invest_equity', '2024-07-15');
    insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, content) values
      ('${ids.packageSponsorWalledA}', '${ids.clientA}', '2024-09-30', '2024-11-08', 'gross', 'final', 'QAPassed', '${u.wallMember}', '{"lines": [{"ref": "INV-0001"}, {"ref": "INV-0004"}]}');
    insert into rpt.weekly_issue (id, as_of, period_end, version, content, content_hash, positions_held, positions_on_record, issued_by, issued_at) values
      ('${ids.weeklyIssueSponsorPosition}', '${FIXTURE_ISSUE.sponsorPositionAsOf}', '${FIXTURE_ISSUE.periodEnd}', 1, '${fixturePipelineContent(['INV-0001', 'INV-0004'], [], undefined, { asOf: FIXTURE_ISSUE.sponsorPositionAsOf }, null)}', '${FIXTURE_ISSUE.contentHash}', 2, null, '${u.operations2}', '${FIXTURE_ISSUE.sponsorPositionIssuedAt}');
  `);
  // An override's element in the change log (migration 0044): the wall member prepared the
  // package, set the realization of the walled position, and generated again after the position
  // left the quarter. The lines hold the open position alone; the change log, the override and
  // the finding of the second run still name the walled one.
  await handle.exec(`
    insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, content, change_log) values
      ('${ids.packageOverrideDroppedA}', '${ids.clientA}', '2024-12-31', '2025-02-07', 'gross', 'final', 'QAFailed', '${u.wallMember}', '{"lines": [{"ref": "INV-0001"}]}',
        '[{"at": "2025-02-07T09:00:00Z", "by": "${u.wallMember}", "runNo": 1, "lines": 2, "findings": 2, "failed": 0}, {"at": "2025-02-07T09:05:00Z", "by": "${u.wallMember}", "override": "set", "elementId": "realization:INV-0002", "value": "full"}, {"at": "2025-02-07T09:10:00Z", "by": "${u.wallMember}", "runNo": 2, "lines": 1, "findings": 2, "failed": 1}]');
    insert into rpt.override (id, package_id, element_id, value, reason, set_by, set_at) values
      ('${ids.overrideDroppedWalledA}', '${ids.packageOverrideDroppedA}', 'realization:INV-0002', 'full', 'The sponsor signed the sale of the company in the quarter.', '${u.wallMember}', '2025-02-07T09:05:00Z');
    insert into rpt.qa_result (id, package_id, run_no, rule, entity_ref, expected, actual, passed, detail) values
      ('${ids.qaResultOverrideDroppedA}', '${ids.packageOverrideDroppedA}', 2, 'QA-OVR-01', 'INV-0002', null, null, false, 'The realization of INV-0002 Tidewater Diagnostics is overridden, and this generation does not hold the position.');
  `);
  // What others state about a position, and the other names of a vehicle, a sponsor and a client
  // (migration 0055).
  await handle.exec(`
    insert into mon.position_statement (id, investment_id, as_of, source_kind, cost, paid_in, distributions, value, status, source_locator, approved_by, approved_at) values
      ('${ids.statementOpenReplaced}', '${ids.investment1}', '2024-06-30', 'schedule', 30000000, 30000000, 5000000, 44000000, 'record_status.approved', 'Holdings row 2', '${u.operations}', '2024-07-20T09:00:00Z');
    update mon.position_statement set status = 'record_status.superseded' where id = '${ids.statementOpenReplaced}';
    insert into mon.position_statement (id, investment_id, as_of, source_kind, cost, paid_in, distributions, value, status, source_locator, approved_by, approved_at) values
      ('${ids.statementOpen}', '${ids.investment1}', '2024-06-30', 'schedule', 30000000, 30000000, 5000000, 45000000, 'record_status.approved', 'Holdings row 2', '${u.operations}', '2024-08-01T09:00:00Z'),
      ('${ids.statementWalled}', '${ids.investmentWalled}', '2024-06-30', 'schedule', 20000000, 20000000, 0, 30000000, 'record_status.approved', 'Holdings row 3', '${u.operations}', '2024-08-01T09:00:00Z');
    insert into mon.position_statement (id, commitment_id, as_of, period_start, source_kind, committed, paid_in, value, status, approved_by, approved_at) values
      ('${ids.statementFundWalled}', '${ids.commitmentFundWalled}', '2024-06-30', '2024-04-01', 'capital_account', 12000000, 1800000, 1750000, 'record_status.approved', '${u.operations}', '2024-08-01T09:00:00Z'),
      ('${ids.statementSmaB}', '${ids.commitmentSmaB}', '2024-06-30', '2024-04-01', 'capital_account', 5000000, 3200000, 3600000, 'record_status.approved', '${u.operations}', '2024-08-01T09:00:00Z');
    insert into core.record_alias (id, vehicle_id, sponsor_id, client_id, alias) values
      ('${ids.aliasVehicle}', '${ids.vehicle}', null, null, 'Beach CIF I'),
      ('${ids.aliasSponsor}', null, '${ids.sponsor}', null, 'Harborlight'),
      ('${ids.aliasSponsorWalled}', null, '${ids.sponsorWalled}', null, 'Kestrel Point'),
      ('${ids.aliasClientA}', null, null, '${ids.clientA}', 'Alpha Pension'),
      ('${ids.aliasClientB}', null, null, '${ids.clientB}', 'Beta Pension');
  `);
  // What funds hold at a date, and a fund of the sponsor behind the wall (migration 0057).
  await handle.exec(`
    insert into core.sponsor_fund (id, sponsor_id, name, canonical_name, vintage) values
      ('${ids.sponsorFundWalled}', '${ids.sponsorWalled}', 'Kestrel Point Fund II', 'kestrel point fund ii', 2023);
    insert into mon.fund_holding_value (id, sponsor_fund_id, portfolio_company_id, as_of, cost, value, ownership, status, source_locator, approved_by, approved_at) values
      ('${ids.fundHoldingValueReplaced}', '${ids.sponsorFund}', '${ids.company1}', '2024-06-30', 60000000, 88000000, 0.62, 'record_status.approved', 'Fund holdings row 2', '${u.operations}', '2024-07-20T09:00:00Z');
    update mon.fund_holding_value set status = 'record_status.superseded' where id = '${ids.fundHoldingValueReplaced}';
    insert into mon.fund_holding_value (id, sponsor_fund_id, portfolio_company_id, as_of, cost, value, ownership, status, source_locator, approved_by, approved_at) values
      ('${ids.fundHoldingValueOpen}', '${ids.sponsorFund}', '${ids.company1}', '2024-06-30', 60000000, 90000000, 0.62, 'record_status.approved', 'Fund holdings row 2', '${u.operations}', '2024-08-01T09:00:00Z'),
      ('${ids.fundHoldingValueWalled}', '${ids.sponsorFundWalled}', '${ids.company2}', '2024-06-30', 40000000, 52000000, 0.55, 'record_status.approved', 'Fund holdings row 3', '${u.operations}', '2024-08-01T09:00:00Z');
  `);
  // What a euro and a pound were in US dollars on a day (migration 0101), one of them corrected.
  await handle.exec(`
    insert into core.exchange_rate (id, rate_date, currency, dollars, note, status, source_locator, approved_by, approved_at) values
      ('${ids.exchangeRateReplaced}', '2024-06-28', 'EUR', 1.70, 'Custodian', 'record_status.approved', 'Exchange rates row 2', '${u.operations}', '2024-07-20T09:00:00Z');
    update core.exchange_rate set status = 'record_status.superseded' where id = '${ids.exchangeRateReplaced}';
    insert into core.exchange_rate (id, rate_date, currency, dollars, note, status, source_locator, approved_by, approved_at) values
      ('${ids.exchangeRateOpen}', '2024-06-28', 'EUR', 1.07, 'Custodian', 'record_status.approved', 'Exchange rates row 2', '${u.operations}', '2024-08-01T09:00:00Z'),
      ('${ids.exchangeRateOther}', '2024-06-28', 'GBP', 1.26, null, 'record_status.approved', 'Exchange rates row 3', '${u.operations}', '2024-08-01T09:00:00Z');
  `);
  // A person and a record of the clients Alpha and Beta, and an answer (migration 0102).
  await handle.exec(`
    insert into rel.client_person (id, client_id, full_name, email) values
      ('${ids.clientPersonA}', '${ids.clientA}', 'Jordan Example', 'jordan@alpha.example'),
      ('${ids.clientPersonB}', '${ids.clientB}', 'Sam Example', null);
    insert into rel.client_record (id, client_id, kind, type_code, subject, on_date, status_code) values
      ('${ids.clientRecordA}', '${ids.clientA}', 'meeting', 'client_contact_kind.meeting', 'Went through the second quarter', '2024-09-16', null),
      ('${ids.clientRecordB}', '${ids.clientB}', 'request', null, 'Our answers to their questionnaire', '2024-10-01', 'client_request_status.open');
    insert into rel.client_answer (id, question, answer, topic) values
      ('${ids.clientAnswer}', 'Who values the positions?', 'The valuation committee, each quarter.', 'client_answer_topic.investment_process');
  `);
  // What the vehicle plans to commit in 2025 (migration 0059).
  await handle.exec(`
    insert into mon.pacing_plan (id, vehicle_id, year, target_commitments, status, source_locator, approved_by, approved_at) values
      ('${ids.pacingPlanReplaced}', '${ids.vehicle}', 2025, 40000000, 'record_status.approved', 'Commitment plan row 2', '${u.operations}', '2024-07-20T09:00:00Z');
    update mon.pacing_plan set status = 'record_status.superseded' where id = '${ids.pacingPlanReplaced}';
    insert into mon.pacing_plan (id, vehicle_id, year, target_commitments, status, source_locator, approved_by, approved_at) values
      ('${ids.pacingPlanOpen}', '${ids.vehicle}', 2025, 50000000, 'record_status.approved', 'Commitment plan row 2', '${u.operations}', '2024-08-01T09:00:00Z');
  `);
  // Securities held in a company (migration 0060): the walled follow-on in the company of the
  // open position, then one securities form file per position, each record written as promotion
  // writes it (slice S11): a class and its first version from the same staged row, a correction
  // by superseding the Current version and adding the next in one transaction (the deferred
  // check reads that at the commit), and a right of the class. The deal team entered
  // the open records and operations approved them (the correction was changed by a second person
  // in operations, who did not approve it, SEC-5.6); the wall member entered the walled one and
  // the approver approved it. A right is a record of its class, from a staged row of its own.
  const sec = FIXTURE_SECURITIES;
  const openRow = securitiesPayload(ids.investment1, 'INV-0001');
  const walledRow = securitiesPayload(ids.investmentSharedWalled, 'INV-0005');
  const preferredColumns =
    'investment_id, portfolio_company_id, effective_from, name_in_documents, votes_as_converted, par_value, original_issue_price, seniority_rank, preference_multiple, preference_base, participation, dividend_rate, dividend_cumulative, dividend_form, compounding, day_count, accrual_start_date, first_compounding_date, accrued_in_preference, convertible, conversion_price, conversion_numerator, accrued_on_conversion, conversion_price_places, anti_dilution, anti_dilution_counts_preferred, anti_dilution_counts_options, anti_dilution_counts_pool, anti_dilution_counts_warrants, source_note';
  const preferredTerms = (investmentId: string, conversionPrice: number): string =>
    `'${investmentId}', '${ids.company1}', '${sec.openEffective}', 'Series A Convertible Preferred Stock', true, 0.0001, 10, 1, 1, 'preference_base.issue_price', 'participation.none', 0.08, true, 'dividend_form.pik_accrete', 'compounding.annual', 'day_count.actual_365', '${sec.openEffective}', '2023-03-15', true, true, ${conversionPrice}, 'conversion_numerator.issue_price', 'accrued_on_conversion.forfeited', 4, 'anti_dilution.weighted_average', true, true, false, false, '${sec.sourceNote}'`;
  await handle.exec(`
    begin;
    insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values
      ('${ids.investmentSharedWalled}', 'INV-0005', '${ids.vehicle}', '${ids.company1}', '${ids.sponsorFund}', '${ids.sponsor}', 'deal_type.co_invest_equity', '${sec.walledEntry}');
    insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'investment', '${ids.investmentSharedWalled}');
    insert into stg.intake_file (id, source, file_name, content_hash, received_by, received_at, row_count, status) values
      ('${ids.securitiesFileOpen}', 'securities_form', 'Securities form entry 2024-04-15', 'fixture-securities-hash-0001', '${u.dealTeam}', '2024-04-15T09:00:00Z', 12, 'validated'),
      ('${ids.securitiesFileWalled}', 'securities_form', 'Securities form entry 2024-08-01', 'fixture-securities-hash-0002', '${u.wallMember}', '2024-08-01T09:00:00Z', 7, 'validated'),
      ('${ids.securitiesFileRefused}', 'securities_form', 'Securities form entry 2024-08-02', 'fixture-securities-hash-0003', '${u.wallMember}', '2024-08-02T09:00:00Z', 0, 'new');
    insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload, status, reviewer_id, decided_at, promoted_at) values
      ('${ids.securitiesRowPreferred}', '${ids.securitiesFileOpen}', 1, 'INV-0001|series a preferred|${sec.openEffective}', 'security_class_version', '${openRow}', 'promoted', '${u.operations}', '2024-04-16T10:00:00Z', '2024-04-16T10:00:01Z'),
      ('${ids.securitiesRowCommon}', '${ids.securitiesFileOpen}', 2, 'INV-0001|common|${sec.openEffective}', 'security_class_version', '${openRow}', 'promoted', '${u.operations2}', '2024-04-16T10:05:00Z', '2024-04-16T10:05:01Z'),
      ('${ids.securitiesRowPreferredRevision}', '${ids.securitiesFileOpen}', 3, 'INV-0001|series a preferred|${sec.openEffective}|2', 'security_class_version', '${openRow}', 'promoted', '${u.operations}', '2024-04-18T10:00:00Z', '2024-04-18T10:00:01Z'),
      ('${ids.securitiesRowSpare}', '${ids.securitiesFileOpen}', 4, 'INV-0001|series b preferred|2024-04-01', 'security_class_version', '${openRow}', 'approved', '${u.operations}', '2024-04-18T11:00:00Z', null),
      ('${ids.securitiesRowWalledPreferred}', '${ids.securitiesFileWalled}', 1, 'INV-0005|series a preferred|${sec.openEffective}', 'security_class_version', '${walledRow}', 'promoted', '${u.approver}', '2024-08-02T10:00:00Z', '2024-08-02T10:00:01Z'),
      ('${ids.securitiesRowWalledSpare}', '${ids.securitiesFileWalled}', 2, 'INV-0005|common|${sec.openEffective}', 'security_class_version', '${walledRow}', 'approved', '${u.approver}', '2024-08-02T10:05:00Z', null),
      ('${ids.securitiesRowTable}', '${ids.securitiesFileOpen}', 5, 'INV-0001|capital table|${sec.openTableDate}', 'capital_table', '${openRow}', 'promoted', '${u.operations}', '2024-04-20T10:00:00Z', '2024-04-20T10:00:01Z'),
      ('${ids.securitiesRowTableRevision}', '${ids.securitiesFileOpen}', 6, 'INV-0001|capital table|${sec.openTableDate}|2', 'capital_table', '${openRow}', 'promoted', '${u.operations}', '2024-04-22T10:00:00Z', '2024-04-22T10:00:01Z'),
      ('${ids.securitiesRowIssue}', '${ids.securitiesFileOpen}', 7, 'INV-0001|issuance|common|2024-02-01|1', 'capital_event', '${openRow}', 'promoted', '${u.operations2}', '2024-04-20T10:05:00Z', '2024-04-20T10:05:01Z'),
      ('${ids.securitiesRowAdjustment}', '${ids.securitiesFileOpen}', 8, 'INV-0001|anti_dilution_adjustment|series a preferred|2024-02-01|2', 'capital_event', '${openRow}', 'promoted', '${u.operations2}', '2024-04-20T10:10:00Z', '2024-04-20T10:10:01Z'),
      ('${ids.securitiesRowWalledTable}', '${ids.securitiesFileWalled}', 3, 'INV-0005|capital table|${sec.walledTableDate}', 'capital_table', '${walledRow}', 'promoted', '${u.approver}', '2024-08-02T10:10:00Z', '2024-08-02T10:10:01Z'),
      ('${ids.securitiesRowWalledIssue}', '${ids.securitiesFileWalled}', 4, 'INV-0005|issuance|series a preferred|${sec.walledEntry}', 'capital_event', '${walledRow}', 'promoted', '${u.approver}', '2024-08-02T10:15:00Z', '2024-08-02T10:15:01Z'),
      ('${ids.securitiesRowMovement}', '${ids.securitiesFileOpen}', 9, 'INV-0001|series a preferred|${sec.openEffective}|purchase|20000', 'holding_movement', '${openRow}', 'promoted', '${u.operations}', '2024-04-24T10:00:00Z', '2024-04-24T10:00:01Z'),
      ('${ids.securitiesRowMovementRevision}', '${ids.securitiesFileOpen}', 10, 'INV-0001|series a preferred|${sec.openEffective}|purchase|200000', 'holding_movement', '${openRow}', 'promoted', '${u.operations}', '2024-04-26T10:00:00Z', '2024-04-26T10:00:01Z'),
      ('${ids.securitiesRowVehicleInterest}', '${ids.securitiesFileOpen}', 11, 'INV-0001|share of the vehicle|${sec.openEffective}', 'vehicle_interest', '${openRow}', 'promoted', '${u.operations2}', '2024-04-24T10:05:00Z', '2024-04-24T10:05:01Z'),
      ('${ids.securitiesRowWalledMovement}', '${ids.securitiesFileWalled}', 5, 'INV-0005|series a preferred|${sec.walledEntry}|purchase|50000', 'holding_movement', '${walledRow}', 'promoted', '${u.approver}', '2024-08-02T10:20:00Z', '2024-08-02T10:20:01Z'),
      ('${ids.securitiesRowWalledVehicleInterest}', '${ids.securitiesFileWalled}', 6, 'INV-0005|share of the vehicle|${sec.walledEntry}', 'vehicle_interest', '${walledRow}', 'promoted', '${u.approver}', '2024-08-02T10:25:00Z', '2024-08-02T10:25:01Z'),
      ('${ids.securitiesRowRight}', '${ids.securitiesFileOpen}', 12, 'INV-0001|series a preferred|information', 'security_right', '${openRow}', 'promoted', '${u.operations}', '2024-04-18T10:05:00Z', '2024-04-18T10:05:01Z'),
      ('${ids.securitiesRowWalledRight}', '${ids.securitiesFileWalled}', 7, 'INV-0005|series a preferred|protective provision', 'security_right', '${walledRow}', 'promoted', '${u.approver}', '2024-08-02T10:05:00Z', '2024-08-02T10:05:01Z');
    insert into mon.security_class (id, investment_id, portfolio_company_id, short_name, security_type, intake_row_id) values
      ('${ids.classPreferred}', '${ids.investment1}', '${ids.company1}', 'Series A Preferred', 'security_type.preferred', '${ids.securitiesRowPreferred}'),
      ('${ids.classCommon}', '${ids.investment1}', '${ids.company1}', 'Common', 'security_type.common', '${ids.securitiesRowCommon}'),
      ('${ids.classWalledPreferred}', '${ids.investmentSharedWalled}', '${ids.company1}', 'Series A Preferred', 'security_type.preferred', '${ids.securitiesRowWalledPreferred}');
    insert into mon.security_class_version (id, class_id, version, ${preferredColumns}, intake_row_id, entered_by, changed_by, approved_by, approved_at) values
      ('${ids.versionPreferredV1}', '${ids.classPreferred}', 1, ${preferredTerms(ids.investment1, 11)}, '${ids.securitiesRowPreferred}', '${u.dealTeam}', '{}', '${u.operations}', '2024-04-16T10:00:00Z');
    insert into mon.security_class_version (id, class_id, version, investment_id, portfolio_company_id, effective_from, name_in_documents, votes_per_share, par_value, seniority_rank, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at) values
      ('${ids.versionCommon}', '${ids.classCommon}', 1, '${ids.investment1}', '${ids.company1}', '${sec.openEffective}', 'Common Stock', 1, 0.0001, 2, '${sec.sourceNote}', '${ids.securitiesRowCommon}', '${u.dealTeam}', '{}', '${u.operations2}', '2024-04-16T10:05:00Z');
    update mon.security_class_version set state = 'Superseded' where id = '${ids.versionPreferredV1}';
    insert into mon.security_class_version (id, class_id, version, revision_reason, ${preferredColumns}, intake_row_id, entered_by, changed_by, approved_by, approved_at) values
      ('${ids.versionPreferredV2}', '${ids.classPreferred}', 2, 'The conversion price was read from the wrong line; it is 10.00.', ${preferredTerms(ids.investment1, 10)}, '${ids.securitiesRowPreferredRevision}', '${u.dealTeam}', '{${u.operations2}}', '${u.operations}', '2024-04-18T10:00:00Z');
    insert into mon.security_class_version (id, class_id, version, ${preferredColumns}, intake_row_id, entered_by, changed_by, approved_by, approved_at) values
      ('${ids.versionWalledPreferred}', '${ids.classWalledPreferred}', 1, ${preferredTerms(ids.investmentSharedWalled, 10)}, '${ids.securitiesRowWalledPreferred}', '${u.wallMember}', '{}', '${u.approver}', '2024-08-02T10:00:00Z');
    insert into mon.security_right (id, record_key, version, investment_id, portfolio_company_id, security_class_id, right_type, summary, affects_waterfall, source_note, intake_row_id, entered_by, approved_by, approved_at) values
      ('${ids.rightPreferred}', '${ids.rightPreferred}', 1, '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', 'right_type.information', 'Receives the quarterly accounts within 45 days of each quarter end.', false, '${sec.sourceNote}', '${ids.securitiesRowRight}', '${u.dealTeam}', '${u.operations}', '2024-04-18T10:05:00Z'),
      ('${ids.rightWalledPreferred}', '${ids.rightWalledPreferred}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '${ids.classWalledPreferred}', 'right_type.protective_provision', 'The consent of the class is needed to issue any class that ranks ahead of it.', false, '${sec.sourceNote}', '${ids.securitiesRowWalledRight}', '${u.wallMember}', '${u.approver}', '2024-08-02T10:05:00Z');
    commit;
  `);
  // Capitalization tables and capital events (migration 0061), written as promotion writes them
  // (slice S11): a first version is its own record key; a table's lines go in with it while it is
  // Current; the correction supersedes the Current table and adds version 2, with its own line,
  // in one transaction. The open table records the preferred class with its four holder groups,
  // its correction adds the option pool and two of the groups; the walled table gives no group.
  // An issuance of common below the preferred's conversion price comes first on its date and the
  // adjustment it set off second, naming it. The roll-forward opens a data exception about a
  // table that does not tie (rule 15.5): one about each position's Current table.
  const tableColumns =
    'id, record_key, version, revision_reason, investment_id, portfolio_company_id, as_of_date, is_complete, reserved_unissued_options, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at';
  const lineColumns =
    'id, capital_table_id, investment_id, portfolio_company_id, security_class_id, outstanding, held_by_sponsor, held_by_management, held_by_co_investors, held_by_others';
  const eventColumns =
    'id, record_key, version, investment_id, portfolio_company_id, event_date, sequence, event_kind, security_class_id, shares, price_per_share, new_conversion_price, triggering_event_key, source_note, intake_row_id, entered_by, approved_by, approved_at';
  await handle.exec(`
    begin;
    insert into mon.capital_table (${tableColumns}) values
      ('${ids.capitalTableOpenV1}', '${ids.capitalTableOpenV1}', 1, null, '${ids.investment1}', '${ids.company1}', '${sec.openTableDate}', false, null, '${sec.sourceNote}', '${ids.securitiesRowTable}', '${u.dealTeam}', '{}', '${u.operations}', '2024-04-20T10:00:00Z'),
      ('${ids.capitalTableWalled}', '${ids.capitalTableWalled}', 1, null, '${ids.investmentSharedWalled}', '${ids.company1}', '${sec.walledTableDate}', false, null, '${sec.sourceNote}', '${ids.securitiesRowWalledTable}', '${u.wallMember}', '{}', '${u.approver}', '2024-08-02T10:10:00Z');
    insert into mon.capital_table_line (${lineColumns}) values
      ('${ids.capitalLineOpenV1}', '${ids.capitalTableOpenV1}', '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', 1000000, 800000, 0, 200000, 0),
      ('${ids.capitalLineWalled}', '${ids.capitalTableWalled}', '${ids.investmentSharedWalled}', '${ids.company1}', '${ids.classWalledPreferred}', 1000000, null, null, null, null);
    update mon.capital_table set state = 'Superseded' where id = '${ids.capitalTableOpenV1}';
    insert into mon.capital_table (${tableColumns}) values
      ('${ids.capitalTableOpenV2}', '${ids.capitalTableOpenV1}', 2, 'The unissued option pool was left out; the company reported 50,000.', '${ids.investment1}', '${ids.company1}', '${sec.openTableDate}', false, 50000, '${sec.sourceNote}', '${ids.securitiesRowTableRevision}', '${u.dealTeam}', '{${u.operations2}}', '${u.operations}', '2024-04-22T10:00:00Z');
    insert into mon.capital_table_line (${lineColumns}) values
      ('${ids.capitalLineOpenV2}', '${ids.capitalTableOpenV2}', '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', 1000000, 800000, null, 200000, null);
    insert into mon.capital_event (${eventColumns}) values
      ('${ids.eventIssueOpen}', '${ids.eventIssueOpen}', 1, '${ids.investment1}', '${ids.company1}', '2024-02-01', 1, 'capital_event_kind.issuance', '${ids.classCommon}', 100000, 6, null, null, '${sec.sourceNote}', '${ids.securitiesRowIssue}', '${u.dealTeam}', '${u.operations2}', '2024-04-20T10:05:00Z'),
      ('${ids.eventIssueWalled}', '${ids.eventIssueWalled}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '${sec.walledEntry}', null, 'capital_event_kind.issuance', '${ids.classWalledPreferred}', 250000, 10, null, null, '${sec.sourceNote}', '${ids.securitiesRowWalledIssue}', '${u.wallMember}', '${u.approver}', '2024-08-02T10:15:00Z');
    insert into mon.capital_event (${eventColumns}) values
      ('${ids.eventAdjustmentOpen}', '${ids.eventAdjustmentOpen}', 1, '${ids.investment1}', '${ids.company1}', '2024-02-01', 2, 'capital_event_kind.anti_dilution_adjustment', '${ids.classPreferred}', null, null, 9.6364, '${ids.eventIssueOpen}', '${sec.sourceNote}', '${ids.securitiesRowAdjustment}', '${u.dealTeam}', '${u.operations2}', '2024-04-20T10:10:00Z');
    insert into ops.data_exception (id, source, entity, entity_id, rule_id, severity, state) values
      ('${ids.exceptionOpenCapitalTable}', 'securities', 'mon.capital_table', '${ids.capitalTableOpenV2}', 'CAP-TIE-01', 'exception_severity.high', 'open'),
      ('${ids.exceptionWalledCapitalTable}', 'securities', 'mon.capital_table', '${ids.capitalTableWalled}', 'CAP-TIE-01', 'exception_severity.high', 'open');
    commit;
  `);
  // Holdings and our share of a vehicle (migration 0062), written as promotion writes them (slice
  // S11). Each position holds its preferred class through the sponsor's co-investment vehicle:
  // the movements record the vehicle's shares and cost, and the share of the vehicle is a record
  // of its own. The open purchase was entered with a zero missing and corrected by version 2 in
  // one transaction; the walled purchase belongs to the issuance the follow-on bought into. No
  // purchase names a cash flow: a movement names the one a sale, a redemption or cash in lieu
  // produced.
  const movementColumns =
    'id, record_key, version, revision_reason, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, capital_event_key, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at';
  const vehicleShareColumns =
    'id, record_key, version, investment_id, portfolio_company_id, as_of_date, share_of_vehicle, source_note, intake_row_id, entered_by, approved_by, approved_at';
  await handle.exec(`
    begin;
    insert into mon.holding_movement (${movementColumns}) values
      ('${ids.movementOpenV1}', '${ids.movementOpenV1}', 1, null, '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', '${sec.openEffective}', 'movement_kind.purchase', 'held_via.vehicle', 20000, 2000000, null, '${sec.sourceNote}', '${ids.securitiesRowMovement}', '${u.dealTeam}', '{}', '${u.operations}', '2024-04-24T10:00:00Z'),
      ('${ids.movementWalled}', '${ids.movementWalled}', 1, null, '${ids.investmentSharedWalled}', '${ids.company1}', '${ids.classWalledPreferred}', '${sec.walledEntry}', 'movement_kind.purchase', 'held_via.vehicle', 50000, 500000, '${ids.eventIssueWalled}', '${sec.sourceNote}', '${ids.securitiesRowWalledMovement}', '${u.wallMember}', '{}', '${u.approver}', '2024-08-02T10:20:00Z');
    update mon.holding_movement set state = 'Superseded' where id = '${ids.movementOpenV1}';
    insert into mon.holding_movement (${movementColumns}) values
      ('${ids.movementOpenV2}', '${ids.movementOpenV1}', 2, 'The share count was read with a zero missing; the vehicle bought 200,000.', '${ids.investment1}', '${ids.company1}', '${ids.classPreferred}', '${sec.openEffective}', 'movement_kind.purchase', 'held_via.vehicle', 200000, 2000000, null, '${sec.sourceNote}', '${ids.securitiesRowMovementRevision}', '${u.dealTeam}', '{${u.operations2}}', '${u.operations}', '2024-04-26T10:00:00Z');
    insert into mon.vehicle_interest (${vehicleShareColumns}) values
      ('${ids.vehicleInterestOpen}', '${ids.vehicleInterestOpen}', 1, '${ids.investment1}', '${ids.company1}', '${sec.openEffective}', 0.5, '${sec.sourceNote}', '${ids.securitiesRowVehicleInterest}', '${u.dealTeam}', '${u.operations2}', '2024-04-24T10:05:00Z'),
      ('${ids.vehicleInterestWalled}', '${ids.vehicleInterestWalled}', 1, '${ids.investmentSharedWalled}', '${ids.company1}', '${sec.walledEntry}', 0.25, '${sec.sourceNote}', '${ids.securitiesRowWalledVehicleInterest}', '${u.wallMember}', '${u.approver}', '2024-08-02T10:25:00Z');
    insert into mon.class_list_statement (id, investment_id, portfolio_company_id, is_complete, class_ids, stated_by, stated_at, sequence) values
      ('${ids.classListOpen}', '${ids.investment1}', '${ids.company1}', false, '{${ids.classPreferred},${ids.classCommon}}', '${u.dealTeam}', '2024-04-26T11:00:00Z', 1),
      ('${ids.classListWalled}', '${ids.investmentSharedWalled}', '${ids.company1}', true, '{${ids.classWalledPreferred}}', '${u.wallMember}', '2024-08-02T11:00:00Z', 1);
    commit;
  `);
  // My work (migration 0096).
  await handle.exec(`
    insert into ops.task (id, regarding_entity, regarding_id, title, owner_id, due_date, asked_by, asked_on, created_by) values
      ('${ids.taskOpen}', 'core.investment', '${ids.investment1}', 'Ask for the budget of next year', '${u.dealTeam}', '2024-10-15', null, null, '${u.operations}'),
      ('${ids.taskWalled}', 'mon.valuation', '${ids.valuationWalledDraft}', 'Check the value again', null, '2024-10-15', null, null, '${u.wallMember}'),
      ('${ids.taskAboutNothing}', 'none', null, 'Book the room for the quarterly review', null, null, null, null, '${u.operations}'),
      ('${ids.taskClientB}', 'core.client', '${ids.clientB}', 'How much is left to call?', '${u.operations}', '2024-10-11', 'Their controller', '2024-10-04', '${u.dealTeam}'),
      ('${ids.taskWalledCompany}', 'core.portfolio_company', '${ids.company2}', 'Read the market study', '${u.wallMember}', null, null, null, '${u.wallMember}');
    insert into ops.comment (id, entity, entity_id, body, created_by) values
      ('${ids.commentOpen}', 'core.investment', '${ids.investment1}', 'The new plan is on file.', '${u.dealTeam}'),
      ('${ids.commentDeal}', 'deal.opportunity', '${ids.opportunityOpen}', 'The price is at the top of our range.', '${u.dealTeam}'),
      ('${ids.commentWalled}', 'core.investment', '${ids.investmentWalled}', 'Nobody outside the wall reads this.', '${u.wallMember}'),
      ('${ids.commentClientA}', 'core.client', '${ids.clientA}', 'They would like the report a week earlier.', '${u.investorRelationsA}');
    insert into ops.comment_mention (comment_id, user_id) values
      ('${ids.commentOpen}', '${u.operations}'),
      ('${ids.commentWalled}', '${u.wallMember}');
    insert into doc.expected_document (id, commitment_id, period_end, doc_type, due_date) values
      ('${ids.expectedDocumentWalledCommitment}', '${ids.commitmentFundWalled}', '2024-06-30', 'doc_type.capital_account_statement', '2024-08-29');
    insert into doc.expected_reminder (id, sending_id, sponsor_id, investment_id, commitment_id, period_end, doc_type, sent_on, created_by) values
      ('${ids.reminderOpen}', gen_random_uuid(), '${ids.sponsor}', '${ids.investment1}', null, '2024-06-30', 'doc_type.quarterly_financials', '2024-09-02', '${u.operations}'),
      ('${ids.reminderWalled}', gen_random_uuid(), '${ids.sponsor}', null, '${ids.commitmentFundWalled}', '2024-06-30', 'doc_type.capital_account_statement', '2024-09-16', '${u.wallMember}');
  `);
  // What the team wrote on its schedule itself (migration 0097).
  await handle.exec(`
    insert into ops.schedule_entry (id, kind, title, first_day, last_day, regarding_entity, regarding_id, created_by) values
      ('${ids.scheduleOpen}', 'annual_meeting', 'Annual meeting', '2024-10-08', '2024-10-09', 'core.investment', '${ids.investment1}', '${u.dealTeam}'),
      ('${ids.scheduleWalled}', 'meeting', 'Terms with the seller', '2024-10-10', '2024-10-10', 'core.investment', '${ids.investmentWalled}', '${u.wallMember}'),
      ('${ids.scheduleClientB}', 'meeting', 'Quarterly call', '2024-10-11', '2024-10-11', 'core.client', '${ids.clientB}', '${u.operations}'),
      ('${ids.scheduleAboutNothing}', 'away', null, '2024-10-14', '2024-10-18', 'none', null, '${u.investorRelationsA}');
    insert into ops.schedule_person (entry_id, user_id) values
      ('${ids.scheduleOpen}', '${u.dealTeam}'),
      ('${ids.scheduleWalled}', '${u.wallMember}'),
      ('${ids.scheduleClientB}', '${u.operations}');
  `);
  // What a deal carries with it (migration 0108): one of each on the open deal and on the walled one.
  const paperBytes = "'\\x504b0304', 4, repeat('c', 64), '{\"blocks\": []}'";
  await handle.exec(`
    insert into deal.pass_follow_up (id, opportunity_id, known_on, what, source, recorded_by) values
      ('${ids.followUpOpen}', '${ids.opportunityOpen}', '2024-10-02', 'Another investor took our share of the round.', 'A call with the sponsor', '${u.dealTeam}'),
      ('${ids.followUpWalled}', '${ids.opportunityWalled}', '2024-10-03', 'The round closed at half its size.', 'A call with the sponsor', '${u.wallMember}');
    insert into core.restricted_name (id, name, reason, starts_on) values
      ('${ids.restrictedName}', 'Tidewater Diagnostics', 'A client holds shares of the company directly.', '2024-01-01');
    insert into deal.conflict_check (id, opportunity_id, company_name, result, conditions, checked_by)
      select c.id::uuid, o.id, o.company_name, c.result, c.conditions, '${u.approver}'
      from deal.opportunity o join (values
        ('${ids.conflictCheckOpen}', '${ids.opportunityOpen}', 'cleared_with_conditions', 'The deal lead sees no papers of the other position.'),
        ('${ids.conflictCheckWalled}', '${ids.opportunityWalled}', 'none', null)
      ) as c (id, opportunity_id, result, conditions) on c.opportunity_id::uuid = o.id;
    insert into deal.conflict_match (id, conflict_check_id, entity, entity_id) values
      ('${ids.conflictMatchOpenPosition}', '${ids.conflictCheckOpen}', 'investment', '${ids.investment1}'),
      ('${ids.conflictMatchOpenWalledDeal}', '${ids.conflictCheckOpen}', 'opportunity', '${ids.opportunityWalled}'),
      ('${ids.conflictMatchOpenRestricted}', '${ids.conflictCheckOpen}', 'restricted_name', '${ids.restrictedName}'),
      ('${ids.conflictMatchWalledRestricted}', '${ids.conflictCheckWalled}', 'restricted_name', '${ids.restrictedName}');
    insert into deal.background_check (id, opportunity_id, subject_kind, contact_id, company_name, state, made_by, made_on, outcome, requested_by, reviewed_by) values
      ('${ids.backgroundCheckOpen}', '${ids.opportunityOpen}', 'contact', '${ids.contactOpen}', null, 'Open', null, null, null, '${u.dealTeam}', null),
      ('${ids.backgroundCheckWalled}', '${ids.opportunityWalled}', 'company', null, 'Tidewater Diagnostics', 'Recorded', 'Sample Checks Ltd', '2024-09-01', 'clear', '${u.wallMember}', '${u.approver}');
    insert into deal.paper_part (id, opportunity_id, part, words) values
      ('${ids.paperPartOpen}', '${ids.opportunityOpen}', 'why_now', 'The company sells to the same customers for ten years.'),
      ('${ids.paperPartWalled}', '${ids.opportunityWalled}', 'why_now', 'The company doubled its sites in two years.');
    insert into deal.paper (id, opportunity_id, kind, version, file_name, media_type, bytes, byte_size, sha256, content, names, sent_by) values
      ('${ids.paperOpen}', '${ids.opportunityOpen}', 'committee', 1, 'committee-paper-1.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ${paperBytes}, '[{"entity": "sponsor", "id": "${ids.sponsor}"}, {"entity": "investment", "id": "${ids.investment1}"}]', '${u.dealTeam}'),
      ('${ids.paperWalled}', '${ids.opportunityWalled}', 'committee', 1, 'committee-paper-1.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ${paperBytes}, '[{"entity": "investment", "id": "${ids.investmentWalled}"}]', '${u.wallMember}');
    insert into deal.committee (id, members, quorum, set_by) values
      ('${ids.committee}', array['${u.approver}', '${u.dealTeam}', '${u.wallMember}']::uuid[], 2, '${u.approver}');
    insert into deal.ic_vote (id, opportunity_id, member_id, vote, comment, paper_id) values
      ('${ids.voteOpen}', '${ids.opportunityOpen}', '${u.approver}', 'for', 'The terms are better than last time.', '${ids.paperOpen}'),
      ('${ids.voteWalled}', '${ids.opportunityWalled}', '${u.wallMember}', 'for', 'The price leaves room.', '${ids.paperWalled}');
    insert into deal.split (id, opportunity_id, version, amount, basis, follows_policy, reason, state, prepared_by) values
      ('${ids.splitOpen}', '${ids.opportunityOpen}', 1, 10000000, 'asked', false, 'The vehicle holds the same company already.', 'Sent', '${u.dealTeam}'),
      ('${ids.splitWalled}', '${ids.opportunityWalled}', 1, 8000000, 'asked', true, null, 'Approved', '${u.wallMember}');
    insert into deal.split_line (id, split_id, vehicle_id, asked, proposed, amount) values
      ('${ids.splitLineOpen}', '${ids.splitOpen}', '${ids.vehicle}', 10000000, 9000000, 10000000),
      ('${ids.splitLineWalled}', '${ids.splitWalled}', '${ids.vehicle}', 8000000, 8000000, 8000000);
    insert into deal.closing_confirmation (id, closing_id, closed_on, commitment_amount, confirmed_by) values
      ('${ids.closingConfirmationOpen}', '${ids.closingOpen}', '2024-10-31', 10000000, '${u.operations}'),
      ('${ids.closingConfirmationWalled}', '${ids.closingWalled}', '2024-11-15', 8000000, '${u.operations}');
  `);
}
