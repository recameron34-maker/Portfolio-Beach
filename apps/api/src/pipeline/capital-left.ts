import type { Tx } from '@pb/db';

/*
 * What a vehicle has left to invest, by its id, for the policy that shares a deal out (decision
 * 0041, D33). No record says it yet: it comes with the page of each vehicle's capital (issue 86,
 * the ledger), and this one function is where it is read. Until then the policy shares by what
 * was asked for, and the page says so. A figure typed in its place would let whoever prepares a
 * split choose what the policy gives.
 *
 * The figures are in the currency of the deal: the policy adds them up and gives no vehicle more
 * than it has left. A vehicle whose figure cannot be put into that currency stays out of the answer.
 */
export const loadCapitalLeft = (
  _tx: Tx,
  _vehicleIds: readonly string[],
  _currency: string,
): Promise<ReadonlyMap<string, string>> => Promise.resolve(new Map());
