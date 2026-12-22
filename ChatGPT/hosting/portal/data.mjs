/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- private browser data adapter */
import { formatMoneyMIn } from '../../../apps/web/src/lib/format.ts';
import { xirr } from '../../../packages/calc/src/irr.ts';
import { Decimal } from '../../../packages/calc/src/decimal.ts';
import { inputIssues, positionFlows, approvedFlow } from './coverage.mjs';
import { objects } from './tables.mjs';
import { keys, readSchedule, suggest, identity, money } from '../portfolio/book.mjs';

const idOf = (s) => s.toLowerCase();
const raw = (n) => (n === null || n === undefined ? null : money(n).replaceAll(',', ''));
const index = (rows) => new Map((rows || []).map((row) => [idOf(row.id), row]));
export const data = {};
export function initialize(saved) {
  const parsed = readSchedule([keys, ...saved.rows], suggest(keys), { excel: false, strict: true });
  if (saved.rows.length && parsed.problems.length) throw Error('Invalid stored positions');
  const tables = Object.fromEntries(
    Object.entries(saved.tables || {}).map(([k, rows]) => [k, objects(k, rows)]),
  );
  const details = new Map((tables.investment || []).map((d) => [idOf(d.investment_number), d]));
  const companies = index(tables.portfolioCompany);
  const sponsors = index(tables.sponsor);
  const funds = index(tables.sponsorFund);
  const flows = positionFlows(tables);
  const issues = inputIssues(parsed.positions, saved.tables || {});
  Object.assign(data, {
    saved,
    tables,
    details,
    companies,
    sponsors,
    funds,
    flows,
    issues,
    rows: parsed.positions,
  });
}
export function selectSchedule(day, currency) {
  data.day = day;
  data.currency = currency;
  data.selected = data.rows.filter((p) => p.asOf === day && p.currency === currency);
  data.items = data.selected.map((p, i) => {
    const id = identity(p);
    const d = data.details.get(id);
    const gross =
      p.paidIn > 0n && p.distributions !== null
        ? new Decimal(String(p.fairValue + p.distributions)).div(String(p.paidIn)).toFixed(6)
        : null;
    const cash = (data.flows.get(id) || []).filter(
      (f) => approvedFlow(f) && f.currency === currency && f.flow_date <= day,
    );
    // A partial ledger must not appear to be a complete return.
    const sum = (types) =>
      cash
        .filter((f) => types.includes(f.flow_type.replace(/^flow_type\./, '')))
        .reduce((total, f) => total.plus(f.amount), new Decimal(0));
    const reconciled =
      cash.length &&
      p.paidIn > 0n &&
      p.distributions !== null &&
      sum(['contribution']).negated().eq(raw(p.paidIn)) &&
      sum(['distribution', 'principal', 'interest', 'recallable']).eq(raw(p.distributions));
    const result = reconciled
      ? xirr([
          ...cash.map((f) => ({ date: f.flow_date, amount: f.amount })),
          { date: day, amount: raw(p.fairValue) },
        ])
      : null;
    const company = data.companies.get(idOf(d?.portfolio_company_id || ''));
    return {
      id: String(i + 1),
      investmentNumber: p.id,
      companyName: p.name,
      vehicleName: p.vehicle,
      sponsorName: p.sponsor || data.sponsors.get(idOf(d?.sponsor_id || ''))?.name || '',
      sponsorFundName: data.funds.get(idOf(d?.sponsor_fund_id || ''))?.name,
      sector: p.sector || company?.sector,
      geography: company?.geography,
      dealType: d?.deal_type || p.strategy || null,
      entryDate: d?.entry_date || null,
      isActive: d?.exit_date ? d.exit_date > day : d?.is_active !== 'false',
      invested: raw(p.paidIn),
      distributions: raw(p.distributions),
      nav: raw(p.fairValue),
      // A schedule states its value for its own day, with no Locked mark behind it.
      reported: null,
      grossMoic: gross,
      grossIrr: result?.value?.toFixed(8) ?? null,
      irrFlag: result?.shortPeriod ? 'short_period' : (result?.reason ?? null),
    };
  });
}
export const portfolioMoney = (v) => formatMoneyMIn(v, data.currency);
export const exportCell = ({ value }) =>
  typeof value === 'string' && /^[\s]*[=+@-]/.test(value) && !/^-[0-9]+(\.\d+)?$/.test(value)
    ? "'" + value
    : value;
export function investmentsQuery(filters) {
  const rows = data.items.filter(
    (p) =>
      (!filters.active || p.isActive) && (!filters.dealType || filters.dealType === p.dealType),
  );
  const start = Number(filters.cursor || 0),
    end = start + filters.limit;
  const result = {
    items: rows.slice(start, end),
    asOf: data.day,
    nextCursor: end < rows.length ? String(end) : null,
  };
  return {
    queryKey: ['saved', data.saved.version, data.day, data.currency, filters],
    queryFn: () => result,
    initialData: result,
    staleTime: Infinity,
  };
}
