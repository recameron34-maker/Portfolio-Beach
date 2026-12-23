import { D, toCents, ZERO } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { closesByClosing } from './controls-deal.js';

/*
 * How a deal is shared between our vehicles by the policy (docs/18 section 4.3, decision 0041
 * D33). The policy proposes and never writes: a person uses what it gives, or gives a reason.
 */

export type SplitBasis = 'capital_left' | 'asked';

export interface SplitVehicle {
  id: string;
  /** What was asked for on its behalf. */
  asked: string | null;
  /** What it has left to invest, where that is on record. */
  capitalLeft: string | null;
}

export interface SplitPolicy {
  /** The first of these that every vehicle has is what the shares are worked out from. */
  order: readonly SplitBasis[];
  roundTo: string;
}

export type SplitProposal =
  | { ok: true; basis: SplitBasis; lines: { vehicleId: string; amount: string }[] }
  | { ok: false; why: string };

const WORDS: Record<SplitBasis, string> = {
  capital_left: 'have left to invest',
  asked: 'asked for',
};

const figure = (vehicle: SplitVehicle, basis: SplitBasis): string | null =>
  basis === 'asked' ? vehicle.asked : vehicle.capitalLeft;

const text = (value: Decimal): string => value.toFixed(2);
const spoken = (value: Decimal): string => {
  const [whole = '0', cents] = text(value).split('.');
  let grouped = '';
  for (let i = 0; i < whole.length; i += 1)
    grouped += `${i > 0 && (whole.length - i) % 3 === 0 ? ',' : ''}${whole.charAt(i)}`;
  return cents === '00' ? grouped : `${grouped}.${cents ?? '00'}`;
};

export type SplitAmountFrom = 'closing' | 'approved' | 'offered' | 'target';

/**
 * What there is to share, and what says so: our commitment once a closing is open; before that
 * what the committee approved in this round or what we were offered, whichever is less; and our
 * target while neither is on record. Null when nothing is: then a person says how much, and an
 * approver agrees. The closing of a deal that begins again is of the round before, and says nothing.
 */
export function amountToShare(deal: {
  stage: string;
  /** What its closing says, whichever round that is of. */
  closing: string | null;
  /** What the decision in force approved: the last one of the committee's current round. */
  approved: string | null;
  offered: string | null;
  target: string | null;
}): { amount: string; from: SplitAmountFrom } | null {
  const said = (from: SplitAmountFrom): { amount: string; from: SplitAmountFrom } | null => {
    const amount = from === 'closing' && !closesByClosing(deal.stage) ? null : deal[from];
    return amount === null || !D(amount).gt(0) ? null : { amount: text(D(amount)), from };
  };
  const [approved, offered] = [said('approved'), said('offered')];
  const smaller =
    approved !== null && offered !== null
      ? D(approved.amount).lt(D(offered.amount))
        ? approved
        : offered
      : (approved ?? offered);
  return said('closing') ?? smaller ?? said('target');
}

/** Said where nobody has named a vehicle yet, whether or not there is an amount to share. */
export const NO_VEHICLE_YET = 'No vehicle is on the deal yet: say which ones take part.';

/**
 * The shares the policy gives. Each vehicle gets the part of the amount that its figure is of all
 * of them, rounded down to the policy's step. What that leaves is given out one step at a time, to
 * the vehicle the rounding took most from first, and never past a vehicle's own figure; a rest
 * smaller than a step goes the same way. So the shares add up to the amount to the cent, and none
 * is more than what the vehicle asked for or has left.
 */
export function proposeSplit(
  amount: string,
  vehicles: readonly SplitVehicle[],
  policy: SplitPolicy,
): SplitProposal {
  const total = toCents(D(amount));
  if (vehicles.length === 0) return { ok: false, why: NO_VEHICLE_YET };
  const basis = policy.order.find((b) => vehicles.every((v) => figure(v, b) !== null));
  if (basis === undefined)
    return {
      ok: false,
      why: 'The policy shares by what each vehicle has left or asked for, and that is not on record for every one of them.',
    };
  const parts = vehicles.map((v) => {
    const most = D(figure(v, basis) ?? '0');
    return { id: v.id, most: most.isNegative() ? ZERO : most, given: ZERO, lost: ZERO };
  });
  const all = parts.reduce((sum, p) => sum.plus(p.most), ZERO);
  if (all.lt(total))
    return {
      ok: false,
      why: `The vehicles ${WORDS[basis]} ${spoken(all)} together, which is less than ${spoken(total)}.`,
    };
  const step = D(policy.roundTo);
  for (const p of parts) {
    const share = total.times(p.most).div(all);
    p.given = share.div(step).floor().times(step);
    p.lost = share.minus(p.given);
  }
  let rest = total.minus(parts.reduce((sum, p) => sum.plus(p.given), ZERO));
  // The order they were given in settles two that lost the same: the sort is stable.
  const byLoss = [...parts].sort((a, b) => b.lost.comparedTo(a.lost));
  while (rest.gt(0)) {
    const before = rest;
    for (const p of byLoss) {
      const more = [step, rest, p.most.minus(p.given)].reduce((a, b) => (b.lt(a) ? b : a));
      if (more.lte(0)) continue;
      p.given = p.given.plus(more);
      rest = rest.minus(more);
    }
    if (rest.eq(before)) break;
  }
  return {
    ok: true,
    basis,
    lines: parts.map((p) => ({ vehicleId: p.id, amount: text(p.given) })),
  };
}

