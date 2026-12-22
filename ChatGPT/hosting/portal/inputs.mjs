// Crosswalk to docs/04_MODULES.md. Rows refer to actual workbook keys and are checked in tests.
import { catalog } from './tables.mjs';
export const inputs = [
  [
    'M1',
    'Position identity',
    'investment vehicle portfolioCompany companyAlias sponsor sponsorFund fundHolding fundAlias',
    'Start with Holdings. Keep investment IDs stable across dates.',
  ],
  [
    'M1',
    'Data quality',
    'taxonomyTerm taxonomyExplanation matchGuard dataException systemsIssue',
    'Use aliases and codes. Access rights are set outside Excel.',
  ],
  [
    'M2',
    'Import evidence',
    'intakeSource intakeLink stagedValuation',
    'Use Control totals from a separate source. No commands are executed.',
  ],
  [
    'M3',
    'Document tracking',
    'document expectedDocument',
    'Register only. The approved document store holds the files.',
  ],
  [
    'M4',
    'Extraction history',
    'extractionRun extractedValue',
    'Reference approved evidence by ID. The portal does not run extraction on import.',
  ],
  [
    'M5',
    'Deal pipeline',
    'opportunity opportunityStageHistory',
    'Link the investment after conversion.',
  ],
  [
    'M6',
    'Relationships',
    'contact interaction interactionAttendee',
    'Use approved contact IDs. Never include email addresses or message text.',
  ],
  [
    'M7',
    'Diligence and IC',
    'diligenceTask icDecision',
    'History only. Decisions do not change permissions or approve records.',
  ],
  [
    'M8',
    'Closing',
    'closing closingItem',
    'Tie each closing to the deal or position and any document references.',
  ],
  [
    'M9',
    'Equity monitoring',
    'quarterlyPerformance realizationOutlook underwritingCase underwritingCasePoint',
    'Supply entry, prior-year and current quarters for comparisons.',
  ],
  [
    'M9',
    'Direct loans',
    'creditTerms creditPerformance',
    'Include the effective terms and each period, including accrued interest.',
  ],
  [
    'M9',
    'Class economics',
    'securityClass securityClassVersion securityRight',
    'Use the same company and investment throughout. Use authorized evidence references.',
  ],
  [
    'M9',
    'Ownership',
    'capitalTable capitalTableLine capitalEvent holdingMovement vehicleInterest',
    'Give each class balance, dated movement and indirect ownership share.',
  ],
  [
    'M10',
    'Valuation evidence',
    'valuation valuationApproval valuationSuggestion',
    'Tie Locked values to Holdings. A state in Excel cannot lock a mark.',
  ],
  ['M11', 'Changes', 'dealChangeRequest', 'Keep revisions and their effective dates.'],
  [
    'M12',
    'Weekly reporting',
    'weeklyIssue stagedValuation',
    'Import issue metadata. Published content stays outside this workbook.',
  ],
  [
    'M13',
    'Performance',
    'investment valuation cashFlow commitment',
    'Supply paid in and distributions in Holdings. IRR requires matched approved flows.',
  ],
  [
    'M14',
    'Reporting and QA',
    'client reportingPackage qaResult reportOverride reportFile delivery',
    'Use recipient aliases. Record delivery history only. No files are sent.',
  ],
  [
    'M15',
    'Tasks',
    'task',
    'Use staff aliases. Jobs, security and assistant settings stay outside Excel.',
  ],
  [
    'M16',
    'Capital activity',
    'capitalNotice distributionPart cashFlow tradeTicket wireInstruction',
    'No bank details or payment authority. Use negative contributions and fees.',
  ],
  [
    'M16',
    'Subscription lines',
    'sublineFacility sublineActivity',
    'Use the facility currency for draws and repayments.',
  ],
  [
    'M17',
    'Commitments',
    'commitment lpCommitment fundTerms advisorySeat',
    'For fund cash flows, connect the commitment to Holdings using Position ID.',
  ],
  [
    'M17',
    'Construction',
    'pacing construction exposure',
    'Use fractional targets. A missing plan differs from a zero plan.',
  ],
  [
    'M18',
    'GP coverage',
    'coverage agmEvent',
    'Use aliases. Link material by its Document register ID.',
  ],
  [
    'M19',
    'Compliance',
    'consentRequest disclosure approvedStatistic',
    'Supply scope, versions, effective dates and expiry where applicable.',
  ],
  [
    'M20',
    'Fund analytics',
    'fundReport fundReportFigure fundReportLine lookthrough',
    'Record the manager’s basis and reported figures as supplied.',
  ],
  [
    'M20',
    'Market inputs',
    'benchmark marketIndex liquidity',
    'Use approved series and dated assumptions. These registers do not run forecasts.',
  ],
  [
    'M21',
    'Distribution channels',
    '',
    'Read and export the saved workbook. Live API and warehouse access are separate.',
  ],
  [
    'M22',
    'Legal and allocation',
    'legalTerm allocation',
    'Link terms to source documents and allocations to vehicles and clients.',
  ],
  [
    'M23',
    'Background checks',
    'backgroundCheck',
    'Track status with an alias only. Never enter findings or subject information.',
  ],
];
export const inputMap = {
  name: 'Input map',
  rows: [
    ['Module', 'Purpose', 'Worksheets', 'Collection notes'],
    ...inputs.map(([module, area, keys, note]) => [
      module,
      area,
      keys
        ? keys
            .split(' ')
            .map((k) => catalog[k].title)
            .join(' · ')
        : 'No worksheet',
      note,
    ]),
  ],
};
