import type { RecordKey } from '@pb/contracts';

/*
 * The part of a page an address asks for. A comment that names somebody leads them to what was
 * said and not to the top of a long page: the comments of the record a page is about, or those of
 * one line in it.
 */

/** The comments of the record a page is about. */
export const COMMENTS = 'comments';

/** The comments of a record that stands in a list of its owner's page, such as a diligence task. */
export const commentsOn = ({ id }: Pick<RecordKey, 'id'>): string => `${COMMENTS}-${id}`;

/**
 * Whether the address asks for this part. The private portal keeps the whole address after a "#",
 * so the part is what stands after the last one.
 */
export const isAskedFor = (part: string): boolean =>
  window.location.hash.split('#').at(-1) === part;
