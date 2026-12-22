/** Node's util, with what Nest asks of it: what kind of value something is, and how to show it. */

export const types = {
  isUint8Array: (value: unknown): boolean => value instanceof Uint8Array,
  isTypedArray: (value: unknown): boolean =>
    ArrayBuffer.isView(value) && !(value instanceof DataView),
  // Memory shared between threads has no name in a page that is not set apart from other sites.
  isAnyArrayBuffer: (value: unknown): boolean =>
    value instanceof ArrayBuffer ||
    Object.prototype.toString.call(value) === '[object SharedArrayBuffer]',
  isPromise: (value: unknown): boolean => value instanceof Promise,
};

/** For the text of an error only, so it is not laid out as Node lays it out. */
export function inspect(value: unknown): string {
  return typeof value === 'string' ? `'${value}'` : (JSON.stringify(value) ?? String(value));
}
