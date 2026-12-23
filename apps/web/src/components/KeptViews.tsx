import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
} from '@fluentui/react-components';
import { Link } from '@tanstack/react-router';
import type { KeptView } from '@pb/contracts';
import { describeActionError } from '../app/mutations.js';
import { useFocusBack } from '../lib/focus-back.js';
import { searchOfView, useKeepsViews, usePageViews, useViewCommand } from '../lib/kept-views.js';
import type { ViewCommand } from '../lib/kept-views.js';
import { dialogSurfaceMotion, useReducedMotion } from './motion.js';

/** How many stand in the row before the rest is folded away. */
const IN_SIGHT = 8;
const LONGEST_NAME = 80;

/**
 * The views that are kept of a page, above its list (decision 0041, D31): the whole list, the
 * reader's own views and the ones the team shares, the open one marked. Nothing stands there while
 * no view is kept.
 */
export function KeptViews({ page }: { page: string }): ReactNode {
  const { views, open, filters, whole } = usePageViews(page);
  const keeps = useKeepsViews();
  const [isWhole, setIsWhole] = useState(false);
  const [isChanging, setIsChanging] = useState(false);
  if (views === undefined || views.length === 0) return null;
  const inSight = isWhole ? views : views.slice(0, IN_SIGHT);
  // The open view is always in sight.
  const shown = open === undefined || inSight.includes(open) ? inSight : [...inSight, open];
  const here = Object.keys(filters).length === 0 && open === undefined;
  return (
    <div className="pb-views">
      <nav aria-label="Views of this list">
        <ViewLink page={page} search={whole} isOpen={here}>
          All
        </ViewLink>
        {shown.map((view) => (
          <ViewLink
            key={view.id}
            page={page}
            search={searchOfView(view)}
            isOpen={view.id === open?.id}
          >
            {view.name}
            {view.keptBy === null ? null : <span className="pb-meta"> by {view.keptBy}</span>}
          </ViewLink>
        ))}
      </nav>
      {views.length === shown.length ? null : (
        <Button size="small" appearance="subtle" onClick={() => setIsWhole(true)}>
          {views.length - shown.length} more
        </Button>
      )}
      {open === undefined || !keeps ? null : (
        <Button size="small" appearance="subtle" onClick={() => setIsChanging(true)}>
          Change this view
        </Button>
      )}
      {open === undefined || open.leftOut === 0 ? null : (
        <p className="pb-meta">
          {open.leftOut === 1
            ? 'One filter of this view names a record you may not see, so the list is shown without it.'
            : `${open.leftOut} filters of this view name records you may not see, so the list is shown without them.`}
        </p>
      )}
      {isChanging && open !== undefined ? (
        <ViewDialog
          title={open.keptBy === null ? 'Change this view' : open.name}
          page={page}
          view={open}
          onClose={() => setIsChanging(false)}
        />
      ) : null}
    </div>
  );
}

function ViewLink({
  page,
  search,
  isOpen,
  children,
}: {
  page: string;
  search: Record<string, string | number>;
  isOpen: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <Link
      to={page}
      // One row of links for every page, so no single route types their search.
      search={search as never}
      activeOptions={{ exact: true, includeSearch: true }}
      resetScroll={false}
      {...(isOpen ? { 'aria-current': 'page' as const } : {})}
    >
      {children}
    </Link>
  );
}

/** Offers to keep what the address says, once it says something no view does. */
export function KeepView({ page }: { page: string }): ReactNode {
  const { views, open, filters } = usePageViews(page);
  const keeps = useKeepsViews();
  const [isKeeping, setIsKeeping] = useState(false);
  const isKnown = open !== undefined || Object.keys(filters).length === 0;
  if (views === undefined || isKnown || !keeps) return null;
  return (
    <>
      <Button appearance="subtle" onClick={() => setIsKeeping(true)}>
        Keep this view
      </Button>
      {isKeeping ? (
        <ViewDialog
          title="Keep this view"
          page={page}
          filters={filters}
          own={views.filter((view) => view.keptBy === null)}
          onClose={() => setIsKeeping(false)}
        />
      ) : null}
    </>
  );
}

