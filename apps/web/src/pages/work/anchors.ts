import { useEffect } from 'react';
import type { RecordKey } from '@pb/contracts';

/*
 * The part of a page an address asks for. A comment that names somebody leads them to what was
 * said and not to the top of a long page: the comments of the record a page is about, or those of
 * one line in it. A line of My work leads to the part of a deal its step is taken on.
 */

/** The comments of the record a page is about. */
export const COMMENTS = 'comments';

/** The comments of a record that stands in a list of its owner's page, such as a diligence task. */
export const commentsOn = ({ id }: Pick<RecordKey, 'id'>): string => `${COMMENTS}-${id}`;

/** The private portal keeps the whole address after a "#", so the part is what stands after the last one. */
const askedPart = (): string => window.location.hash.split('#').at(-1) ?? '';

/** Whether the address asks for this part. */
export const isAskedFor = (part: string): boolean => askedPart() === part;

/**
 * Brings the part the address asks for into view once it is read: it comes after the page does, so
 * the address cannot lead to it by itself.
 */
export function useAskedPart(isRead: boolean): void {
  useEffect(() => {
    if (isRead) document.getElementById(askedPart())?.scrollIntoView({ block: 'start' });
  }, [isRead]);
}
