/**
 * `@pb/xlsx/opc`: what a reader or writer of another Office file needs beside the zip and XML
 * layer of `@pb/xlsx/package` (decision 0031, D22): the parts of a file under one byte budget,
 * its relationships, the helpers that walk a parsed part, the rule for the characters XML
 * carries, and what a writer shares: the content types and relationships parts, the rule for one
 * line of text and the checks of an input. One home, so the document and deck packages copy none
 * of it. Like the main entry it imports no runtime module.
 */
export {
  partReader,
  readRelationships,
  relationshipsPathOf,
  resolvePartPath,
  type PartLimits,
  type Relationship,
} from './read.js';
export {
  attribute,
  childElements,
  firstChild,
  isElement,
  isXmlChar,
  localName,
  textOf,
} from './xml.js';
export { decodeUtf8 } from './bytes.js';
export { XML_DECLARATION } from './styles.js';
export {
  NS_RELATIONSHIPS_DOCUMENT,
  contentTypesXml,
  isRecord,
  isWhole,
  oneLineProblem,
  relationshipsXml,
} from './parts.js';
