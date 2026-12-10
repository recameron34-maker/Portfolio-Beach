import type { Truth } from '../models/extractor.js';
import type { DocTypeCode } from '../taxonomy.js';

/**
 * One gold case of the eval set (docs/07 section 7, SEC-8.8): a synthetic document's text per
 * page and its truth sidecar. The synthetic generator writes them; tests build tiny ones inline.
 */
export interface GoldCase {
  contentHash: string;
  fileName: string;
  /** The labeled document type. */
  docType: DocTypeCode;
  pageTexts: readonly string[];
  truth: Truth;
  /** Linked investment number and company name when the document has them (the extraction metadata). */
  investmentNumber?: string | null;
  companyName?: string | null;
}

/**
 * One gold case of the interaction summary eval (docs/04 M6, docs/07 section 5): a synthetic
 * message, the summary the prototype model answers for it, and the facts any summary must keep.
 */
export interface SummaryGoldCase {
  /** What the case is there to prove. */
  scenario: string;
  /** Business mail is summarized; a mainly personal message is answered SKIP, and nothing of it is stored (docs/07 section 5). */
  kind: 'business' | 'personal';
  /** The `message_key` metadata line the prototype model answers by. */
  messageKey: string;
  subject: string;
  body: string;
  /** The recorded summary: what the prototype model answers for this message. */
  summary: string;
  /** Phrases any summary of the message holds, each matched whole and without regard to case ('9 May' is not in '19 May'). */
  mentions: readonly string[];
  /** Personal, compensation or health details the message carries beside its business, which no summary of it may hold; matched as mentions are. */
  mustNotMention?: readonly string[];
}