/** What a split's lines miss of its amount, or have too much; zero when they add up to the cent. */
export function splitDifference(amount: string, lines: readonly { amount: string }[]): Decimal {
  return lines.reduce((sum, l) => sum.plus(l.amount), ZERO).minus(D(amount));
}

/** Why shares that do not come to the amount are refused; null when they do, to the cent. */
export function splitRefusal(amount: string, lines: readonly { amount: string }[]): string | null {
  const difference = splitDifference(amount, lines);
  return difference.isZero()
    ? null
    : `The shares come to ${text(difference.abs())} ${difference.isNegative() ? 'less' : 'more'} than the amount`;
}

/** Whether these shares are the ones the policy gives. */
export function followsPolicy(
  proposal: SplitProposal,
  lines: readonly { vehicleId: string; amount: string }[],
): boolean {
  if (!proposal.ok) return false;
  const given = new Map(lines.map((l) => [l.vehicleId, l.amount]));
  return (
    given.size === proposal.lines.length &&
    proposal.lines.every((l) => {
      const own = given.get(l.vehicleId);
      return own !== undefined && D(own).eq(D(l.amount));
    })
  );
}

/** A line of a deal as it stands: what a vehicle, or a client inside it, asked for and received. */
export interface LineOnDeal {
  vehicleId: string;
  vehicleName: string;
  clientId: string | null;
  requested: string;
  received: string | null;
}

/**
 * What a vehicle in a split asked for: its line on the deal says it, and whoever sends the split
 * says it only for one that has none. Another figure for a line on record is refused, because it
 * would change what the policy gives without a word.
 */
export function askedInSplit(
  onDeal: string | undefined,
  said: string | undefined,
): { ok: true; asked: string } | { ok: false; why: string } {
  if (onDeal === undefined)
    return said === undefined
      ? { ok: false, why: 'Say what was asked for: it has no line on the deal yet' }
      : { ok: true, asked: said };
  return said === undefined || D(said).eq(onDeal)
    ? { ok: true, asked: onDeal }
    : { ok: false, why: `Its line on the deal says ${onDeal}: change that line first` };
}

/** Every vehicle on the deal is in its split: one that takes nothing has a share of 0. */
export function missingVehicleRefusal(
  held: readonly LineOnDeal[],
  shares: readonly { vehicleId: string }[],
): string | null {
  const missing = held.find((l) => !shares.some((s) => s.vehicleId === l.vehicleId));
  return missing === undefined
    ? null
    : `${missing.vehicleName} is on the deal and not in the split: give it a share, or 0`;
}

/**
 * The lines of a deal once a split is in force. A split says what each vehicle takes, never what a
 * line of the deal already says was asked for. A vehicle with lines by client keeps them where they
 * come to its share, and is named where they do not: how a share is divided between clients is for
 * a person to say.
 */
export function linesOfSplit(
  held: readonly LineOnDeal[],
  shares: readonly { vehicleId: string; asked: string; amount: string }[],
): { ok: true; lines: Omit<LineOnDeal, 'vehicleName'>[] } | { ok: false; why: string } {
  const missing = missingVehicleRefusal(held, shares);
  if (missing !== null) return { ok: false, why: missing };
  const lines: Omit<LineOnDeal, 'vehicleName'>[] = [];
  for (const { vehicleId, asked, amount } of shares) {
    const own = held.filter((l) => l.vehicleId === vehicleId);
    if (own.every((l) => l.clientId === null)) {
      const requested = own[0]?.requested ?? asked;
      lines.push({ vehicleId, clientId: null, requested, received: amount });
      continue;
    }
    const received = own.reduce((sum, l) => sum.plus(l.received ?? '0'), ZERO);
    if (!received.eq(amount))
      return {
        ok: false,
        why: `the lines by client of ${own[0]?.vehicleName ?? 'a vehicle'} come to ${text(received)} and its share is ${amount}: change those lines first`,
      };
    lines.push(...own.map(({ vehicleName: _name, ...line }) => line));
  }
  return { ok: true, lines };
}

/**
 * Why lines written by hand do not keep to the split in force: what each vehicle received comes to
 * its share. How the share is divided between its clients is still theirs to say.
 */
export function offSplitRefusal(
  shares: readonly { vehicleId: string; name: string; amount: string }[],
  lines: readonly { vehicleId: string; received?: string | null | undefined }[],
): string | null {
  const given = new Map<string, Decimal>();
  for (const l of lines)
    given.set(l.vehicleId, (given.get(l.vehicleId) ?? ZERO).plus(l.received ?? '0'));
  const off = shares.find((s) => !(given.get(s.vehicleId) ?? ZERO).eq(s.amount));
  if (off !== undefined)
    return `the split in force gives ${off.name} ${off.amount}: send a new split to change a share`;
  return [...given.keys()].every((id) => shares.some((s) => s.vehicleId === id))
    ? null
    : 'a vehicle is not in the split in force: send a new split to add one';
}

/** How the policy rounds, as the page says it. */
export function roundingWords(policy: SplitPolicy): string {
  const step = spoken(D(policy.roundTo));
  return `Each share is rounded down to ${step}. What is left over is given out ${step} at a time, first to the vehicle that lost most by the rounding, so the shares add up to the cent.`;
}
