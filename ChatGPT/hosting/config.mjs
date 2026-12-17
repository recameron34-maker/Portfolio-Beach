/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by Workers and Node tests, with JSDoc contracts */
// Only the operator's configured mapping can become a live Dataverse query.
const identifier = /^[a-z][a-z0-9_]{0,119}$/i;
const guid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const environment = /^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.crm[0-9]*\.dynamics\.com$/;
export const patterns = {
  identifier: identifier.source,
  guid: guid.source,
  environment: environment.source,
};
export const fields = ['id', 'name', 'vehicle', 'cost', 'fairValue', 'currency', 'asOf'];
/** @param {string | undefined} raw Private Worker environment binding. */
export function configuration(raw) {
  if (!raw) return null;
  const value = JSON.parse(raw);
  const { tenant, client, origin, table, columns } = value;
  if (
    Object.keys(value).length !== 5 ||
    typeof tenant !== 'string' ||
    typeof client !== 'string' ||
    !guid.test(tenant) ||
    !guid.test(client) ||
    typeof origin !== 'string' ||
    !environment.test(origin) ||
    typeof table !== 'string' ||
    !identifier.test(table) ||
    !columns ||
    Object.keys(columns).length !== fields.length ||
    fields.some((key) => typeof columns[key] !== 'string' || !identifier.test(columns[key])) ||
    new Set(fields.map((key) => columns[key].toLowerCase())).size !== fields.length
  )
    throw Error('Invalid Dataverse configuration');
  return {
    tenant,
    client,
    origin,
    table,
    columns: Object.fromEntries(fields.map((key) => [key, columns[key]])),
  };
}
export const sample = {
  table: 'lab_peholding',
  columns: {
    id: 'lab_holdingid',
    name: 'lab_name',
    vehicle: 'lab_vehicle',
    cost: 'lab_costusd',
    fairValue: 'lab_fairvalueusd',
    currency: 'lab_currency',
    asOf: 'lab_asof',
  },
};
