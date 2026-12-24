import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { DbHandle, Schema } from './client.js';
import {
  bankDetails,
  DEV_FIELD_KEY,
  encryptBankDetails,
  FieldCipher,
  maskBankDetails,
} from './fieldCrypto.js';
import { APP_ROLES } from './roles.js';
import * as schema from './schema/index.js';

/**
 * The synthetic dataset contract shared by tools/synthetic (producer) and this loader (consumer).
 * Money and rates are strings (exact decimals). Ids are stable UUIDs so re-seeding is idempotent.
 */
const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Degrees as the numeric(8, 5) columns of a head office hold them: "-97.74310". */
const coordinate = z.string().regex(/^-?\d{1,3}\.\d{1,5}$/);
/** A UTC instant such as 2025-03-31T12:00:00Z; the generator derives it, the loader writes it. */
const isoTimestamp = z.iso.datetime();
/** An instant, or a business date the loader reads as UTC midnight (never a local time zone). */
const instant = z.union([isoTimestamp, isoDate]);
const uuid = z.string().uuid();
const toDate = (value: string): Date => new Date(value);
const toDateOrNull = (value: string | null): Date | null => (value === null ? null : toDate(value));

const dealStage = z.enum([
  'Sourced',
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
  'Approved',
  'Closing',
  'Closed',
  'Passed',
]);

/** The terms of a class of shares as a row of the book gives them, each only where it was given. */
const securityTerms = z
  .object({
    votesPerShare: money,
    originalIssuePrice: money,
    underlyingClassId: uuid,
    seniorityRank: z.number().int().min(1),
    preferenceMultiple: money,
    preferenceBase: z.string(),
    preferenceStatedAmount: money,
    participation: z.string(),
    participationCapMultiple: money,
    participationCapBasis: z.string(),
    dividendRate: money,
    dividendCumulative: z.boolean(),
    dividendForm: z.string(),
    dividendElectionDefault: z.string(),
    compounding: z.string(),
    dayCount: z.string(),
    accrualStartDate: isoDate,
    firstCompoundingDate: isoDate,
    accruedInPreference: z.boolean(),
    convertible: z.boolean(),
    conversionPrice: money,
    conversionRatioStated: money,
    accruedOnConversion: z.string(),
    antiDilution: z.string(),
    exercisePrice: money,
    expiryDate: isoDate,
    maturityDate: isoDate,
  })
  .partial()
  .strict();
/** The staged row a record came from, and the words its page says that with. */
const fromRow = { intakeRowId: uuid, sourceNote: z.string().min(1) };
/** The record a task or an entry of the schedule is about, by its table; null for none. */
const aboutRecord = z.object({ entity: z.string().min(1), id: uuid }).nullable();

