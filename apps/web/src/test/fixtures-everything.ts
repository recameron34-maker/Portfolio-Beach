import type { DataDictionary, DataSheet, Everything } from '@pb/contracts';
import { EXPORT_MADE } from './downloads.js';

/* Two sheets of "Everything, for your own models" (decision 0041, D31): one the reader has, one that is not for their role. */

const KEY = { name: 'Key', kind: 'text', says: 'The same in every file.' } as const;
const POSITIONS: DataSheet = {
  name: 'Positions',
  says: 'One investment of one vehicle, as it stands on the day.',
  columns: [
    KEY,
    { name: 'Company', kind: 'text', says: 'What was invested in.' },
    { name: 'Investment date', kind: 'day', says: 'Empty where nobody gave it.' },
    { name: 'NAV', kind: 'money', says: 'Our value on the day.' },
    { name: 'Gross IRR', kind: 'percent', says: 'A year, over the dated cash flows.' },
  ],
};
const CONTACTS: DataSheet = {
  name: 'Contacts',
  says: 'A person at a sponsor.',
  columns: [KEY, { name: 'Email', kind: 'text', says: 'An address.' }],
};

export const dictionaryFixture = (
  definitions: DataDictionary['definitions'] = {},
): DataDictionary => ({
  source: 'config/definitions.json',
  definitions,
  everything: { version: 1, sheets: [POSITIONS, CONTACTS] },
});

export const everythingFixture = (): Everything => ({
  made: EXPORT_MADE,
  asOf: '2025-06-30',
  version: 1,
  sheets: [
    {
      ...POSITIONS,
      isRead: true,
      lines: [
        ['a-1', 'Trial Cedar Holdings', '2023-04-14', '12450950.10', '0.1834'],
        // A name that a spreadsheet would run, and figures that are not known.
        ['a-2', '=1+1', null, null, null],
        ['a-3', 'Example Café, Sample & Co', '2024-02-01', '-700000.00', null],
      ],
    },
    { ...CONTACTS, isRead: false, lines: [] },
  ],
});
