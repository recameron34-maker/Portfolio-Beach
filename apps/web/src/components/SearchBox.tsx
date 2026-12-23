import { useEffect, useId, useMemo, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dialog, DialogSurface, Input } from '@fluentui/react-components';
import { Dismiss20Regular, Search16Regular, Search20Regular } from '@fluentui/react-icons';
import { DOCUMENT_TEXT_SEARCHED } from '@pb/contracts';
import { searchQuery } from '../app/queries.js';
import { useFocusBack } from '../lib/focus-back.js';
import { plural } from '../lib/format.js';
import { isBehind } from '../lib/pages.js';
import { usePaused } from '../lib/paused.js';
import { hitGroups } from '../lib/search.js';
import type { Hit, HitGroup, Place } from '../lib/search.js';
import { dialogSurfaceMotion, useReducedMotion } from './motion.js';

/*
 * The one search of the portal (docs/06 section 2, decision 0041 D31), on every page: opened from
 * the top bar, with "/" or with Ctrl K, and used from the keyboard alone if one likes.
 */

/** How many characters a search starts from; one letter finds most of a book. */
const FEWEST = 2;
/** How long the words stand still before the portal is asked. */
const PAUSE_MS = 200;

/** Whether what is typed there goes into a field. */
const isField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** "/" outside a field, Ctrl K (Cmd K on a Mac) anywhere, and neither over an open dialog. */
function opens(event: globalThis.KeyboardEvent): boolean {
  const command = event.ctrlKey || event.metaKey;
  const asked =
    event.key === '/'
      ? !command && !event.altKey && !isField(event.target)
      : command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k';
  return asked && document.querySelector('[role="dialog"], [role="alertdialog"]') === null;
}

/** One line of the results: a record, or the list of all of a kind. */
interface Line {
  id: string;
  place: Place;
}

function statusOf(q: string, behind: boolean, groups: readonly HitGroup[] | null): string {
  if (q.length < FEWEST) return '';
  if (behind || groups === null) return 'Searching';
  const found = groups.reduce((sum, group) => sum + group.total, 0);
  return found === 0 ? `Nothing starts with "${q}"` : plural(found, 'result');
}

