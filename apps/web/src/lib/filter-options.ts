/** One thing a filter can be set to. */
export interface FilterOption {
  value: string;
  label: string;
}

/** A to Z whatever the case, by code point so every browser agrees on the order. */
export function byLabel(a: FilterOption, b: FilterOption): number {
  const x = a.label.toLowerCase();
  const y = b.label.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
}

/** Each value once, with the first words it came with. */
export function distinct(options: readonly FilterOption[]): FilterOption[] {
  const seen = new Map<string, FilterOption>();
  for (const option of options) if (!seen.has(option.value)) seen.set(option.value, option);
  return [...seen.values()];
}