export const syntheticDatasetSchema = z.object({
  version: z.literal(1),
  profile: z.string(),
  seed: z.number().int(),
  /** Reporting date the dataset is built up to. */
  asOf: isoDate,
  /** Scenario tag to the ids that carry it (docs/14 section 3). */
  scenarios: z.record(z.string(), z.array(z.string())).default({}),
  users: z.array(
    z.object({
      id: uuid,
      externalId: z.string(),
      displayName: z.string(),
      email: z.string().email(),
      roles: z.array(z.enum(APP_ROLES)),
      clientIds: z.array(uuid).default([]),
    }),
  ),
  sponsors: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      canonicalName: z.string(),
      tier: z.string(),
      hqGeography: z.string().nullable(),
      description: z.string().nullable(),
    }),
  ),
  sponsorFunds: z.array(
    z.object({
      id: uuid,
      sponsorId: uuid,
      name: z.string(),
      canonicalName: z.string(),
      vintage: z.number().int().nullable(),
      strategy: z.string().nullable(),
      sizeTarget: money.nullable(),
      sizeHardCap: money.nullable(),
      sizeFinal: money.nullable(),
    }),
  ),
  fundAliases: z.array(z.object({ id: uuid, sponsorFundId: uuid, alias: z.string() })),
  /** Names a portfolio company is also known by (core.company_alias); absent in datasets made before migration 0010. */
  companyAliases: z
    .array(z.object({ id: uuid, portfolioCompanyId: uuid, alias: z.string().min(1) }))
    .optional()
    .superRefine((aliases, ctx) => {
      // Linking matches aliases after normalization, so two that normalize alike are refused here
      // rather than silently dropped by the unique index at load time.
      const seen = new Map<string, number>();
      for (const [i, a] of (aliases ?? []).entries()) {
        const key = a.alias.toLowerCase().replace(/[^a-z0-9]+/g, '');
        const first = seen.get(key);
        if (first !== undefined)
          ctx.addIssue({
            code: 'custom',
            path: [i, 'alias'],
            message: `alias normalizes like the alias at index ${first}`,
          });
        else seen.set(key, i);
      }
    }),
  portfolioCompanies: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      canonicalName: z.string(),
      sector: z.string().nullable(),
      geography: z.string().nullable(),
      description: z.string().nullable(),
      // Head office (migration 0018): all four or none, as the table requires. A file made
      // before them loads with none.
      hqCity: z.string().min(1).nullable().default(null),
      hqCountry: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .nullable()
        .default(null),
      hqLatitude: coordinate.nullable().default(null),
      hqLongitude: coordinate.nullable().default(null),
    }),
  ),
  fundHoldings: z.array(z.object({ id: uuid, sponsorFundId: uuid, portfolioCompanyId: uuid })),
  vehicles: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      vehicleType: z.string(),
      vintage: z.number().int().nullable(),
      closingCount: z.number().int(),
      finalCloseDate: isoDate.nullable(),
    }),
  ),
  investments: z.array(
    z.object({
      id: uuid,
      investmentNumber: z.string(),
      vehicleId: uuid,
      portfolioCompanyId: uuid,
      sponsorFundId: uuid.nullable(),
      sponsorId: uuid,
      dealType: z.string(),
      entryDate: isoDate,
      exitDate: isoDate.nullable(),
      isActive: z.boolean(),
      scenarioTags: z.array(z.string()).default([]),
    }),
  ),
  clients: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      reportingBases: z.array(z.string()),
      reportingCadence: z.string(),
    }),
  ),
  commitments: z.array(
    z.object({
      id: uuid,
      vehicleId: uuid,
      sponsorFundId: uuid,
      clientId: uuid.nullable(),
      amount: money,
      commitmentDate: isoDate,
    }),
  ),
  lpCommitments: z.array(
    z.object({
      id: uuid,
      clientId: uuid,
      vehicleId: uuid,
      amount: money,
      commitmentDate: isoDate,
      closingNumber: z.number().int(),
      ownershipPct: money.nullable(),
    }),
  ),
  matchGuards: z.array(
    z.object({ id: uuid, nameA: z.string(), nameB: z.string(), reason: z.string() }),
  ),
  walls: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      description: z.string().nullable(),
      memberUserIds: z.array(uuid),
      records: z.array(
        z.object({
          entity: z.enum(['investment', 'opportunity', 'sponsor', 'document']),
          entityId: uuid,
        }),
      ),
    }),
  ),
  quarterlyPerformance: z.array(
    z.object({
      id: uuid,
      investmentId: uuid,
      periodEnd: isoDate,
      revenueLtm: money.nullable(),
      ebitdaLtm: money.nullable(),
      ev: money.nullable(),
      netDebt: money.nullable(),
      cash: money.nullable(),
      totalEquity: money.nullable(),
      highlights: z.array(z.string()).default([]),
      commentary: z.string().nullable(),
      isEntrySnapshot: z.boolean(),
      status: z.string(),
      approvedAt: instant.nullable().default(null),
      scenarioTags: z.array(z.string()).default([]),
    }),
  ),
  creditTerms: z.array(
    z.object({
      id: uuid,
      investmentId: uuid,
      facilityType: z.string(),
      seniorityRank: z.number().int(),
      commitmentAmount: money,
      baseRate: z.string(),
      floor: money.nullable(),
      spread: money,
      cashCoupon: money,
      pikCoupon: money,
      oid: money,
      upfrontFee: money,
      maturityDate: isoDate,
      paymentFrequency: z.enum(['monthly', 'quarterly', 'semiannual', 'annual']),
      amortization: z.array(z.object({ date: isoDate, amount: money })).default([]),
      callProtection: z.array(z.object({ until: isoDate, premium: money })).default([]),
      covenants: z
        .array(z.object({ name: z.string(), level: money, test: z.string() }))
        .default([]),
      effectiveDate: isoDate,
      status: z.string(),
    }),
  ),
  creditPerformance: z.array(
    z.object({
      id: uuid,
      investmentId: uuid,
      periodEnd: isoDate,
      parValue: money.nullable(),
      costBasis: money.nullable(),
      fairValue: money.nullable(),
      accruedInterest: money.nullable(),
      cashInterestLtm: money.nullable(),
      pikCapitalizedLtm: money.nullable(),
      principalRepaidLtm: money.nullable(),
      fundedAmount: money.nullable(),
      ebitdaLtm: money.nullable(),
      cashInterestExpenseLtm: money.nullable(),
      netDebtThroughTranche: money.nullable(),
      ev: money.nullable(),
      covenantStatus: z.string().nullable(),
      paymentStatus: z.string().nullable(),
      isEntrySnapshot: z.boolean(),
      status: z.string(),
      approvedAt: instant.nullable().default(null),
      scenarioTags: z.array(z.string()).default([]),
    }),
  ),
  valuations: z.array(
    z.object({
      id: uuid,
      investmentId: uuid,
      periodEnd: isoDate,
      version: z.number().int(),
      method: z.string(),
      fairValue: money,
      state: z.enum(['Draft', 'OpsPrepared', 'DealTeamApproved', 'Locked', 'Reopened']),
      lockHash: z.string().nullable(),
      preparedBy: uuid.nullable(),
      dealTeamApprovedBy: uuid.nullable(),
      approvedBy: uuid.nullable(),
      approvedAt: z.string().nullable(),
      scenarioTags: z.array(z.string()).default([]),
    }),
  ),
  capitalNotices: z.array(
    z.object({
      id: uuid,
      noticeType: z.string(),
      vehicleId: uuid,
      investmentId: uuid.nullable(),
      commitmentId: uuid.nullable(),
      issueDate: isoDate,
      dueDate: isoDate,
      amount: money,
      split: z.record(z.string(), money).default({}),
      state: z.enum([
        'Received',
        'Extracted',
        'Reviewed',
        'TicketDrafted',
        'TicketApproved',
        'Funded',
        'Reconciled',
      ]),
      scenarioTag: z.string().nullable(),
      /** SEC-12.4 alert flags (migration 0013); optional, false when absent (datasets made before Phase 3). */
      urgencyFlag: z.boolean().optional(),
      wireChangeFlag: z.boolean().optional(),
    }),
  ),
  cashFlows: z.array(
    z.object({
      id: uuid,
      investmentId: uuid.nullable(),
      commitmentId: uuid.nullable(),
      flowDate: isoDate,
      flowType: z.string(),
      amount: money,
      sourceNoticeId: uuid.nullable(),
      status: z.string(),
    }),
  ),
  realizationOutlooks: z.array(
    z.object({
      id: uuid,
      investmentId: uuid,
      horizonMonths: z.number().int(),
      outlook: z.string(),
      note: z.string().nullable(),
      /** When the outlook was set; written explicitly so set_at never falls back to now(). */
      setAt: isoTimestamp,
    }),
  ),
  // The Phase 3 controls (migration 0013, decision 0013). Each array defaults to [] so a dataset
  // made before Phase 3 still loads. Timestamps are instants (or dates read as UTC midnight).
  opportunities: z
    .array(
      z.object({
        id: uuid,
        name: z.string().min(1),
        companyName: z.string().min(1),
        portfolioCompanyId: uuid.nullable(),
        sponsorId: uuid,
        sponsorFundId: uuid.nullable(),
        dealType: z.string(),
        sector: z.string().nullable(),
        geography: z.string().nullable(),
        stage: dealStage,
        ownerId: uuid.nullable(),
        receivedDate: isoDate,
        targetCommitment: money.nullable(),
        source: z.string().nullable(),
        passReasonCode: z.string().nullable(),
        passNote: z.string().nullable(),
        investmentId: uuid.nullable(),
        scenarioTag: z.string().nullable(),
      }),
    )
    .default([]),
  opportunityStageHistory: z
    .array(
      z.object({
        id: uuid,
        opportunityId: uuid,
        fromStage: dealStage.nullable(),
        toStage: dealStage,
        command: z.string().min(1),
        reason: z.string().nullable(),
        changedBy: uuid,
        changedAt: instant,
      }),
    )
    .default([]),
  diligenceTasks: z
    .array(
      z.object({
        id: uuid,
        opportunityId: uuid,
        workstream: z.string(),
        title: z.string().min(1),
        ownerId: uuid.nullable(),
        dueDate: isoDate.nullable(),
        status: z.enum(['open', 'done', 'waived']),
        requiredForIc: z.boolean(),
        evidenceDocumentId: uuid.nullable(),
        waivedReason: z.string().nullable(),
      }),
    )
    .default([]),
  icDecisions: z
    .array(
      z.object({
        id: uuid,
        opportunityId: uuid,
        decisionDate: isoDate,
        decision: z.enum(['approved', 'declined', 'deferred']),
        amount: money.nullable(),
        conditions: z.array(z.string()),
        recordedBy: uuid,
      }),
    )
    .default([]),
  allocations: z
    .array(
      z.object({
        id: uuid,
        opportunityId: uuid.nullable(),
        investmentId: uuid.nullable(),
        vehicleId: uuid,
        clientId: uuid.nullable(),
        requested: money,
        received: money.nullable(),
      }),
    )
    .default([]),
  closings: z
    .array(
      z.object({
        id: uuid,
        /** Null only for a position that predates the pipeline (seeded from the investment). */
        opportunityId: uuid.nullable(),
        investmentId: uuid.nullable(),
        closeDate: isoDate,
        commitmentAmount: money,
        state: z.enum(['Open', 'OpsConfirmed']),
        opsConfirmedBy: uuid.nullable(),
        opsConfirmedAt: instant.nullable(),
      }),
    )
    .default([]),
  closingItems: z
    .array(
      z.object({
        id: uuid,
        closingId: uuid,
        itemCode: z.string().min(1),
        label: z.string().min(1),
        required: z.boolean(),
        documentId: uuid.nullable(),
        status: z.enum(['open', 'received', 'waived']),
        waivedReason: z.string().nullable(),
      }),
    )
    .default([]),
  legalTerms: z
    .array(
      z.object({
        id: uuid,
        closingId: uuid,
        investmentId: uuid.nullable(),
        termType: z.string(),
        value: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
        status: z.enum(['draft', 'confirmed']),
        confirmedBy: uuid.nullable(),
        confirmedAt: instant.nullable(),
      }),
    )
    .default([]),
  /** Bank details are plaintext in the synthetic dataset; the loader encrypts them (SEC-12.2). */
  wireInstructions: z
    .array(
      z.object({
        id: uuid,
        sponsorFundId: uuid.nullable(),
        investmentId: uuid.nullable(),
        counterpartyName: z.string().min(1),
        version: z.number().int().min(1),
        bankDetails,
        state: z.enum(['Proposed', 'Verified', 'Rejected', 'Superseded']),
        proposedBy: uuid,
        proposedAt: instant,
        sourceNote: z.string().nullable(),
        callbackBy: uuid.nullable(),
        callbackAt: instant.nullable(),
        callbackNumberSource: z
          .enum(['prior_instruction', 'sponsor_website', 'known_contact', 'fund_administrator'])
          .nullable(),
        callbackResult: z.enum(['confirmed', 'not_confirmed']).nullable(),
        verifiedAt: instant.nullable(),
        rejectionReason: z.string().nullable(),
        active: z.boolean(),
      }),
    )
    .default([]),
  tradeTickets: z
    .array(
      z.object({
        id: uuid,
        capitalNoticeId: uuid,
        wireInstructionId: uuid.nullable(),
        amount: money,
        currency: z.string().length(3),
        fundingDate: isoDate,
        preparedBy: uuid,
        preparedAt: instant,
        approvedBy: uuid.nullable(),
        approvedAt: instant.nullable(),
        state: z.enum(['Drafted', 'Approved', 'Funded', 'Withdrawn']),
      }),
    )
    .default([]),
  changeRequests: z
    .array(
      z.object({
        id: uuid,
        investmentId: uuid,
        changeType: z.string(),
        effectiveDate: isoDate,
        details: z.record(z.string(), z.string()),
        summary: z.string().min(1),
        ownerId: uuid.nullable(),
        submittedBy: uuid,
        state: z.enum(['Submitted', 'Routed', 'InProgress', 'Applied', 'Rejected']),
        appliedPeriod: isoDate.nullable(),
        appliedBy: uuid.nullable(),
        appliedAt: instant.nullable(),
        rejectionReason: z.string().nullable(),
      }),
    )
    .default([]),
  /**
   * The sponsor's underwritten base cases (migration 0021, decision 0022), one row per version
   * with the plan points of an equity case inside it; [] for a dataset made before them. `state`
   * is where the version stands today: the loader records each case as the product does (a
   * Draft, its points, the confirmation, the withdrawal), so the dataset says who confirmed a
   * case and when, and why it was withdrawn.
   */
  underwritingCases: z
    .array(
      z.object({
        id: uuid,
        investmentId: uuid,
        version: z.number().int().min(1),
        form: z.enum(['equity', 'credit']),
        state: z.enum(['Draft', 'Confirmed', 'Superseded', 'Withdrawn']),
        caseDate: isoDate,
        plannedExitDate: isoDate,
        /** EV / EBITDA at the planned exit: an equity case has one, a loan has none. */
        exitMultiple: money.nullable(),
        grossMoic: money,
        grossIrr: money,
        /** A loan only. */
        underwrittenYield: money.nullable(),
        annualLossRate: money.nullable(),
        note: z.string().nullable(),
        revisionReason: z.string().nullable(),
        withdrawnReason: z.string().nullable(),
        /** Where the model is held, in plain words; the seed carries no doc.document rows. */
        sourceNote: z.string().nullable(),
        enteredBy: uuid,
        enteredAt: instant,
        /** Set once the case was confirmed, and kept when it was superseded or withdrawn later. */
        confirmedBy: uuid.nullable(),
        confirmedAt: instant.nullable(),
        points: z.array(
          z.object({
            id: uuid,
            periodEnd: isoDate,
            revenueLtm: money.nullable(),
            ebitdaLtm: money.nullable(),
            netDebt: money.nullable(),
          }),
        ),
      }),
    )
    .default([]),
  /**
   * Contacts, capture opt-ins and the captured history (the relationships migration, docs/04
   * M6); [] for a dataset made before them. An interaction carries its attendees, each a contact
   * of its sponsor or one of the users. No body and no subject is in the dataset: the mailbox of
   * new messages is a separate fixture the mock mail adapter reads (docs/14 section 5).
   */
  contacts: z
    .array(
      z.object({
        id: uuid,
        sponsorId: uuid,
        fullName: z.string().min(1),
        /** Lowercased, as the table's check wants it: one address is one person. */
        email: z.string().regex(/^[^\s@A-Z]+@[^\s@A-Z]+$/),
        title: z.string().nullable(),
      }),
    )
    .default([]),
  captureOptins: z
    .array(
      z.object({
        userId: uuid,
        scopes: z.array(z.enum(['mail', 'calendar'])).min(1),
        optedInAt: instant,
      }),
    )
    .default([]),
  interactions: z
    .array(
      z.object({
        id: uuid,
        sponsorId: uuid,
        type: z.enum(['email', 'meeting', 'call', 'event']),
        occurredAt: instant,
        subjectHash: z.string().regex(/^[0-9a-f]{64}$/),
        aiSummary: z.string().min(1).max(1000),
        capturedBy: uuid,
        sourceMessageId: z.string().min(1),
        promptId: z.string().min(1),
        promptVersion: z.string().min(1),
        modelId: z.string().min(1),
        attendees: z.array(z.object({ contactId: uuid.nullable(), userId: uuid.nullable() })),
      }),
    )
    .default([]),
  /**
   * The approved statistics register (migration 0037, docs/04 M19); [] for a dataset made before
   * it. Each statistic is loaded as it stands: the value its rule gave at its as-of date, who
   * proposed it and, once Approved, who approved it and when (never its proposer: the table
   * refuses that).
   */
  approvedStatistics: z
    .array(
      z
        .object({
          id: uuid,
          name: z.string().regex(/^[a-z][a-z0-9_]*$/),
          queryCode: z.string().regex(/^[a-z][a-z0-9_]*$/),
          value: money,
          unit: z.string().regex(/^[a-z][a-z0-9_]*$/),
          asOf: isoDate,
          expiresAt: isoDate,
          state: z.enum(['Proposed', 'Approved']),
          proposedBy: uuid,
          proposedAt: instant,
          approverId: uuid.nullable(),
          approvedAt: instant.nullable(),
        })
        .refine(
          (s) =>
            (s.state === 'Approved') === (s.approverId !== null) &&
            (s.approverId === null) === (s.approvedAt === null),
          'an Approved statistic names its approver and when, and a Proposed one neither',
        ),
    )
    .default([]),
  /**
   * The workbook and the forms of the book that the classes of shares came in with (migration
   * 0055, docs/14 section 15); [] for a dataset made before them. Each was approved whole, so each
   * of its rows is promoted. A row's payload is the one the book keeps of it.
   */
  intakeFiles: z
    .array(
      z.object({
        id: uuid,
        source: z.enum(['book', 'entry']),
        fileName: z.string().min(1),
        contentHash: z.string().regex(/^[0-9a-f]{64}$/),
        receivedBy: uuid,
        receivedAt: instant,
        approvedBy: uuid,
        approvedAt: instant,
        rows: z
          .array(
            z.object({
              id: uuid,
              rowNo: z.number().int().min(1),
              naturalKey: z.string().min(1),
              targetEntity: z.string().min(1),
              targetId: uuid,
              payload: z.record(z.string(), z.unknown()),
              /** The reason it was approved with. */
              decision: z.string().nullable(),
            }),
          )
          .min(1),
      }),
    )
    .default([]),
  /**
   * The classes of shares and notes of four companies (migrations 0060 to 0062); [] for a dataset
   * made before them. What is held of a class and how many there are came with its first terms.
   */
  securityClasses: z
    .array(
      z.object({
        id: uuid,
        investmentId: uuid,
        portfolioCompanyId: uuid,
        shortName: z.string().min(1),
        securityType: z.string(),
        /** From the earliest day on: each states what it changed, and the first all there was. */
        versions: z
          .array(
            z.object({
              id: uuid,
              effectiveFrom: isoDate,
              terms: securityTerms,
              revisionReason: z.string().nullable(),
              ...fromRow,
            }),
          )
          .min(1),
        /** What the position bought of it; null for a class of others alone. */
        holding: z.object({ id: uuid, shares: money, cost: money }).nullable(),
        count: z.object({ id: uuid, lineId: uuid, outstanding: money }),
        rights: z.array(
          z.object({
            id: uuid,
            rightType: z.string(),
            summary: z.string().min(1),
            affectsWaterfall: z.boolean(),
            ...fromRow,
          }),
        ),
      }),
    )
    .default([]),
  /** A person's word that the classes of a company are all there are; [] as above. */
  classListStatements: z
    .array(
      z.object({
        id: uuid,
        investmentId: uuid,
        portfolioCompanyId: uuid,
        classIds: z.array(uuid).min(1),
        statedBy: uuid,
        statedAt: instant,
      }),
    )
    .default([]),
  /** What the team has to do (migration 0096); only in a dataset that was given it (docs/14 section 16). */
  tasks: z
    .array(
      z.object({
        id: uuid,
        title: z.string().min(1),
        about: aboutRecord,
        ownerId: uuid.nullable(),
        dueDate: isoDate.nullable(),
        /** Who asked at the client, and when, for a question of theirs. */
        askedBy: z.string().nullable(),
        askedOn: isoDate.nullable(),
        done: z.object({ by: uuid, on: isoDate, note: z.string().nullable() }).nullable(),
        createdBy: uuid,
        createdAt: instant,
      }),
    )
    .optional(),
  /** What the team wrote on its schedule (migration 0097); as above. */
  scheduleEntries: z
    .array(
      z.object({
        id: uuid,
        kind: z.enum(['meeting', 'annual_meeting', 'travel', 'away', 'other']),
        title: z.string().min(1).nullable(),
        firstDay: isoDate,
        lastDay: isoDate,
        startsAt: z.string().nullable(),
        endsAt: z.string().nullable(),
        place: z.string().nullable(),
        note: z.string().nullable(),
        about: aboutRecord,
        people: z.array(uuid),
        repeats: z.enum(['never', 'weekly', 'two_weekly', 'monthly']),
        repeatsUntil: isoDate.nullable(),
        leftOut: z.array(isoDate),
        createdBy: uuid,
        createdAt: instant,
      }),
    )
    .optional(),
  /**
   * A part of a position that was sold, for a payment it has (migration 0103); as above (docs/14
   * section 17). It is what a schedule of the day would say: the share that went, what it had cost
   * and the cost that is left.
   */
  partsSold: z
    .array(
      z.object({
        id: uuid,
        investmentId: uuid,
        asOf: isoDate,
        shareSold: money,
        costSold: money,
        cost: money,
        saleFlowId: uuid,
        approvedBy: uuid,
        approvedAt: instant,
      }),
    )
    .optional(),
  /** What a vehicle keeps back (migration 0103); as above. */
  vehicleReserves: z
    .array(
      z.object({
        id: uuid,
        vehicleId: uuid,
        asOf: isoDate,
        amount: money,
        reason: z.string().min(1),
        approvedBy: uuid,
        approvedAt: instant,
      }),
    )
    .optional(),
  /** The limits of a vehicle or a client (migration 0103); as above. */
  exposureLimits: z
    .array(
      z.object({
        id: uuid,
        /** Whose it is: exactly one of the two. */
        vehicleId: uuid.nullable(),
        clientId: uuid.nullable(),
        measure: z.string(),
        asOf: isoDate,
        share: money,
        document: z.string().min(1).nullable(),
        page: z.string().min(1).nullable(),
        note: z.string().min(1).nullable(),
        approvedBy: uuid,
        approvedAt: instant,
      }),
    )
    .optional(),
});

