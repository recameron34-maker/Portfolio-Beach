import { RELATION_KINDS } from '@pb/contracts';
import type { BookKind } from '@pb/contracts';

/**
 * The kinds of record as the Records page groups them (decision 0041, D52), each kind once: thirty
 * names in one list were read from top to bottom for every one of them.
 */
export const RECORD_GROUPS: readonly { name: string; kinds: readonly BookKind[] }[] = [
  {
    name: 'Portfolio',
    kinds: [
      'vehicle',
      'sponsor',
      'fund',
      'company',
      'holding',
      'commitment',
      'fund_holding',
      'commitment_plan',
    ],
  },
  {
    name: 'Money and values',
    kinds: ['cash_flow', 'mark', 'statement', 'notice', 'exchange_rate'],
  },
  {
    name: 'Companies in detail',
    kinds: ['quarter', 'base_case', 'base_case_year', 'security', 'security_right'],
  },
  { name: 'Deals and contacts', kinds: ['deal', 'contact', 'restricted_name'] },
  { name: 'Clients', kinds: ['client', 'client_commitment', ...RELATION_KINDS] },
];
