import { describe, expect, it } from 'vitest';
import {
  analyticsSummary,
  capitalNoticePage,
  dataHealth,
  intakeExportList,
  intakeFileDetail,
  intakeFilePage,
  intakeImportResult,
  investmentPage,
  investmentPerformance,
  clientList,
  missingData,
  principal,
  problemDetails,
  reportPackageDetail,
  reportPackageList,
  watchlist,
} from '@pb/contracts';
import { problemFixture } from './api-mock.js';
import {
  approvedDetailFixture,
  intakeExportListFixture,
  intakeFileDetailFixture,
  intakeFilePageFixture,
  intakeImportResultFixture,
  rejectedDetailFixture,
} from './fixtures-intake.js';
import { missingFixture, nothingHeldFixture } from './fixtures-missing.js';
import {
  generatedDetailFixture,
  packageClientsFixture,
  packageDetailFixture,
  packageListFixture,
} from './fixtures-packages.js';
import {
  analyticsFixture,
  capitalNoticePageFixture,
  dataHealthFixture,
  investmentFixture,
  investmentPageFixture,
  noticeFixture,
  performanceFixture,
  principalFixture,
  watchlistFixture,
} from './fixtures.js';

/** The page tests only mean something if their fixtures match the contracts the API serves. */
describe('test fixtures match the contracts', () => {
  it.each([
    ['principal', principal, principalFixture()],
    ['analytics summary', analyticsSummary, analyticsFixture()],
    ['watchlist', watchlist, watchlistFixture()],
    ['investment page', investmentPage, investmentPageFixture([investmentFixture()])],
    ['investment performance', investmentPerformance, performanceFixture()],
    ['capital notice page', capitalNoticePage, capitalNoticePageFixture([noticeFixture()])],
    ['data health', dataHealth, dataHealthFixture()],
    ['intake file page', intakeFilePage, intakeFilePageFixture()],
    ['intake file detail', intakeFileDetail, intakeFileDetailFixture()],
    ['intake file detail after approve', intakeFileDetail, approvedDetailFixture()],
    ['intake file detail after reject', intakeFileDetail, rejectedDetailFixture('Not ours')],
    ['intake import result', intakeImportResult, intakeImportResultFixture(true)],
    ['intake export list', intakeExportList, intakeExportListFixture()],
    ['reporting package list', reportPackageList, packageListFixture()],
    ['reporting package draft', reportPackageDetail, packageDetailFixture()],
    ['reporting package after a generation', reportPackageDetail, generatedDetailFixture()],
    ['clients behind the package start form', clientList, packageClientsFixture()],
    ['what is missing', missingData, missingFixture()],
    ['what is missing from an empty book', missingData, nothingHeldFixture()],
    ['problem', problemDetails, problemFixture(501, '/api/v1/x')],
  ])('%s', (_name, schema, fixture) => {
    const result = schema.safeParse(fixture);
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });
});
