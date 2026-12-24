import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Notice } from '../../components/ui.js';
import { takeBacksQuery } from './api.js';
import { count } from './book.js';
import { useMay } from './may.js';

/** What somebody asked to take back and nobody has decided on yet: it is found from here. */
export function TakeBacksWaiting(): ReactNode {
  const mayOpen = useMay('open');
  const items = useQuery({ ...takeBacksQuery, enabled: mayOpen }).data?.items ?? [];
  if (items.length === 0) return null;
  const one = items.length === 1;
  return (
    <Notice tone="watch" testId="take-backs-waiting">
      {count(items.length)} {one ? 'request' : 'requests'} to take something back{' '}
      {one ? 'waits' : 'wait'} for a decision:{' '}
      {items.map(({ fileId, fileName }, at) => (
        <Fragment key={fileId}>
          {at === 0 ? '' : ', '}
          <Link to="/data/files/$id" params={{ id: fileId }}>
            {fileName}
          </Link>
        </Fragment>
      ))}
      .
    </Notice>
  );
}
