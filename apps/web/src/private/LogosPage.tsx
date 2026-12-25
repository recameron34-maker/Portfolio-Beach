import { useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Field } from '@fluentui/react-components';
import { LogoContext } from '../components/record-logos.js';
import type { LogoKind } from '../components/record-logos.js';
import { RecordLogo } from '../components/RecordLogo.js';
import { TableWrap } from '../components/TableWrap.js';
import { Card, PageHeader, PageSkeleton, SectionHeader } from '../components/ui.js';
import { joinList } from '../lib/format.js';
import { everyRecordQuery } from '../pages/book/api.js';
import { Folded } from '../pages/book/Folded.js';
import { nameOf } from '../pages/book/names.js';
import { ChooseLogo, FoundLogo } from './ChooseLogo.js';
import { useDesk, useDeskView } from './desk-context.js';
import { checkLogoFile } from './logo-file.js';
import { fileNames, logoKey } from './logo-match.js';
import { LogoShelf } from './logos.js';
import type { LogoStand } from './logos.js';
import { ownLogo } from './own-logo.js';
import { PictureError } from './logo-picture.js';
import { RefusedError } from './server.js';
import type { FirmLogo, LogoSaid } from './server.js';
import { Said, Unread } from './team-parts.js';
import type { Outcome } from './team-parts.js';
import { useAction } from './use-action.js';
import { useLogos } from './use-logos.js';
import { momentOf } from './words.js';
import './private.css';

/** A sponsor or a company on record, and where its logo stands. */
interface Named {
  kind: LogoKind;
  name: string;
  stand: LogoStand;
}
type Say = (said: Outcome | null) => void;
/** What a person says of names, with the words for when it is kept. */
interface Word {
  picks: LogoSaid[];
  done: string;
}

const formatCount = (count: number): string => count.toLocaleString('en-US');
/** "1 logo", "1,204 companies". */
const counted = (count: number, one: string, many = `${one}s`): string =>
  `${formatCount(count)} ${count === 1 ? one : many}`;

const KIND_WORDS: Record<LogoKind, string> = { sponsor: 'Sponsor', company: 'Company' };
/** So many lines are looked at in place; a longer list is folded, with its number in front. */
const SHOWN_IN_PLACE = 12;
const NO_WORKBOOK = { none: 'kept by the site and not by the book' } as const;

/** The names on record with what stands beside them, by name. */
function useNamed(shelf: LogoShelf | null): Named[] | null {
  const sponsors = useQuery(everyRecordQuery('sponsor'));
  const companies = useQuery(everyRecordQuery('company'));
  if (shelf === null || sponsors.data === undefined || companies.data === undefined) return null;
  const of = (kind: LogoKind, names: string[]): Named[] =>
    [...new Set(names)].map((name) => ({ kind, name, stand: shelf.stand(kind, name) }));
  return [
    ...of(
      'sponsor',
      sponsors.data.map((record) => nameOf('sponsor', record)),
    ),
    ...of(
      'company',
      companies.data.map((record) => nameOf('company', record)),
    ),
  ].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** The file that logos are looked up in: added once, and again when there is a newer one. */
function LogoFileCard({ library, say }: { library: FirmLogo | null; say: Say }): ReactNode {
  const { server } = useDesk();
  const add = useAction(
    say,
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const has = await checkLogoFile(bytes);
      await server.giveLogos(bytes);
      return has;
    },
    ({ managers, companies }) =>
      `The file is in. It has the logos of ${counted(managers, 'manager')} and ${counted(companies, 'company', 'companies')}.`,
  );
  return (
    <Card>
      <SectionHeader>The file of logos</SectionHeader>
      <p className="pb-meta">
        {library === null
          ? 'You were given one file with the logos of managers and of the companies they show. Add it once: every sponsor and company it knows by name has its logo from then on, and so has every one you add later. A fund shows the logo of its sponsor.'
          : `Added by ${library.by}, ${momentOf(library.at)}. Names are matched here in the portal, and none is sent anywhere.`}
      </p>
      <Field
        className="pb-team-file"
        label={library === null ? 'File of logos' : 'Add a newer file of logos'}
        hint={
          add.busy
            ? 'The file is on its way. Stay on this page: on a slow line it takes a few minutes.'
            : 'The ZIP file as you were given it.'
        }
      >
        {(control) => (
          <input
            {...control}
            className="pb-file"
            type="file"
            accept=".zip"
            // Switched off for real, the browser would take the keyboard off it.
            aria-disabled={add.busy}
            onClick={(event) => {
              if (add.busy) event.preventDefault();
            }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // The same file can be chosen again after a refusal.
              event.target.value = '';
              if (file !== undefined) add.run(file);
            }}
          />
        )}
      </Field>
    </Card>
  );
}

