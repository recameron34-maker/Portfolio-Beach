import { foldAccents } from '../linking.js';
import { isOurs } from './contents.js';

/*
 * Who invests with us, by the form of a name (decision 0041, D51): "Sample Teachers Pension Plan",
 * "Demo University Endowment". Such a name is no sponsor's and no company anybody invested in. One
 * word can stand in the name of a company as well ("Trial Pension Services"), so it takes the words
 * around it.
 */
const CLIENT_FORM: readonly RegExp[] = [
  /\b(?:pensions?|retirement|superannuation|provident|benefits?|welfare) (?:plans?|funds?|schemes?|systems?|trusts?|boards?|associations?|reserves?)\b/,
  /\bteachers\b(?! (?:college|online|software))|\b(?:municipal|public|state|county|city|federal|civil) (?:employees|workers|servants)\b|\bfirefighters\b/,
  /\b(?:endowments?|foundation|family office|superannuation|sovereign wealth(?: fund)?)(?:,? (?:inc|trust|ltd|limited|llc|lp)\.?)?$/,
  /\b(?:life|mutual|insurance|assurance|reinsurance) (?:insurance |assurance )?(?:company|society|co)\b/,
  /\b(?:life|mutual) (?:insurance|assurance|reinsurance)$/,
  /\bpensions?$/,
  /\b(?:pensionskasse|pensionsfonds|versorgungswerk|versorgungsanstalt|stiftung|pensioenfonds|fonds de pension|caisse de retraite|fondation)\b/,
];

/** Whether a name has the form of an investor in our vehicles, and not of a vehicle of ours for one. */
export function isClientLike(name: string): boolean {
  const plain = foldAccents(name).trim();
  return !isOurs(name) && CLIENT_FORM.some((form) => form.test(plain));
}