const nameKey = (name: string): string => name.trim().toLowerCase();

/** The name of a view, who has it and whether it comes first: of a new one, or of the one that is open. */
function ViewDialog({
  title,
  page,
  view,
  filters = {},
  own = [],
  onClose,
}: {
  title: string;
  page: string;
  view?: KeptView | undefined;
  filters?: Readonly<Record<string, string>>;
  own?: readonly KeptView[];
  onClose: () => void;
}): ReactNode {
  const command = useViewCommand();
  const [name, setName] = useState(view?.name ?? '');
  const [saidShared, setShared] = useState<boolean>();
  const [saidFirst, setFirst] = useState<boolean>();
  const [isTouched, setIsTouched] = useState(false);
  const motion = dialogSurfaceMotion(useReducedMotion());
  useFocusBack();
  const isMine = view === undefined || view.keptBy === null;
  const isNamed = name.trim() !== '';
  const same = own.find((kept) => nameKey(kept.name) === nameKey(name));
  // What the person says nothing of stays as it was, of a view this one takes the place of too.
  const was = view ?? same;
  const shared = saidShared ?? was?.shared ?? false;
  const first = saidFirst ?? was?.first ?? false;
  const send = (what: ViewCommand): void => command.mutate(what, { onSuccess: onClose });
  const submit = (): void => {
    if (!isNamed) {
      setIsTouched(true);
      return;
    }
    if (view !== undefined)
      send({
        do: 'change',
        id: view.id,
        first,
        ...(isMine ? { name: name.trim(), shared } : {}),
      });
    else if (same !== undefined)
      send({ do: 'change', id: same.id, name: name.trim(), filters, shared, first });
    else send({ do: 'keep', page, name: name.trim(), filters, shared, first });
  };
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_event, { open }) => {
        if (!open) onClose();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <DialogBody>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent className="pb-dialog-content">
              {isMine ? (
                <>
                  {view === undefined ? (
                    <p className="pb-meta">
                      Keeps the search, the filters and the order you set. The rows stay as current
                      as the list.
                    </p>
                  ) : null}
                  <Field
                    label="Name"
                    required
                    {...(isTouched && !isNamed
                      ? {
                          validationState: 'error' as const,
                          validationMessage: 'Give the view a name.',
                        }
                      : same === undefined
                        ? {}
                        : { hint: 'You keep a view under this name. This one takes its place.' })}
                  >
                    <Input
                      value={name}
                      maxLength={LONGEST_NAME}
                      onChange={(_event, { value }) => setName(value)}
                    />
                  </Field>
                  <Checkbox
                    label="Share it with the team"
                    checked={shared}
                    onChange={(_event, { checked }) => setShared(checked === true)}
                  />
                  {shared ? (
                    <p className="pb-meta">
                      Everyone sees its name and what it filters by, and the rows their own role may
                      read.
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="pb-meta">{view.keptBy} keeps this view for the team.</p>
              )}
              <Checkbox
                label="Show it first when I open this page"
                checked={first}
                onChange={(_event, { checked }) => setFirst(checked === true)}
              />
              {command.error === null ? null : (
                <p role="alert" className="pb-notice pb-notice-bad">
                  {describeActionError(command.error)}
                </p>
              )}
            </DialogContent>
            <DialogActions>
              {view !== undefined && isMine ? (
                <Button
                  appearance="subtle"
                  disabled={command.isPending}
                  onClick={() => send({ do: 'remove', id: view.id })}
                >
                  {view.shared ? 'Remove for everyone' : 'Remove'}
                </Button>
              ) : null}
              <Button appearance="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" appearance="primary" disabled={command.isPending}>
                {view !== undefined ? 'Save' : same === undefined ? 'Keep' : 'Replace'}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}