export function SearchBox({
  roles,
  narrow,
}: {
  roles: readonly string[];
  narrow: boolean;
}): ReactNode {
  const [open, setOpen] = useState(false);
  // The last search is there again when the box is opened, marked so that typing replaces it.
  const [words, setWords] = useState('');
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (!opens(event)) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      {narrow ? (
        <Button
          className="pb-topbar-icon"
          appearance="subtle"
          icon={<Search20Regular />}
          aria-label="Search"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        />
      ) : (
        <Button
          className="pb-search-open"
          size="small"
          appearance="outline"
          icon={<Search16Regular />}
          aria-haspopup="dialog"
          aria-keyshortcuts="/ Control+K Meta+K"
          title="Search everything (press / or Ctrl K)"
          onClick={() => setOpen(true)}
        >
          Search <kbd aria-hidden="true">/</kbd>
        </Button>
      )}
      {open ? (
        <SearchDialog
          roles={roles}
          words={words}
          onWords={setWords}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

interface PanelProps {
  roles: readonly string[];
  words: string;
  onWords: (words: string) => void;
  onClose: () => void;
}

/**
 * On the page only while it is open: Fluent's focus manager sets two hidden stops for the Tab key
 * around every page that has a dialog, open or not.
 */
function SearchDialog(props: PanelProps): ReactNode {
  const { onClose } = props;
  const motion = dialogSurfaceMotion(useReducedMotion());
  useFocusBack();
  return (
    <Dialog
      open
      onOpenChange={(_e, data) => {
        if (!data.open) onClose();
      }}
      surfaceMotion={motion}
    >
      <DialogSurface
        className="pb-dialog pb-search"
        backdrop={{ className: 'pb-dialog-backdrop' }}
        aria-label="Search"
      >
        <SearchPanel {...props} />
      </DialogSurface>
    </Dialog>
  );
}

function SearchPanel({ roles, words, onWords, onClose }: PanelProps): ReactNode {
  const id = useId();
  const typed = words.trim();
  const q = usePaused(typed, PAUSE_MS);
  const asking = q.length >= FEWEST;
  const answer = useQuery({
    ...searchQuery(q),
    enabled: asking,
    placeholderData: keepPreviousData,
  });
  const groups = useMemo(
    () =>
      asking && answer.data !== undefined
        ? hitGroups(answer.data.groups, answer.data.q, roles)
        : null,
    [asking, answer.data, roles],
  );
  const lines = useMemo(() => linesOf(groups ?? []), [groups]);
  const [at, setAt] = useState<{ of: readonly Line[]; index: number }>({ of: lines, index: 0 });
  // New results start from their first line again.
  if (at.of !== lines) setAt({ of: lines, index: 0 });
  // What is listed can still be of the words before; Enter opens none of those.
  const behind = q !== typed || isBehind(answer);
  const active = behind ? undefined : lines[at.of === lines ? at.index : 0];
  const optionId = (line: string): string => `${id}-${line}`;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active !== undefined) document.getElementById(optionId(active.id))?.click();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (lines.length === 0) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = (at.index + step + lines.length) % lines.length;
    setAt({ of: lines, index: next });
    const line = lines[next];
    if (line !== undefined)
      document.getElementById(optionId(line.id))?.scrollIntoView({ block: 'nearest' });
  };
  const option = (line: string): OptionProps => ({
    id: optionId(line),
    active: active?.id === line,
    onPoint: () => {
      const index = lines.findIndex((l) => l.id === line);
      if (index >= 0) setAt({ of: lines, index });
    },
    onOpen: onClose,
  });
  const listed = groups !== null && groups.length > 0;
  return (
    <div className="pb-search-panel">
      <div className="pb-search-head">
        <Input
          className="pb-search-words"
          size="large"
          type="search"
          role="combobox"
          aria-label="Search"
          aria-expanded={listed}
          aria-controls={`${id}-results`}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          {...(active === undefined ? {} : { 'aria-activedescendant': optionId(active.id) })}
          contentBefore={<Search20Regular />}
          placeholder="A name, a number, a word of a document"
          value={words}
          onFocus={(event) => event.target.select()}
          onChange={(_e, data) => onWords(data.value)}
          onKeyDown={onKeyDown}
        />
        <Button
          className="pb-topbar-icon"
          appearance="subtle"
          icon={<Dismiss20Regular />}
          aria-label="Close the search"
          onClick={onClose}
        />
      </div>
      <p className="pb-search-status" role="status">
        {answer.isError ? 'The search could not be done.' : statusOf(typed, behind, groups)}
        {answer.isError ? (
          <Button size="small" disabled={answer.isFetching} onClick={() => void answer.refetch()}>
            Search again
          </Button>
        ) : null}
      </p>
      <div
        className="pb-search-results"
        id={`${id}-results`}
        role="listbox"
        aria-label="Results"
        aria-busy={answer.isFetching}
        hidden={!listed}
      >
        {(groups ?? []).map((group) => (
          <Group key={group.kind} id={id} group={group} option={option} />
        ))}
      </div>
      <p className="pb-search-note">
        {`Every word is matched by how it begins. A note is found by all it says, a document by its title, its file name and the first ${DOCUMENT_TEXT_SEARCHED.toLocaleString('en-US')} characters of its text.`}
      </p>
    </div>
  );
}

const linesOf = (groups: readonly HitGroup[]): Line[] =>
  groups.flatMap((group) => [
    ...group.hits.flatMap(({ id, place }) =>
      place === null ? [] : [{ id: `${group.kind}-${id}`, place }],
    ),
    ...(group.all === null ? [] : [{ id: `${group.kind}-all`, place: group.all.place }]),
  ]);

interface OptionProps {
  id: string;
  active: boolean;
  onPoint: () => void;
  onOpen: () => void;
}

function Group({
  id,
  group,
  option,
}: {
  id: string;
  group: HitGroup;
  option: (line: string) => OptionProps;
}): ReactNode {
  const heading = `${id}-${group.kind}-heading`;
  return (
    <div role="group" aria-labelledby={heading} className="pb-search-group">
      <div id={heading} className="pb-search-heading">
        {group.heading}
        {group.total > group.hits.length && group.all === null
          ? `, ${group.hits.length} of ${group.total} shown`
          : ''}
      </div>
      {group.hits.map((hit) => (
        <HitLine key={hit.id} hit={hit} {...option(`${group.kind}-${hit.id}`)} />
      ))}
      {group.all === null ? null : (
        <OptionLink place={group.all.place} {...option(`${group.kind}-all`)}>
          <span className="pb-search-all">{group.all.words}</span>
        </OptionLink>
      )}
    </div>
  );
}

function HitLine({ hit, ...option }: { hit: Hit } & OptionProps): ReactNode {
  const words = (
    <>
      <span className="pb-search-name">{hit.name}</span>
      {hit.detail === '' ? null : <span className="pb-search-detail">{hit.detail}</span>}
    </>
  );
  // Found, but on no page this person can open: said, never a link that leads nowhere.
  return hit.place === null ? (
    <div className="pb-search-line" role="option" aria-selected={false} aria-disabled="true">
      {words}
    </div>
  ) : (
    <OptionLink place={hit.place} {...option}>
      {words}
    </OptionLink>
  );
}

function OptionLink({
  place,
  id,
  active,
  onPoint,
  onOpen,
  children,
}: { place: Place; children: ReactNode } & OptionProps): ReactNode {
  return (
    <Link
      // One component for every page a hit leads to, so its params and search are not the types'.
      to={place.to as never}
      params={place.params as never}
      search={(place.search ?? {}) as never}
      id={id}
      role="option"
      aria-selected={active}
      tabIndex={-1}
      className="pb-search-line"
      onMouseMove={active ? undefined : onPoint}
      onClick={onOpen}
    >
      {children}
    </Link>
  );
}
