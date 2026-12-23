/**
 * The text a valuation lock hash covers (docs/18 section 1, SEC-9.3): the version's identity,
 * its method, its method inputs and its value. The API hashes it with node:crypto and the static
 * preview with SubtleCrypto, both SHA-256 as lowercase hex, so a lock computed on one side
 * verifies on the other. The text is canonical JSON: keys sorted at every depth, no spaces,
 * values JSON-encoded, so the same content always gives the same bytes whatever built it and
 * whatever order a store (a jsonb column orders keys by length first) hands it back in.
 */

/**
 * JSON with sorted keys at every depth and no spaces, so the same content always hashes the
 * same. Keys sort by UTF-16 code unit (the default of Array.prototype.sort, the same in Node and
 * in a browser); a list keeps its order, since that is content. The value must be what JSON can
 * carry (text, a finite number, a boolean, null, a list, a plain record): anything else, an
 * undefined entry included, is a TypeError, so nothing ambiguous ever takes part in a hash.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonicalJson: a number must be finite');
    return JSON.stringify(value);
  }
  if (Array.isArray(value))
    return `[${(value as readonly unknown[]).map((item) => canonicalJson(item)).join(',')}]`;
  // A plain record from any realm (a parsed body, a jsonb column); a Date or a Map is not one.
  if (typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]') {
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  throw new TypeError(`canonicalJson: ${typeof value} is not a JSON value`);
}

/** What the lock hash covers: the version's identity, its method, its inputs and its value. */
export interface ValuationLockInputs {
  investmentId: string;
  periodEnd: string;
  version: number;
  method: string;
  fairValue: string;
  /**
   * The currency of the value, which takes part where it is not US dollars: a value in euros can
   * then never be read as one in dollars, and every lock made before there was another currency
   * keeps the text it was made over. Left out means US dollars, as on a board row.
   */
  currency?: string | undefined;
  /**
   * The method inputs as stored (mon.valuation.inputs): any JSON value, a record of names to
   * numbers or text when the API wrote it. Null means none, an empty record in the text.
   * Required: a board row (ValuationRow) does not carry them, so a caller holding only the row
   * passes the version's inputs beside it (the detail carries them, valuationDetail.inputs) and
   * a version with none says so with an empty record, never by leaving the field out.
   */
  inputs: unknown;
}

/**
 * The exact text the lock hash is computed over. Only these six fields take part, and the
 * currency of a value that is not in US dollars: a record with more fields (a ValuationDetail,
 * or a ValuationRow with its inputs beside it) can be passed as it is, and the rest is ignored.
 */
export function valuationLockText(version: ValuationLockInputs): string {
  const { investmentId, periodEnd, method, fairValue, currency = 'USD' } = version;
  return canonicalJson({
    ...(currency === 'USD' ? {} : { currency }),
    investmentId,
    periodEnd,
    version: version.version,
    method,
    inputs: version.inputs ?? {},
    fairValue,
  });
}