/** The dataset after parse: every array present (the later arrays fill in as []). */
export type ParsedSyntheticDataset = z.infer<typeof syntheticDatasetSchema>;

/** The arrays migration 0013 added; a dataset made before Phase 3 has none of them. */
type Phase3Array =
  | 'opportunities'
  | 'opportunityStageHistory'
  | 'diligenceTasks'
  | 'icDecisions'
  | 'allocations'
  | 'closings'
  | 'closingItems'
  | 'legalTerms'
  | 'wireInstructions'
  | 'tradeTickets'
  | 'changeRequests';

/** The arrays added after the first contract; a dataset made before one of them has none of it. */
type LaterArray =
  | Phase3Array
  | 'underwritingCases'
  | 'contacts'
  | 'captureOptins'
  | 'interactions'
  | 'approvedStatistics'
  | 'intakeFiles'
  | 'securityClasses'
  | 'classListStatements';

/**
 * The dataset as a producer builds it (tools/synthetic) and a reader receives it: the Phase 3 arrays
 * and the underwritten base cases are optional on the way in, so a generator or a file made before
 * them still type-checks and still loads; the parse fills them with [] and the loader reads the
 * parsed form.
 */
export type SyntheticDataset = Omit<ParsedSyntheticDataset, LaterArray> &
  Partial<Pick<ParsedSyntheticDataset, LaterArray>>;

