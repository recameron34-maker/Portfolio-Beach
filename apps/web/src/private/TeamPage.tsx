import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  Select,
  useRestoreFocusTarget,
} from '@fluentui/react-components';
import { dialogSurfaceMotion, useReducedMotion } from '../components/motion.js';
import {
  Badge,
  Card,
  EmptyLine,
  KeyValueTable,
  Notice,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
  TableWrap,
} from '../components/ui.js';
import { downloadBytes } from '../lib/download.js';
import { plural } from '../lib/format.js';
import { useDesk, useDeskView } from './desk-context.js';
import { SignedOutError } from './server.js';
import type { ActivityEvent, Member, PrivateServer, SavedBook } from './server.js';
import {
  activityDetail,
  dayOf,
  momentOf,
  SEAT_WORDS,
  saveSign,
  sizeOf,
  versionLine,
} from './words.js';
import './private.css';

/** The versions a page shows before "Show all". */
const FIRST_VERSIONS = 12;
const BOOK_FILE = '.pbbook';

function wordsOf(error: unknown): string {
  // Read after the next sign-in: until then the page is covered.
  if (error instanceof SignedOutError)
    return 'Your sign-in had ended, so this was not done. Try it again.';
  return error instanceof Error && error.message !== ''
    ? error.message
    : 'This did not work. Try again.';
}

/** A read of the private store. An ended sign-in locks the page, as it does while saving. */
function useStore<T>(
  key: readonly unknown[],
  read: (server: PrivateServer) => Promise<T>,
  enabled = true,
): UseQueryResult<T> {
  const desk = useDesk();
  return useQuery({
    queryKey: ['private', ...key],
    enabled,
    // The list stays, and the keyboard with it, until the next one is there.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      try {
        return await read(desk.server);
      } catch (error) {
        if (error instanceof SignedOutError) void desk.check();
        throw error;
      }
    },
  });
}

/** What an action came to, in words. A card says it in one place, so the last one is what is read. */
interface Outcome {
  tone: 'good' | 'bad';
  text: string;
}
type Say = (said: Outcome | null) => void;

/** One action of this page: it says its result or its refusal, and the lists are read again. */
function useAction<A, R>(
  say: Say,
  work: (input: A) => Promise<R>,
  done: (result: R, input: A) => string,
): { run: (input: A) => void; busy: boolean } {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: work,
    onMutate: () => {
      say(null);
    },
    onSuccess: (result, input) => {
      say({ tone: 'good', text: done(result, input) });
      return queryClient.invalidateQueries({ queryKey: ['private'] });
    },
    onError: (error) => {
      if (error instanceof SignedOutError) void desk.check();
      say({ tone: 'bad', text: wordsOf(error) });
    },
  });
  return { run: action.mutate, busy: action.isPending };
}

function Said({ said }: { said: Outcome | null }): ReactNode {
  return (
    <div role="status">{said === null ? null : <Notice tone={said.tone}>{said.text}</Notice>}</div>
  );
}