function Likely({
  rows,
  tell,
  busy,
}: {
  rows: Named[];
  tell: (word: Word) => void;
  busy: boolean;
}) {
  const asked = rows.flatMap(({ kind, name, stand }) =>
    stand.is === 'asked' ? [{ kind, name, record: logoKey(kind, name) ?? '', stand }] : [],
  );
  if (asked.length === 0) return null;
  const first = asked.flatMap(({ record, stand }) =>
    stand.match.found.slice(0, 1).map(({ piece }) => ({ record, picture: piece })),
  );
  return (
    <Card>
      <SectionHeader
        actions={
          asked.length < 2 ? null : (
            <Button
              disabledFocusable={busy}
              onClick={() => {
                tell({ picks: first, done: `${counted(first.length, 'logo')} added.` });
              }}
            >
              {`Yes to all ${formatCount(asked.length)}`}
            </Button>
          )
        }
      >
        {`Please look at ${counted(asked.length, 'logo')}`}
      </SectionHeader>
      <p className="pb-meta">
        These are likely, and the name alone does not prove them. If all look right, one press takes
        them all.
      </p>
      <TableWrap label="Likely logos" file={NO_WORKBOOK}>
        <table className="pb-table" aria-label="Likely logos">
          <thead>
            <tr>
              <th>Your record</th>
              <th>In the file</th>
              <th aria-label="What to do" />
            </tr>
          </thead>
          <tbody>
            {asked.map(({ kind, name, record, stand }) =>
              stand.match.found.map((found, at) => (
                <tr key={`${record} ${found.piece}`}>
                  <td>
                    {at === 0 ? (
                      <>
                        <strong>{name}</strong>
                        <span className="pb-logo-sub">{KIND_WORDS[kind]}</span>
                      </>
                    ) : (
                      <span className="pb-logo-sub">or</span>
                    )}
                  </td>
                  <td>
                    <FoundLogo found={found} />
                  </td>
                  <td className="pb-logo-do">
                    <Button
                      size="small"
                      appearance="primary"
                      disabledFocusable={busy}
                      aria-label={`Yes, use it: ${name}`}
                      onClick={() => {
                        tell({
                          picks: [{ record, picture: found.piece }],
                          done: `${name} has its logo.`,
                        });
                      }}
                    >
                      Yes, use it
                    </Button>
                    {at > 0 ? null : (
                      <Button
                        size="small"
                        disabledFocusable={busy}
                        aria-label={`No: ${name}`}
                        onClick={() => {
                          tell({
                            picks: [{ record, picture: null }],
                            done: `${name} stays without a logo.`,
                          });
                        }}
                      >
                        No
                      </Button>
                    )}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

const howOf = (stand: LogoStand): string =>
  stand.is === 'said' ? `Chosen by ${stand.by}` : 'By name';

/** The names that have a logo, or those that have none, each with the way to change that. */
function Names({
  label,
  rows,
  onChoose,
  tell,
  busy,
}: {
  label: 'With a logo' | 'Without a logo';
  rows: Named[];
  /** Null for a person who may not change anything. */
  onChoose: ((named: Named) => void) | null;
  tell: (word: Word) => void;
  busy: boolean;
}): ReactNode {
  if (rows.length === 0) return null;
  const has = label === 'With a logo';
  const table = (
    <TableWrap label={label} tall file={NO_WORKBOOK}>
      <table className="pb-table" aria-label={label}>
        <thead>
          <tr>
            <th>Name</th>
            <th>Kind</th>
            {has ? <th>How it was found</th> : null}
            {onChoose === null ? null : <th aria-label="What to do" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((named) => {
            const { kind, name, stand } = named;
            return (
              <tr key={`${kind} ${name}`}>
                <td>
                  <span className="pb-logo-found">
                    {has ? <RecordLogo of={kind} name={name} /> : null}
                    <span>{name}</span>
                  </span>
                </td>
                <td>{KIND_WORDS[kind]}</td>
                {has ? <td>{howOf(stand)}</td> : null}
                {onChoose === null ? null : (
                  <td className="pb-logo-do">
                    <Button
                      size="small"
                      disabledFocusable={busy}
                      aria-label={`${has ? 'Another' : 'Add a logo'}: ${name}`}
                      onClick={() => {
                        onChoose(named);
                      }}
                    >
                      {has ? 'Another' : 'Add a logo'}
                    </Button>
                    {has ? (
                      <Button
                        size="small"
                        disabledFocusable={busy}
                        aria-label={`None: ${name}`}
                        onClick={() => {
                          tell({
                            picks: [{ record: logoKey(kind, name) ?? '', picture: null }],
                            done: `${name} has no logo now.`,
                          });
                        }}
                      >
                        None
                      </Button>
                    ) : null}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
  return rows.length <= SHOWN_IN_PLACE ? (
    <Card>
      <SectionHeader>{label}</SectionHeader>
      {table}
    </Card>
  ) : (
    <Card>
      <Folded title={label} about={formatCount(rows.length)}>
        {table}
      </Folded>
    </Card>
  );
}

/** So many names are said one by one. */
const NAMED = 8;
const namesOf = (names: readonly string[]): string =>
  joinList(
    names.length <= NAMED
      ? names
      : [...names.slice(0, NAMED), `${formatCount(names.length - NAMED)} more`],
  );

/** Pictures of their own, many at once: each is for the record its file is named after. */
function OwnPictures({ named }: { named: Named[] }): ReactNode {
  const { server } = useDesk();
  const [said, say] = useState<Outcome | null>(null);
  const [unused, setUnused] = useState<string | null>(null);
  const add = useAction(
    say,
    async (files: File[]) => {
      setUnused(null);
      const whose = fileNames(named);
      const given = new Map<Named, string>();
      const left: string[] = [];
      for (const file of files) {
        const record = whose(file.name);
        const picture =
          record === null || given.has(record)
            ? null
            : await ownLogo(server, file).catch((error: unknown) => {
                // One picture that does not open keeps none of the others back.
                if (error instanceof PictureError) return null;
                throw error;
              });
        if (record === null || picture === null) left.push(file.name);
        else given.set(record, picture);
      }
      const notUsed =
        left.length === 0
          ? null
          : `Not used: ${namesOf(left)}. A file is used when it opens as a picture and is named as a sponsor or company on record, one file for each.`;
      if (given.size === 0 && notUsed !== null) throw new RefusedError(notUsed);
      await server.pickLogos(
        [...given].map(([{ kind, name }, picture]) => ({
          record: logoKey(kind, name) ?? '',
          picture,
        })),
      );
      return { names: [...given.keys()].map(({ name }) => name), notUsed };
    },
    ({ names, notUsed }) => {
      setUnused(notUsed);
      return `${counted(names.length, 'logo')} added: ${namesOf(names)}.`;
    },
  );
  return (
    <Card>
      <SectionHeader>Pictures of your own</SectionHeader>
      <Said said={said} />
      {unused === null ? null : <p className="pb-meta">{unused}</p>}
      <Field
        className="pb-team-file"
        label="Many at once"
        hint={
          add.busy
            ? 'The pictures are on their way.'
            : 'Name each file as the sponsor or company it is for (Example Cedar Holdings.png), and choose them all together. For a single one, press Add a logo beside its name or on its own page.'
        }
      >
        {(control) => (
          <input
            {...control}
            className="pb-file"
            type="file"
            accept="image/*"
            multiple
            aria-disabled={add.busy}
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              // The same files can be chosen again after a refusal.
              event.target.value = '';
              if (files.length > 0 && !add.busy) add.run(files);
            }}
          />
        )}
      </Field>
    </Card>
  );
}

/** The logos of sponsors and companies (decision 0044): what was found, and what a person decides. */
export default function LogosPage(): ReactNode {
  const { server } = useDesk();
  const { seat } = useDeskView();
  const logos = useLogos();
  const shelf = useContext(LogoContext);
  const own = shelf instanceof LogoShelf ? shelf : null;
  const named = useNamed(own);
  const [said, say] = useState<Outcome | null>(null);
  const [choosing, setChoosing] = useState<Named | null>(null);
  const word = useAction(
    say,
    ({ picks }: Word) => server.pickLogos(picks),
    (_logos, { done }) => done,
  );
  const mayChange = seat.role !== 'reader';
  const header = (
    <PageHeader
      title="Logos"
      meta="Beside the names of your sponsors, funds and companies on every page."
    />
  );
  if (logos.data === undefined)
    return (
      <>
        {header}
        <Card>
          <Unread query={logos} what="the logos" />
        </Card>
      </>
    );
  const { library } = logos.data;
  const has = ({ stand }: Named): boolean =>
    stand.is === 'matched' || (stand.is === 'said' && stand.piece !== null);
  const withLogo = named?.filter(has) ?? [];
  const without = named?.filter((one) => !has(one) && one.stand.is !== 'asked') ?? [];
  const list = { tell: word.run, busy: word.busy, onChoose: mayChange ? setChoosing : null };
  const file = mayChange ? <LogoFileCard library={library} say={say} /> : null;
  return (
    <>
      {header}
      <Said said={said} />
      {library === null ? file : null}
      {named === null ? (
        <PageSkeleton rows={4} />
      ) : (
        <>
          <p className="pb-logo-count">
            {`${formatCount(withLogo.length)} of ${formatCount(named.length)} sponsors and companies have a logo.`}
          </p>
          {mayChange ? <Likely rows={named} tell={word.run} busy={word.busy} /> : null}
          <Names label="With a logo" rows={withLogo} {...list} />
          <Names label="Without a logo" rows={without} {...list} />
          {mayChange ? <OwnPictures named={named} /> : null}
        </>
      )}
      {library === null ? null : file}
      {choosing === null || own === null ? null : (
        <ChooseLogo
          of={choosing.kind}
          name={choosing.name}
          shelf={own}
          onClose={(done) => {
            setChoosing(null);
            if (done !== undefined) say({ tone: 'good', text: done });
          }}
        />
      )}
    </>
  );
}