export interface SeedOptions {
  /**
   * The cipher for `mon.wire_instruction.bank_details_enc`. Defaults to the prototype key
   * (DEV_FIELD_KEY): a local seed never has a vault, and the data is synthetic.
   */
  cipher?: FieldCipher;
}

function chunks<T>(items: readonly T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Loads a synthetic dataset as the database owner (not through RLS: this is the seed path for
 * local databases only; production data never arrives this way). Idempotent: rows are inserted
 * with `on conflict do nothing` keyed on their stable ids.
 */
/** What a task or an entry is about, by the two columns that say so. */
const regarding = (
  about: { entity: string; id: string } | null,
): { regardingEntity: string; regardingId: string | null } => ({
  regardingEntity: about?.entity ?? 'none',
  regardingId: about?.id ?? null,
});

export async function loadSyntheticDataset(
  handle: DbHandle,
  raw: unknown,
  options: SeedOptions = {},
): Promise<Record<string, number>> {
  const data = syntheticDatasetSchema.parse(raw);
  const cipher = options.cipher ?? new FieldCipher(DEV_FIELD_KEY);
  // Both drivers expose the same query builder; only the execution backend differs, so the loader
  // uses one concrete type for the generic insert below instead of the driver union.
  const db = handle.db as unknown as PgliteDatabase<Schema>;
  const counts: Record<string, number> = {};
  const insert = async (name: string, table: PgTable, rows: readonly Record<string, unknown>[]) => {
    for (const batch of chunks(rows)) {
      if (batch.length === 0) continue;
      await db.insert(table).values(batch).onConflictDoNothing();
    }
    counts[name] = rows.length;
  };

  await insert(
    'users',
    schema.appUser,
    data.users.map((u) => ({
      id: u.id,
      externalId: u.externalId,
      displayName: u.displayName,
      email: u.email,
    })),
  );
  await insert('sponsors', schema.sponsor, data.sponsors);
  await insert('sponsorFunds', schema.sponsorFund, data.sponsorFunds);
  await insert('fundAliases', schema.fundAlias, data.fundAliases);
  await insert('portfolioCompanies', schema.portfolioCompany, data.portfolioCompanies);
  if (data.companyAliases !== undefined)
    await insert('companyAliases', schema.companyAlias, data.companyAliases);
  await insert('fundHoldings', schema.fundHolding, data.fundHoldings);
  await insert('vehicles', schema.vehicle, data.vehicles);
  await insert(
    'investments',
    schema.investment,
    data.investments.map(({ scenarioTags: _tags, ...row }) => row),
  );
  await insert('clients', schema.client, data.clients);
  await insert('commitments', schema.commitment, data.commitments);
  await insert('lpCommitments', schema.lpCommitment, data.lpCommitments);
  await insert('matchGuards', schema.matchGuard, data.matchGuards);
  await insert(
    'walls',
    schema.wall,
    data.walls.map((w) => ({ id: w.id, name: w.name, description: w.description })),
  );
  await insert(
    'wallMembers',
    schema.wallMember,
    data.walls.flatMap((w) => w.memberUserIds.map((userId) => ({ wallId: w.id, userId }))),
  );
  await insert(
    'walledRecords',
    schema.walledRecord,
    data.walls.flatMap((w) =>
      w.records.map((r) => ({ wallId: w.id, entity: r.entity, entityId: r.entityId })),
    ),
  );
  await insert(
    'quarterlyPerformance',
    schema.quarterlyPerformance,
    data.quarterlyPerformance.map(({ scenarioTags: _tags, approvedAt, ...row }) => ({
      ...row,
      approvedAt: toDateOrNull(approvedAt),
    })),
  );
  await insert('creditTerms', schema.creditTerms, data.creditTerms);
  await insert(
    'creditPerformance',
    schema.creditPerformance,
    data.creditPerformance.map(({ scenarioTags: _tags, approvedAt, ...row }) => ({
      ...row,
      approvedAt: toDateOrNull(approvedAt),
    })),
  );
  await insert(
    'valuations',
    schema.valuation,
    data.valuations.map(({ scenarioTags: _tags, approvedAt, ...row }) => ({
      ...row,
      approvedAt: approvedAt === null ? null : new Date(approvedAt),
    })),
  );
  await insert(
    'capitalNotices',
    schema.capitalNotice,
    data.capitalNotices.map((n) => ({
      ...n,
      urgencyFlag: n.urgencyFlag ?? false,
      wireChangeFlag: n.wireChangeFlag ?? false,
    })),
  );
  await insert('cashFlows', schema.cashFlow, data.cashFlows);
  await insert(
    'realizationOutlooks',
    schema.realizationOutlook,
    data.realizationOutlooks.map(({ setAt, ...row }) => ({ ...row, setAt: new Date(setAt) })),
  );
  // The Phase 3 controls (migration 0013), parents before children.
  await insert('opportunities', schema.opportunity, data.opportunities);
  await insert(
    'opportunityStageHistory',
    schema.opportunityStageHistory,
    data.opportunityStageHistory.map(({ changedAt, ...row }) => ({
      ...row,
      changedAt: toDate(changedAt),
    })),
  );
  await insert('diligenceTasks', schema.diligenceTask, data.diligenceTasks);
  await insert('icDecisions', schema.icDecision, data.icDecisions);
  await insert('allocations', schema.allocation, data.allocations);
  await insert(
    'closings',
    schema.closing,
    data.closings.map(({ opsConfirmedAt, ...row }) => ({
      ...row,
      opsConfirmedAt: toDateOrNull(opsConfirmedAt),
    })),
  );
  await insert('closingItems', schema.closingItem, data.closingItems);
  await insert(
    'legalTerms',
    schema.legalTerm,
    data.legalTerms.map(({ confirmedAt, ...row }) => ({
      ...row,
      confirmedAt: toDateOrNull(confirmedAt),
    })),
  );
  await insert(
    'wireInstructions',
    schema.wireInstruction,
    data.wireInstructions.map(
      ({ bankDetails: details, proposedAt, callbackAt, verifiedAt, ...row }) => ({
        ...row,
        bankDetailsEnc: encryptBankDetails(cipher, details),
        bankDetailsMasked: maskBankDetails(details),
        proposedAt: toDate(proposedAt),
        callbackAt: toDateOrNull(callbackAt),
        verifiedAt: toDateOrNull(verifiedAt),
      }),
    ),
  );
  await insert(
    'tradeTickets',
    schema.tradeTicket,
    data.tradeTickets.map(({ preparedAt, approvedAt, ...row }) => ({
      ...row,
      preparedAt: toDate(preparedAt),
      approvedAt: toDateOrNull(approvedAt),
    })),
  );
  await insert(
    'changeRequests',
    schema.dealChangeRequest,
    data.changeRequests.map(({ appliedAt, ...row }) => ({
      ...row,
      appliedAt: toDateOrNull(appliedAt),
    })),
  );
  Object.assign(counts, await loadUnderwritingCases(db, data.underwritingCases));
  // Contacts, opt-ins and the captured history, parents before children. An opt-in has no id of
  // its own in the dataset: its person is its key.
  await insert('contacts', schema.contact, data.contacts);
  for (const batch of chunks(data.captureOptins)) {
    if (batch.length === 0) continue;
    await db
      .insert(schema.captureOptin)
      .values(batch.map((o) => ({ ...o, optedInAt: toDate(o.optedInAt) })))
      .onConflictDoNothing({ target: schema.captureOptin.userId });
  }
  counts.captureOptins = data.captureOptins.length;
  await insert(
    'interactions',
    schema.interaction,
    data.interactions.map(({ attendees: _attendees, occurredAt, ...row }) => ({
      ...row,
      occurredAt: toDate(occurredAt),
    })),
  );
  // Attendees have no id in the dataset; the two unique keys make a second load a no-op.
  await insert(
    'interactionAttendees',
    schema.interactionAttendee,
    data.interactions.flatMap((i) =>
      i.attendees.map((a) => ({ interactionId: i.id, sponsorId: i.sponsorId, ...a })),
    ),
  );
  // The approved statistics register (migration 0037), each statistic as it stands.
  await insert(
    'approvedStatistics',
    schema.approvedStatistic,
    data.approvedStatistics.map(({ proposedAt, approvedAt, ...row }) => ({
      ...row,
      proposedAt: toDate(proposedAt),
      approvedAt: toDateOrNull(approvedAt),
    })),
  );
  Object.assign(counts, await loadSecurities(db, data));
  await insert(
    'classListStatements',
    schema.classListStatement,
    data.classListStatements.map(({ statedAt, ...row }) => ({
      ...row,
      isComplete: true,
      statedAt: toDate(statedAt),
      sequence: 1,
    })),
  );
  if (data.tasks !== undefined)
    await insert(
      'tasks',
      schema.task,
      data.tasks.map(({ about, done, createdAt, ...row }) => ({
        ...row,
        ...regarding(about),
        ...(done === null
          ? {}
          : {
              state: 'done',
              closedBy: done.by,
              closedAt: toDate(`${done.on}T12:00:00Z`),
              closingNote: done.note,
            }),
        createdAt: toDate(createdAt),
      })),
    );
  if (data.scheduleEntries !== undefined) {
    await insert(
      'scheduleEntries',
      schema.scheduleEntry,
      data.scheduleEntries.map(({ about, people: _people, createdAt, ...row }) => ({
        ...row,
        ...regarding(about),
        createdAt: toDate(createdAt),
        updatedAt: toDate(createdAt),
      })),
    );
    await insert(
      'schedulePeople',
      schema.schedulePerson,
      data.scheduleEntries.flatMap(({ id, people }) =>
        people.map((userId) => ({ entryId: id, userId })),
      ),
    );
  }
  const inForce = <T extends { approvedAt: string }>({ approvedAt, ...row }: T) => ({
    ...row,
    status: 'record_status.approved',
    approvedAt: toDate(approvedAt),
  });
  if (data.partsSold !== undefined)
    await insert(
      'partsSold',
      schema.positionStatement,
      data.partsSold.map((part) => ({ ...inForce(part), sourceKind: 'schedule' })),
    );
  if (data.vehicleReserves !== undefined)
    await insert('vehicleReserves', schema.vehicleReserve, data.vehicleReserves.map(inForce));
  if (data.exposureLimits !== undefined)
    await insert('exposureLimits', schema.exposureLimit, data.exposureLimits.map(inForce));
  return counts;
}

type SeedUnderwritingCase = ParsedSyntheticDataset['underwritingCases'][number];

/**
 * The underwritten base cases (migration 0021). The database lets a case start only as a Draft,
 * takes plan points only while it is one, and keeps one Confirmed case per position and case date,
 * so the loader records each position's versions in order, as the product would: the Draft and its
 * points, then the confirmation (after the Confirmed case with the same date, which it corrects,
 * is superseded), then the withdrawal. One transaction per position, and a version already there
 * is left as it is, so loading the same dataset again changes nothing. A dataset whose states no
 * such history leads to (a Superseded case nothing corrected) is refused, naming the case.
 */
async function loadUnderwritingCases(
  db: PgliteDatabase<Schema>,
  cases: readonly SeedUnderwritingCase[],
): Promise<Record<string, number>> {
  const counts = {
    underwritingCases: cases.length,
    underwritingCasePoints: cases.reduce((n, c) => n + c.points.length, 0),
  };
  if (cases.length === 0) return counts;
  const table = schema.underwritingCase;
  const present = new Set((await db.select({ id: table.id }).from(table)).map((row) => row.id));
  const byInvestment = new Map<string, SeedUnderwritingCase[]>();
  for (const c of cases) {
    const versions = byInvestment.get(c.investmentId);
    if (versions === undefined) byInvestment.set(c.investmentId, [c]);
    else versions.push(c);
  }
  for (const versions of byInvestment.values()) {
    const fresh = versions.filter((c) => !present.has(c.id)).sort((a, b) => a.version - b.version);
    if (fresh.length === 0) continue;
    await db.transaction(async (tx) => {
      for (const c of fresh) {
        const { points, state, confirmedBy, confirmedAt, withdrawnReason, enteredAt, ...row } = c;
        await tx.insert(table).values({ ...row, enteredAt: toDate(enteredAt) });
        for (const batch of chunks(points))
          await tx
            .insert(schema.underwritingCasePoint)
            .values(batch.map((point) => ({ ...point, caseId: c.id })));
        if (confirmedBy !== null) {
          // The confirmation of a correction supersedes the case it corrects, and does so first.
          await tx
            .update(table)
            .set({ state: 'Superseded' })
            .where(
              and(
                eq(table.investmentId, c.investmentId),
                eq(table.caseDate, c.caseDate),
                eq(table.state, 'Confirmed'),
              ),
            );
          await tx
            .update(table)
            .set({ state: 'Confirmed', confirmedBy, confirmedAt: toDateOrNull(confirmedAt) })
            .where(eq(table.id, c.id));
        }
        if (state === 'Withdrawn')
          await tx
            .update(table)
            .set({ state: 'Withdrawn', withdrawnReason })
            .where(eq(table.id, c.id));
      }
      const stored = await tx
        .select({ id: table.id, state: table.state })
        .from(table)
        .where(
          inArray(
            table.id,
            fresh.map((c) => c.id),
          ),
        );
      const stateOf = new Map(stored.map((row) => [row.id, row.state]));
      for (const c of fresh)
        if (stateOf.get(c.id) !== c.state)
          throw new Error(
            `underwriting case ${c.id} (version ${String(c.version)}): the dataset says ${c.state}, and its versions lead to ${stateOf.get(c.id) ?? 'no row'}`,
          );
    });
  }
  return counts;
}

/**
 * The classes of shares of a company with the rows of the book they came in with (migrations 0055
 * and 0060 to 0062). A term, a holding, a count and a right each say which approved row they are
 * from, and the tables refuse one that is from none, so they are written with their rows in one
 * transaction; what comes from a file that is there already is left as it is.
 */
async function loadSecurities(
  db: PgliteDatabase<Schema>,
  { intakeFiles, securityClasses }: ParsedSyntheticDataset,
): Promise<Record<string, number>> {
  const counts = {
    intakeFiles: intakeFiles.length,
    intakeRows: intakeFiles.reduce((n, { rows }) => n + rows.length, 0),
    securityClasses: securityClasses.length,
    securityRights: securityClasses.reduce((n, { rights }) => n + rights.length, 0),
  };
  if (intakeFiles.length === 0 && securityClasses.length === 0) return counts;
  const f = schema.intakeFile;
  const present = new Set((await db.select({ id: f.id }).from(f)).map(({ id }) => id));
  const fileOf = new Map(
    intakeFiles.flatMap((file) => file.rows.map((row) => [row.id, file] as const)),
  );
  /** What a record keeps of the row it is from; null for one that is there already. */
  const from = ({ intakeRowId, sourceNote }: { intakeRowId: string; sourceNote: string }) => {
    const file = fileOf.get(intakeRowId);
    if (file === undefined)
      throw new Error(`a record of the dataset is from the row ${intakeRowId}, which no file has`);
    const { id, receivedBy, approvedBy, approvedAt } = file;
    return present.has(id)
      ? null
      : {
          intakeRowId,
          sourceNote,
          enteredBy: receivedBy,
          approvedBy,
          approvedAt: toDate(approvedAt),
        };
  };

  const classes: (typeof schema.securityClass.$inferInsert)[] = [];
  const versions: (typeof schema.securityClassVersion.$inferInsert)[] = [];
  const movements: (typeof schema.holdingMovement.$inferInsert)[] = [];
  const tables: (typeof schema.capitalTable.$inferInsert)[] = [];
  const lines: (typeof schema.capitalTableLine.$inferInsert)[] = [];
  const rights: (typeof schema.securityRight.$inferInsert)[] = [];
  for (const cls of securityClasses) {
    const { id: classId, investmentId, portfolioCompanyId, shortName, securityType } = cls;
    const at = { investmentId, portfolioCompanyId };
    for (const [
      i,
      { id, effectiveFrom, terms, revisionReason, ...source },
    ] of cls.versions.entries()) {
      const kept = from(source);
      if (kept === null) continue;
      versions.push({
        id,
        classId,
        version: i + 1,
        ...at,
        effectiveFrom,
        nameInDocuments: shortName,
        ...terms,
        revisionReason,
        ...kept,
      });
      if (i > 0) continue;
      const { intakeRowId } = kept;
      classes.push({ id: classId, ...at, shortName, securityType, intakeRowId });
      const record = (key: string) => ({ id: key, recordKey: key, version: 1, ...at, ...kept });
      const { holding, count } = cls;
      if (holding !== null)
        movements.push({
          ...record(holding.id),
          sourceNote: `Opening balance. ${kept.sourceNote}`,
          securityClassId: classId,
          movementDate: effectiveFrom,
          movementKind: 'movement_kind.purchase',
          heldVia: 'held_via.direct',
          shares: holding.shares,
          cost: holding.cost,
        });
      tables.push({ ...record(count.id), asOfDate: effectiveFrom, isComplete: false });
      lines.push({
        id: count.lineId,
        capitalTableId: count.id,
        ...at,
        securityClassId: classId,
        outstanding: count.outstanding,
      });
    }
    for (const { id, rightType, summary, affectsWaterfall, ...source } of cls.rights) {
      const kept = from(source);
      if (kept !== null)
        rights.push({
          id,
          recordKey: id,
          version: 1,
          ...at,
          securityClassId: classId,
          rightType,
          summary,
          affectsWaterfall,
          ...kept,
        });
    }
  }

  const fresh = intakeFiles.filter(({ id }) => !present.has(id));
  await db.transaction(async (tx) => {
    const add = async (table: PgTable, rows: readonly Record<string, unknown>[]): Promise<void> => {
      for (const batch of chunks(rows)) if (batch.length > 0) await tx.insert(table).values(batch);
    };
    await add(
      f,
      fresh.map(({ rows, approvedBy: _by, approvedAt: _at, receivedAt, ...file }) => ({
        ...file,
        receivedAt: toDate(receivedAt),
        rowCount: rows.length,
        status: 'promoted',
        reading: { sheets: [], findings: [] },
      })),
    );
    await add(
      schema.intakeRow,
      fresh.flatMap(({ id, approvedBy, approvedAt, rows }) =>
        rows.map((row) => ({
          ...row,
          intakeFileId: id,
          diff: { changes: [] },
          status: 'promoted',
          reviewerId: approvedBy,
          decidedAt: toDate(approvedAt),
          promotedAt: toDate(approvedAt),
        })),
      ),
    );
    // The terms of a class may name another one, so the classes come first.
    await add(schema.securityClass, classes);
    await add(schema.securityClassVersion, versions);
    await add(schema.holdingMovement, movements);
    await add(schema.capitalTable, tables);
    await add(schema.capitalTableLine, lines);
    await add(schema.securityRight, rights);
  });
  return counts;
}
