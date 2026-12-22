import type { BookLink, BookReading } from '@pb/contracts';
import { everyRecord } from './api.js';
import { nameOf } from './names.js';

/*
 * A report names a manager as the law does, "Example Growth Management LLC", and the book has the
 * sponsor as "Example Growth Partners". The reading then says that the fund is on record as
 * another sponsor's. It is most often one sponsor with two names, so that is asked, as it is of
 * any two names that are close.
 */

const FUND_OF_ANOTHER = 'fund_of_another';

/** The sponsor a fund is on record with, as a record that a name can stand for. */
async function sponsorOf(fundId: string, fund: string): Promise<BookLink['candidates']> {
  const known = (await everyRecord('fund', fund)).find((one) => one.id === fundId);
  const name = known?.values.sponsor ?? null;
  if (name === null) return [];
  const sponsor = (await everyRecord('sponsor', name)).find(
    (one) => nameOf('sponsor', one) === name,
  );
  return sponsor === undefined ? [] : [{ id: sponsor.id, name }];
}

/** Adds the question to the rows that need it. What is on record is looked up for those alone. */
export async function withOtherNames(reading: BookReading): Promise<BookReading> {
  const sponsors = new Map<string, Promise<BookLink['candidates']>>();
  const rows = await Promise.all(
    reading.rows.map(async (row) => {
      if (!row.findings.some((finding) => finding.code === FUND_OF_ANOTHER)) return row;
      const fund = row.links.find((link) => link.party === 'fund');
      const id = fund?.recordId ?? null;
      const isNew = row.links.some((link) => link.party === 'sponsor' && link.state === 'new');
      if (fund === undefined || id === null || !isNew) return row;
      // Without the answer the row says what is wrong with it, as the reading has it.
      const asked = sponsors.get(id) ?? sponsorOf(id, fund.recordName ?? fund.name).catch(() => []);
      sponsors.set(id, asked);
      const candidates = await asked;
      if (candidates.length === 0) return row;
      return {
        ...row,
        links: row.links.map((link) =>
          link.party === 'sponsor' ? { ...link, state: 'near' as const, candidates } : link,
        ),
      };
    }),
  );
  return { ...reading, rows };
}
