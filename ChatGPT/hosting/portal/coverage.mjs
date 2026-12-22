/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared browser and Node module */
import { objects } from './tables.mjs';
import { identity } from '../portfolio/book.mjs';
const lower = (s) => s.toLowerCase();
export const approvedFlow = (f) => ['record_status.approved', 'approved'].includes(lower(f.status));
export function positionFlows(tables) {
  const via = new Map((tables.commitment || []).map((c) => [lower(c.id), lower(c.position_id)]));
  const grouped = new Map();
  for (const f of tables.cashFlow || []) {
    const id = lower(f.investment_id) || via.get(lower(f.commitment_id));
    if (!id) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(f);
  }
  return grouped;
}
export const issueColumns = ['Investment ID', 'Reporting date', 'Currency', 'Check these inputs'];
// Excel register amounts have up to twelve places. Holdings use four.
const scale = 100000000n;
function amount(s) {
  const [whole, fraction = ''] = s.replace(/^-/, '').split('.');
  return BigInt(whole + fraction.padEnd(12, '0')) * (s.startsWith('-') ? -1n : 1n);
}
const point = (id, ccy, date) => JSON.stringify([lower(id), ccy, date]);
export function inputIssues(positions, tables) {
  const rows = (k) => objects(k, tables[k]);
  const info = new Map(rows('investment').map((r) => [lower(r.investment_number), r]));
  const commitments = rows('commitment');
  const flows = positionFlows({ commitment: commitments, cashFlow: rows('cashFlow') });
  const byPosition = new Map(
    commitments.filter((c) => c.position_id).map((c) => [lower(c.position_id), c]),
  );
  const fundReports = new Set(
    rows('fundReport').map((r) => point(r.sponsor_fund_id, r.currency, r.period_end)),
  );
  const reported = (k) =>
    new Set(rows(k).map((r) => point(r.investment_id, r.currency, r.period_end)));
  const equity = reported('quarterlyPerformance'),
    credit = reported('creditPerformance');
  const locked = new Map();
  for (const r of rows('valuation'))
    if (r.state === 'Locked') {
      const key = point(r.investment_id, r.currency, r.period_end);
      const prior = locked.get(key);
      if (!prior || Number(prior.version) < Number(r.version)) locked.set(key, r);
    }
  // One forward pass per ledger avoids scanning every cash movement for every date.
  const ledgers = new Map();
  for (const [id, items] of flows)
    for (const f of items) {
      const key = point(id, f.currency, '');
      if (!ledgers.has(key))
        ledgers.set(key, { items: [], next: 0, paid: 0n, received: 0n, count: 0, excluded: 0 });
      ledgers.get(key).items.push(f);
    }
  for (const l of ledgers.values()) l.items.sort((a, b) => a.flow_date.localeCompare(b.flow_date));
  const issues = [];
  for (const p of [...positions].sort((a, b) => a.asOf.localeCompare(b.asOf))) {
    const id = identity(p),
      key = point(id, p.currency, p.asOf),
      detail = info.get(id);
    const missing = [];
    if (!detail) missing.push('Investment details');
    else if (detail.entry_date > p.asOf) missing.push('Entry date after schedule');
    else if (!detail.exit_date || detail.exit_date > p.asOf) {
      const type = detail.deal_type.replace(/^deal_type\./, '');
      if (type === 'primary_fund') {
        const commitment = byPosition.get(id);
        if (!commitment) missing.push('Commitments · Position ID');
        if (
          !fundReports.has(
            point(commitment?.sponsor_fund_id || detail.sponsor_fund_id, p.currency, p.asOf),
          )
        )
          missing.push('Fund reports');
      } else if (type === 'private_credit') {
        if (!credit.has(key)) missing.push('Credit performance');
      } else if (!equity.has(key)) missing.push('Quarterly financials');
    }
    if (!detail?.exit_date || detail.exit_date > p.asOf) {
      const mark = locked.get(key);
      if (!mark) missing.push('Valuations · same-date Locked mark');
      else if (amount(mark.fair_value) !== p.fairValue * scale)
        missing.push('Locked mark differs from Holdings');
    }
    if (p.unfunded === null) missing.push('Unfunded');
    if (p.paidIn === null) missing.push('Paid in');
    if (p.distributions === null) missing.push('Distributions');
    const l = ledgers.get(point(id, p.currency, ''));
    if (l) {
      while (l.next < l.items.length && l.items[l.next].flow_date <= p.asOf) {
        const f = l.items[l.next++];
        if (!approvedFlow(f)) {
          l.excluded++;
          continue;
        }
        l.count++;
        const kind = f.flow_type.replace(/^flow_type\./, '');
        if (kind === 'contribution') l.paid -= amount(f.amount);
        else if (!['fee', 'expense'].includes(kind)) l.received += amount(f.amount);
      }
      if (l.excluded)
        missing.push('Cash flows · ' + l.excluded + ' without approved status excluded');
    }
    if (!l?.count) missing.push('Approved cash flows for IRR');
    else if (
      (p.paidIn !== null && l.paid !== p.paidIn * scale) ||
      (p.distributions !== null && l.received !== p.distributions * scale)
    )
      missing.push('Cash flows differ from Holdings');
    if (missing.length) issues.push([p.id, p.asOf, p.currency, missing.join(' · ')]);
  }
  return issues.reverse();
}
