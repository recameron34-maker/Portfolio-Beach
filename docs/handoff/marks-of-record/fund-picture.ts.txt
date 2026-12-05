import type { PictureKind } from './palette.js';

/** A vehicle's stamp picture by its type: the picture says what kind of vehicle it is. */
export function pictureFor(vehicleType: string): PictureKind {
  const code = vehicleType.replace(/^vehicle_type\./, '');
  switch (code) {
    case 'primary_program':
      return 'sand-dollar';
    case 'co_invest':
    case 'co_invest_fund':
      return 'spyglass';
    case 'cv':
      return 'cairn';
    case 'private_credit':
    case 'credit_fund':
      return 'sunset';
    case 'client_sma':
      return 'quiver';
    default:
      return 'plain';
  }
}
