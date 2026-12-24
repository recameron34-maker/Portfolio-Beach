/*
 * A vehicle that holds one company carries its name (decision 0041, D51): the title "Sample Water
 * Testing CV, quarter ended 30 September 2026" names the vehicle, and "Sample Water Testing" beside
 * it is no shorter name of that vehicle but the company in it.
 */

const OF_ONE_ASSET =
  /^,? (?:cv|spv|continuation (?:vehicle|fund))(?: (?:[ivx]{1,5}|\d{1,2}))?(?:,? l\.?p\.?)?$/i;

/** Whether a name is that of the one company a vehicle holds, going by what the vehicle is called. */
export const isAssetOf = (name: string, vehicle: string): boolean =>
  vehicle.toLowerCase().startsWith(name.toLowerCase()) &&
  OF_ONE_ASSET.test(vehicle.slice(name.length));
