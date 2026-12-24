/**
 * This computer in another time zone. The process of a test has one zone and cannot take another,
 * so the computer is made to say it is somewhere else. The pages ask once and keep the answer, so
 * this comes before the first of them is loaded; what it answers sets the computer back.
 */
export function computerIn(zone: string): () => void {
  const formats = Intl.DateTimeFormat.prototype;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
  const said = formats.resolvedOptions;
  formats.resolvedOptions = function (this: Intl.DateTimeFormat) {
    return { ...said.call(this), timeZone: zone };
  };
  return () => {
    formats.resolvedOptions = said;
  };
}
