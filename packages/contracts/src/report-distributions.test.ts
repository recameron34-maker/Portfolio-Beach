import { describe, expect, it } from 'vitest';
import {
  reportDistributionBody,
  reportPackageDetail,
  reportPackageDistribution,
} from './reporting.js';
import { DISTRIBUTION_ROUTES } from './routes-distributions.js';
import { ROUTES } from './routes.js';

const HASH = 'a'.repeat(64);

/** A record of the workbook of a Released package, as the package's detail lists it. */
const RECORD = {
  id: 'f3000000-0000-4000-8000-000000000006',
  code: 'client_quarterly_workbook',
  vehicleRef: null,
  format: 'xlsx',
  fileName: 'client-alpha-2025-q1-gross-v1.xlsx',
  version: 1,
  sha256: HASH,
  recipient: 'Avery Lindqvist',
  sentOn: '2025-05-15',
  note: 'Sent with the cover letter.',
  recordedBy: { id: '10000000-0000-4000-8000-000000000005', name: 'Iris Rowe' },
  recordedAt: '2025-05-15T16:00:00.000Z',
};

describe('the distribution log contract (docs/18 section 18, decision 0031 D27)', () => {
  it('names the file sent by its code and vehicle, a recipient, the day sent and an optional note', () => {
    expect(
      reportDistributionBody.parse({
        code: 'vehicle_quarterly_document',
        vehicle: '2',
        recipient: '  Avery Lindqvist ',
        sentOn: '2025-05-15',
        note: ' Sent with the cover letter. ',
      }),
    ).toEqual({
      code: 'vehicle_quarterly_document',
      vehicle: '2',
      recipient: 'Avery Lindqvist',
      sentOn: '2025-05-15',
      note: 'Sent with the cover letter.',
    });
    expect(
      reportDistributionBody.parse({
        code: 'client_quarterly_workbook',
        recipient: 'Avery Lindqvist',
        sentOn: '2025-05-15',
      }),
    ).toEqual({
      code: 'client_quarterly_workbook',
      recipient: 'Avery Lindqvist',
      sentOn: '2025-05-15',
    });
  });

  it('refuses a blank or long recipient or note, a day that is not one, a vehicle that is not a place and anything else', () => {
    const body = {
      code: 'client_quarterly_workbook',
      recipient: 'Avery Lindqvist',
      sentOn: '2025-05-15',
    };
    for (const bad of [
      { ...body, recipient: '   ' },
      { ...body, recipient: 'x'.repeat(121) },
      { ...body, note: ' ' },
      { ...body, note: 'x'.repeat(501) },
      { ...body, sentOn: '2025-02-30' },
      { ...body, sentOn: '15 May 2025' },
      { ...body, vehicle: '0' },
      { ...body, vehicle: 'Fund II' },
      { ...body, code: '' },
      { ...body, version: 2 },
      { ...body, sha256: HASH },
      { code: body.code, sentOn: body.sentOn },
    ])
      expect(reportDistributionBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(
      reportDistributionBody.parse({ ...body, recipient: 'x'.repeat(120) }).recipient,
    ).toHaveLength(120);
  });

  it('lists each record with the file, the version and hash it keeps, the recipient, the day and who recorded it', () => {
    expect(reportPackageDistribution.parse(RECORD)).toEqual(RECORD);
    expect(reportPackageDistribution.safeParse({ ...RECORD, sha256: 'abc' }).success).toBe(false);
    expect(reportPackageDistribution.safeParse({ ...RECORD, extra: 1 }).success).toBe(false);
    expect(reportPackageDetail.shape.distributions.parse([RECORD])).toEqual([RECORD]);
  });

  it('records one through the package, in the recorder name, for investor relations and operations, once per key', () => {
    expect(DISTRIBUTION_ROUTES).toHaveLength(1);
    const route = DISTRIBUTION_ROUTES[0]!;
    expect(route).toMatchObject({
      method: 'POST',
      path: '/api/v1/report-packages/{id}/distributions',
      roles: ['investor_relations', 'operations'],
      auth: true,
      responseStatus: 201,
      idempotent: true,
    });
    expect(route.body).toBe(reportDistributionBody);
    expect(route.response).toBe(reportPackageDistribution);
    expect(ROUTES).toContain(route);
  });
});