function Unread({ query, what }: { query: UseQueryResult; what: string }): ReactNode {
  if (query.isPending) return <RowsSkeleton rows={3} label={`Loading ${what}`} />;
  if (query.isError)
    return (
      <>
        <EmptyLine title={`Could not read ${what}`} detail={wordsOf(query.error)} />
        <Button
          size="small"
          disabledFocusable={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Try again
        </Button>
      </>
    );
  return null;
}

function Ask({
  title,
  children,
  yes,
  onYes,
  onNo,
}: {
  title: string;
  children: ReactNode;
  yes: string;
  onYes: () => void;
  onNo: () => void;
}): ReactNode {
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_event, data) => {
        if (!data.open) onNo();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent className="pb-dialog-content">{children}</DialogContent>
          <DialogActions>
            <Button onClick={onNo}>Cancel</Button>
            <Button appearance="primary" onClick={onYes}>
              {yes}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

const fileName = (at: number, version: number, unsaved: number): string =>
  `portfolio-beach-${dayOf(at)}-version-${String(version)}${unsaved > 0 ? '-with-unsaved-changes' : ''}${BOOK_FILE}`;

function Now(): ReactNode {
  const desk = useDesk();
  const view = useDeskView();
  const sign = saveSign(view);
  const [said, say] = useState<Outcome | null>(null);
  const copy = useAction(
    say,
    async () => {
      const { unsaved } = desk.view;
      const bytes = await desk.copy();
      downloadBytes(
        fileName(Date.now(), view.book?.version ?? 0, unsaved),
        bytes,
        'application/octet-stream',
      );
    },
    () =>
      'The copy is on its way to your downloads. It holds everything: keep it where only you can open it.',
  );
  const maySave = view.seat.role !== 'reader';
  return (
    <Card>
      <SectionHeader
        actions={
          <>
            {maySave && view.unsaved > 0 ? (
              <Button
                size="small"
                appearance="primary"
                disabledFocusable={view.saving}
                onClick={() => void desk.saveNow()}
              >
                Save now
              </Button>
            ) : null}
            {maySave ? (
              <Button
                size="small"
                disabledFocusable={copy.busy}
                onClick={() => {
                  copy.run(undefined);
                }}
              >
                Download a copy
              </Button>
            ) : null}
          </>
        }
      >
        Now
      </SectionHeader>
      <KeyValueTable
        label="Now"
        rows={[
          {
            label: 'Your changes',
            value: view.trouble === null && view.unsaved === 0 ? sign.words : sign.detail,
          },
          { label: 'You are on', value: versionLine(view.book) },
          {
            label: 'Signed in as',
            value: `${view.seat.name}, ${SEAT_WORDS[view.seat.role].name.toLowerCase()}`,
          },
          { label: 'Sign-in ends', value: momentOf(view.until) },
        ]}
      />
      <Said said={said} />
    </Card>
  );
}

const UNDONE = 'The version you are on now stays in the list, so you can come back to it.';

function Versions(): ReactNode {
  const desk = useDesk();
  const view = useDeskView();
  const owner = view.seat.role === 'owner';
  const list = useStore(['versions', view.book?.version ?? 0], (server) => server.versions());
  const [all, setAll] = useState(false);
  const [said, say] = useState<Outcome | null>(null);
  // What is asked about before it is done: an earlier version, or a copy from the computer.
  const [back, setBack] = useState<SavedBook | null>(null);
  const [copy, setCopy] = useState<File | null>(null);
  const opener = useRestoreFocusTarget();
  const goBack = useAction(
    say,
    (version: number) => desk.goBack(version),
    (_result, version) =>
      `The portal is back at version ${String(version)}, saved as the newest one.`,
  );
  const download = useAction(
    say,
    async (version: number) => {
      const opened = await desk.server.open(version);
      if (opened === null) throw new Error('This version is no longer kept.');
      downloadBytes(fileName(opened.book.at, version, 0), opened.bytes, 'application/octet-stream');
    },
    (_result, version) => `Version ${String(version)} is on its way to your downloads.`,
  );
  const open = useAction(
    say,
    async (file: File) => desk.bringCopy(new Uint8Array(await file.arrayBuffer()), file.name),
    (_result, file) => `${file.name} is open now and saved as the newest version.`,
  );
  const versions = list.data?.versions ?? [];
  const shown = all ? versions : versions.slice(0, FIRST_VERSIONS);
  return (
    <Card>
      <SectionHeader
        aside={list.data === undefined ? undefined : plural(versions.length, 'version')}
      >
        Saved versions
      </SectionHeader>
      <p className="pb-meta">
        Every change is saved by itself. The last 50 versions are kept, the last one of each hour
        for a week, and the last one of each day for 90 days. When they need more room than there
        is, the newest five and the last one of each day stay longest.
      </p>
      <Unread query={list} what="the saved versions" />
      {list.data !== undefined && versions.length === 0 ? (
        <EmptyLine
          title="Nothing saved yet"
          detail="The first record you add makes the first version"
        />
      ) : null}
      {shown.length === 0 ? null : (
        <TableWrap label="Saved versions">
          <table className="pb-table" aria-label="Saved versions">
            <thead>
              <tr>
                <th className="num">Version</th>
                <th>Saved</th>
                <th>By</th>
                <th>What changed</th>
                <th className="num">Size</th>
                <th>
                  <span className="pb-visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((book, index) => (
                <tr key={book.version}>
                  <td className="num">{book.version}</td>
                  <td className="pb-nowrap">{momentOf(book.at)}</td>
                  <td>{book.by}</td>
                  <td>
                    {book.note === '' ? <span className="pb-meta">Not named</span> : book.note}
                  </td>
                  <td className="num">{sizeOf(book.bytes)}</td>
                  <td>
                    <span className="pb-command-buttons">
                      <Button
                        size="small"
                        appearance="subtle"
                        disabledFocusable={download.busy}
                        aria-label={`Download version ${String(book.version)}`}
                        onClick={() => {
                          download.run(book.version);
                        }}
                      >
                        Download
                      </Button>
                      {owner && index > 0 ? (
                        <Button
                          size="small"
                          appearance="subtle"
                          disabledFocusable={goBack.busy}
                          aria-label={`Go back to version ${String(book.version)}`}
                          {...opener}
                          onClick={() => {
                            setBack(book);
                          }}
                        >
                          Go back to this
                        </Button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {versions.length > FIRST_VERSIONS ? (
        <Button
          size="small"
          appearance="subtle"
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? `Show the last ${String(FIRST_VERSIONS)}` : `Show all ${String(versions.length)}`}
        </Button>
      ) : null}
      <Said said={said} />
      {owner ? (
        <Field
          className="pb-team-file"
          label="Open a copy you downloaded"
          hint="It becomes the newest version. The versions before it stay in the list."
        >
          {(control) => (
            <input
              {...control}
              {...opener}
              type="file"
              accept={BOOK_FILE}
              // Switched off for real, the browser would take the keyboard off it.
              aria-disabled={open.busy}
              onClick={(event) => {
                if (open.busy) event.preventDefault();
              }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                // The same file can be chosen again after a refusal.
                event.target.value = '';
                if (file !== undefined) setCopy(file);
              }}
            />
          )}
        </Field>
      ) : null}
      {list.data === undefined ? null : (
        <div className="pb-team-room">
          <span className="pb-meta">
            {`Room used: ${sizeOf(list.data.used.books)} of ${sizeOf(list.data.room.books)} for versions, ${sizeOf(list.data.used.files)} of ${sizeOf(list.data.room.files)} for files`}
          </span>
          <meter
            min={0}
            max={list.data.room.books + list.data.room.files}
            value={list.data.used.books + list.data.used.files}
            aria-label="Room used in the private store"
          />
        </div>
      )}
      {back === null ? null : (
        <Ask
          title={`Go back to version ${String(back.version)}`}
          yes="Go back"
          onNo={() => {
            setBack(null);
          }}
          onYes={() => {
            goBack.run(back.version);
            setBack(null);
          }}
        >
          <p>{`Everything becomes as it was when ${back.by} saved on ${momentOf(back.at)}, for everyone on the team.`}</p>
          <p>{UNDONE}</p>
        </Ask>
      )}
      {copy === null ? null : (
        <Ask
          title={`Open ${copy.name}`}
          yes="Open the copy"
          onNo={() => {
            setCopy(null);
          }}
          onYes={() => {
            open.run(copy);
            setCopy(null);
          }}
        >
          <p>Everything becomes as it is in this copy, for everyone on the team.</p>
          <p>{UNDONE}</p>
        </Ask>
      )}
    </Card>
  );
}

/** Where the keyboard goes on when what it was on has gone: a row removed, a code passed on. */
function useNextPlace(things: number): (button: HTMLButtonElement | null) => void {
  const place = useRef<HTMLButtonElement | null>(null);
  const before = useRef(things);
  useEffect(() => {
    if (things < before.current && document.activeElement === document.body)
      place.current?.focus({ preventScroll: true });
    before.current = things;
  }, [things]);
  return useCallback((button) => {
    place.current = button;
  }, []);
}

const ROLES = ['editor', 'reviewer', 'reader'] as const;

function People(): ReactNode {
  const desk = useDesk();
  const list = useStore(['members'], (server) => server.members());
  const [name, setName] = useState('');
  const [role, setRole] = useState<Member['role']>('editor');
  const [given, setGiven] = useState<{ name: string; code: string; expires: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [said, say] = useState<Outcome | null>(null);
  const opener = useRestoreFocusTarget();
  const invite = useAction(
    say,
    async (input: { alias: string; role: Member['role'] }) => {
      const answer = await desk.server.invite(input.alias, input.role);
      setGiven({ name: input.alias, ...answer });
      setCopied(false);
      setName('');
    },
    (_result, input) => `${input.alias} can sign in with the code below.`,
  );
  const extend = useAction(
    say,
    (member: Member) => desk.server.extend(member.id),
    (_result, member) => `${member.alias} has access for another 30 days.`,
  );
  const remove = useAction(
    say,
    (member: Member) => desk.server.revoke(member.id),
    (_result, member) => `${member.alias} no longer has access.`,
  );
  const members = list.data ?? [];
  const inviting = useNextPlace(members.length + (given === null ? 0 : 1));
  const address = new URL('./', window.location.href).href;
  return (
    <Card>
      <SectionHeader
        aside={
          list.data === undefined
            ? undefined
            : `${String(members.length)} ${members.length === 1 ? 'person' : 'people'}`
        }
      >
        People with access
      </SectionHeader>
      <Notice>
        Everyone you invite can open every record, whatever their role: a role decides what a person
        may change and approve. Invite only people who may see all of it.
      </Notice>
      <Unread query={list} what="the people with access" />
      {members.length === 0 ? null : (
        <TableWrap label="People with access">
          <table className="pb-table" aria-label="People with access">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Authenticator</th>
                <th>Access until</th>
                <th>
                  <span className="pb-visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td>{member.alias}</td>
                  <td title={SEAT_WORDS[member.role].does}>{SEAT_WORDS[member.role].name}</td>
                  <td>
                    <Badge tone={member.enrolled === 1 ? 'good' : 'watch'}>
                      {member.enrolled === 1 ? 'Paired' : 'Not signed in yet'}
                    </Badge>
                  </td>
                  <td className="pb-nowrap">{momentOf(member.expires)}</td>
                  <td>
                    <span className="pb-command-buttons">
                      <Button
                        size="small"
                        appearance="subtle"
                        disabledFocusable={extend.busy}
                        aria-label={`Extend access, ${member.alias}`}
                        onClick={() => {
                          extend.run(member);
                        }}
                      >
                        30 more days
                      </Button>
                      <Button
                        size="small"
                        appearance="subtle"
                        disabledFocusable={remove.busy}
                        aria-label={`Remove access, ${member.alias}`}
                        {...opener}
                        onClick={() => {
                          setRemoving(member);
                        }}
                      >
                        Remove
                      </Button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {list.data !== undefined && members.length === 0 ? (
        <EmptyLine title="Only you so far" detail="Invite a colleague below" />
      ) : null}
      <form
        className="pb-team-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() !== '') invite.run({ alias: name.trim(), role });
        }}
      >
        <Field label="Name" hint="As it should read in the audit trail">
          <Input
            value={name}
            maxLength={40}
            required
            onChange={(_event, data) => {
              setName(data.value);
            }}
          />
        </Field>
        <Field label="Role" hint={SEAT_WORDS[role].does}>
          <Select
            value={role}
            onChange={(_event, data) => {
              setRole(ROLES.find((one) => one === data.value) ?? 'editor');
            }}
          >
            {ROLES.map((one) => (
              <option key={one} value={one}>
                {SEAT_WORDS[one].name}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          ref={inviting}
          type="submit"
          appearance="primary"
          disabledFocusable={invite.busy || name.trim() === ''}
        >
          Invite
        </Button>
      </form>
      <Said said={said} />
      {given === null ? null : (
        <div data-testid="new-code">
          <p>
            {`Give ${given.name} this address and this code. They pair an authenticator app of their own the first time. The code works until ${momentOf(given.expires)} and is shown only here, only now.`}
          </p>
          <code className="pb-team-code">{address}</code>
          <code className="pb-team-code">{given.code}</code>
          <span className="pb-command-buttons">
            <Button
              size="small"
              onClick={() => {
                void navigator.clipboard.writeText(given.code).then(
                  () => {
                    say(null);
                    setCopied(true);
                  },
                  () => {
                    say({
                      tone: 'bad',
                      text: 'The browser did not copy it. Select the code and copy it yourself.',
                    });
                  },
                );
              }}
            >
              {copied ? 'Copied' : 'Copy the code'}
            </Button>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => {
                setGiven(null);
              }}
            >
              I have passed it on
            </Button>
          </span>
        </div>
      )}
      {removing === null ? null : (
        <Ask
          title={`Remove ${removing.alias}`}
          yes="Remove access"
          onNo={() => {
            setRemoving(null);
          }}
          onYes={() => {
            remove.run(removing);
            setRemoving(null);
          }}
        >
          <p>{`${removing.alias} is signed out at once and cannot sign in again. What they recorded and approved stays, under their name.`}</p>
        </Ask>
      )}
    </Card>
  );
}

function YourName(): ReactNode {
  const desk = useDesk();
  const { seat } = useDeskView();
  const [name, setName] = useState(seat.name === 'Owner' ? '' : seat.name);
  const [said, say] = useState<Outcome | null>(null);
  const rename = useAction(
    say,
    (alias: string) => desk.server.rename(alias),
    (_result, alias) =>
      `Your name is ${alias} from your next visit on. What is on record already keeps the name it was recorded under.`,
  );
  return (
    <Card>
      <SectionHeader>Your name</SectionHeader>
      <p className="pb-meta">
        The audit trail and the approvals show this name. Use your own, so a reader knows who it
        was.
      </p>
      <form
        className="pb-team-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() !== '') rename.run(name.trim());
        }}
      >
        <Field label="Name">
          <Input
            value={name}
            maxLength={40}
            onChange={(_event, data) => {
              setName(data.value);
            }}
          />
        </Field>
        <Button
          type="submit"
          disabledFocusable={rename.busy || name.trim() === '' || name.trim() === seat.name}
        >
          Save the name
        </Button>
      </form>
      <Said said={said} />
    </Card>
  );
}

function ActivityList({ events }: { events: readonly ActivityEvent[] }): ReactNode {
  return (
    <TableWrap label="Activity" tall>
      <table className="pb-table" aria-label="Activity">
        <thead>
          <tr>
            <th>Time</th>
            <th>Who</th>
            <th>What</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {events.map((event, index) => (
            <tr key={`${String(event.at)}-${String(index)}`}>
              <td className="pb-nowrap">{momentOf(event.at)}</td>
              <td>{event.actor}</td>
              <td>{event.action}</td>
              <td>
                {event.detail === '' ? (
                  <span className="pb-meta">none</span>
                ) : (
                  activityDetail(event.detail)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function Activity(): ReactNode {
  const list = useStore(['activity'], (server) => server.activity());
  return (
    <Card>
      <SectionHeader aside="the last 100">Access and sign-in activity</SectionHeader>
      <p className="pb-meta">
        Changes to records are in the audit trail, under Admin. This list is about who came in and
        who was given access.
      </p>
      <Unread query={list} what="the activity" />
      {list.data === undefined ? null : list.data.length === 0 ? (
        <EmptyLine title="Nothing yet" />
      ) : (
        <ActivityList events={list.data} />
      )}
    </Card>
  );
}

/** Versions and team: what is saved, who may come in, and what they did (decision 0041, D3 and D5). */
export default function TeamPage(): ReactNode {
  const { seat, organization } = useDeskView();
  return (
    <>
      <PageHeader
        title="Versions and team"
        meta={`Everything ${organization === '' ? 'the team' : organization} records here is kept in the private store, saved after every change`}
      />
      <Now />
      {seat.role === 'reader' ? null : <Versions />}
      {seat.role === 'owner' ? (
        <>
          <People />
          <YourName />
        </>
      ) : null}
      {seat.role === 'reader' ? null : <Activity />}
    </>
  );
}
