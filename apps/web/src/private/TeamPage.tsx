import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Input, Select, useRestoreFocusTarget } from '@fluentui/react-components';
import { TableWrap } from '../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyLine,
  KeyValueTable,
  Notice,
  PageHeader,
  SectionHeader,
} from '../components/ui.js';
import { downloadBytes } from '../lib/download.js';
import { plural } from '../lib/format.js';
import { useDesk, useDeskView } from './desk-context.js';
import { FirmMark } from './PrivateBar.js';
import { RefusedError, SignedOutError } from './server.js';
import type { ActivityEvent, Member } from './server.js';
import { Ask, Said, Unread, VersionTable } from './team-parts.js';
import type { Outcome } from './team-parts.js';
import { useStore } from './use-store.js';
import { BOOK_FILE, bookFileName, downloadVersion } from './version-file.js';
import {
  activityDetail,
  momentOf,
  SEAT_WORDS,
  saveSign,
  sizeOf,
  versionLine,
  wordsOf,
} from './words.js';
import './private.css';

/** The versions a page shows before "Show all". */
const FIRST_VERSIONS = 12;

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

/** The open book is told who is on the team, and its pages ask again for whom they can name. */
function useTeamAgain(): () => void {
  const desk = useDesk();
  const queryClient = useQueryClient();
  return () => {
    void desk.teamChanged().then(() => queryClient.invalidateQueries());
  };
}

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
        bookFileName(Date.now(), view.book?.version ?? 0, unsaved),
        bytes,
        'application/octet-stream',
      );
    },
    () =>
      'The copy is on its way to your downloads. It holds every record with its history, and not the documents. Keep it where only you can open it.',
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
  /** A copy from the computer, which is asked about before it is opened. */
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
    (version: number) => downloadVersion(desk.server, version),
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
        <VersionTable
          versions={shown}
          downloading={download.busy}
          onDownload={download.run}
          goingBack={goBack.busy}
          onGoBack={owner ? goBack.run : undefined}
          undone={UNDONE}
        />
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

/**
 * What the owner sends to somebody they invite (decision 0043): the link and what to do with it.
 * The code stands behind the # of the link, which a browser sends to no server.
 */
function invitationOf(given: { name: string; code: string; expires: number }): string {
  const portal = new URL('./', window.location.href);
  return [
    `Hello ${given.name},`,
    '',
    'this link is your way into our private equity portal:',
    '',
    new URL(`../join#${given.code}`, portal).href,
    '',
    '1. Open it on your computer and choose Continue.',
    '2. Scan the code it shows with an authenticator app on your phone. In Microsoft Authenticator, add an account and choose Other account.',
    '3. Enter the six digits the app shows.',
    '',
    `Keep this message: you sign in with the link each time, together with the six digits. It works until ${momentOf(given.expires)} and is meant for you alone.`,
  ].join('\n');
}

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
  const teamAgain = useTeamAgain();
  const invite = useAction(
    say,
    async (input: { alias: string; role: Member['role'] }) => {
      const answer = await desk.server.invite(input.alias, input.role);
      setGiven({ name: input.alias, ...answer });
      setCopied(false);
      setName('');
      teamAgain();
    },
    (_result, input) => `${input.alias} is invited. Send them what is written below.`,
  );
  const extend = useAction(
    say,
    (member: Member) => desk.server.extend(member.id),
    (_result, member) => `${member.alias} has access for another 30 days.`,
  );
  const remove = useAction(
    say,
    async (member: Member) => {
      await desk.server.revoke(member.id);
      teamAgain();
    },
    (_result, member) => `${member.alias} no longer has access.`,
  );
  const members = list.data ?? [];
  const inviting = useNextPlace(members.length + (given === null ? 0 : 1));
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
        <TableWrap
          label="People with access"
          file={{ none: 'kept by the site and not by the book' }}
        >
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
        <div data-testid="invitation">
          <p>
            {`Send this to ${given.name} alone, in a message only they read: whoever opens the link first pairs their own authenticator with it. It is shown only here, only now.`}
          </p>
          <p className="pb-team-invitation">{invitationOf(given)}</p>
          <span className="pb-command-buttons">
            <Button
              size="small"
              onClick={() => {
                void navigator.clipboard.writeText(invitationOf(given)).then(
                  () => {
                    say(null);
                    setCopied(true);
                  },
                  () => {
                    say({
                      tone: 'bad',
                      text: 'The browser did not copy it. Select the invitation and copy it yourself.',
                    });
                  },
                );
              }}
            >
              {copied ? 'Copied' : 'Copy the invitation'}
            </Button>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => {
                setGiven(null);
              }}
            >
              I have sent it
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
          <p>{`${removing.alias} is signed out at once and cannot sign in again. What they recorded and approved stays, under their name, and nothing new can be given to them.`}</p>
        </Ask>
      )}
    </Card>
  );
}

interface Naming {
  title: string;
  about: string;
  label: string;
  /** As many letters as the store takes. */
  most: number;
  now: string;
  button: string;
  save: (name: string) => Promise<void>;
  done: (name: string) => string;
}

/** A name that the owner puts right. */
function Named({ title, about, label, most, now, button, save, done }: Naming): ReactNode {
  const [name, setName] = useState(now);
  const [said, say] = useState<Outcome | null>(null);
  const change = useAction(say, save, (_result, given) => done(given));
  return (
    <Card>
      <SectionHeader>{title}</SectionHeader>
      <p className="pb-meta">{about}</p>
      <form
        className="pb-team-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() !== '') change.run(name.trim());
        }}
      >
        <Field label={label}>
          <Input
            value={name}
            maxLength={most}
            onChange={(_event, data) => {
              setName(data.value);
            }}
          />
        </Field>
        <Button
          type="submit"
          disabledFocusable={change.busy || name.trim() === '' || name.trim() === now}
        >
          {button}
        </Button>
      </form>
      <Said said={said} />
    </Card>
  );
}

function YourName(): ReactNode {
  const desk = useDesk();
  const { seat } = useDeskView();
  const teamAgain = useTeamAgain();
  return (
    <Named
      title="Your name"
      about="The audit trail and the approvals show this name. Use your own, so a reader knows who it was."
      label="Name"
      most={40}
      now={seat.name === 'Owner' ? '' : seat.name}
      button="Save the name"
      save={async (alias) => {
        await desk.server.rename(alias);
        teamAgain();
      }}
      done={(alias) =>
        `Your name is ${alias} now, on what you did before as well. Until your next visit this page still shows the old one, and the versions saved so far keep it.`
      }
    />
  );
}

function FirmName(): ReactNode {
  const desk = useDesk();
  const { organization } = useDeskView();
  return (
    <Named
      title="Your firm's name"
      about="It stands at the top of every page, as long as there is no logo."
      label="Name of the firm or team"
      most={48}
      now={organization}
      button="Save the firm's name"
      save={(name) => desk.nameFirm(name)}
      done={(name) =>
        `The name is ${name} now. Colleagues see it the next time they open the portal.`
      }
    />
  );
}

/** What the store takes for a logo (apps/site/src/private/book-shelf.ts looks at the bytes). */
const PICTURES = 'image/png,image/jpeg,image/webp';
/** The most pixels on a side: a logo is shown small, and every page has it open at its own size. */
const MOST_PIXELS = 4000;

/**
 * Opens a picture here before it takes the place of the logo there is. The store knows one by its
 * first bytes, and a file that was cut off on its way has those too: the logo would be gone, and
 * nobody would see another.
 */
async function openedHere(picture: File): Promise<File> {
  const seen = await createImageBitmap(picture).catch(() => null);
  if (seen === null)
    throw new RefusedError(
      `${picture.name} does not open as a picture, so nothing was changed. Use a PNG, JPEG or WebP file. If it is one, save it again where it was made.`,
    );
  const { width, height } = seen;
  seen.close();
  if (Math.max(width, height) > MOST_PIXELS)
    throw new RefusedError(
      `${picture.name} is ${width.toLocaleString('en-US')} by ${height.toLocaleString('en-US')} pixels, which is more than a page can open quickly, so nothing was changed. Save it 1,000 pixels wide, and use that.`,
    );
  return picture;
}

/** The firm's own logo (decision 0041, D46): the owner gives it, and who is signed in sees it. */
function FirmLogo(): ReactNode {
  const desk = useDesk();
  const { logo } = useDeskView();
  const [said, say] = useState<Outcome | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const change = useAction(
    say,
    async (picture: File | null) =>
      desk.changeLogo(picture === null ? null : await openedHere(picture)),
    (_result, picture) =>
      picture === null
        ? 'The logo is gone. The portal shows the name in its place.'
        : `${picture.name} is the logo now. Everyone who is signed in sees it within a minute.`,
  );
  return (
    <Card>
      <SectionHeader
        actions={
          logo === null ? null : (
            <Button
              size="small"
              disabledFocusable={change.busy}
              onClick={() => {
                // The button goes with the logo, so the keyboard goes on to where one is given.
                input.current?.focus();
                change.run(null);
              }}
            >
              Take the logo away
            </Button>
          )
        }
      >
        Your firm&apos;s logo
      </SectionHeader>
      <p className="pb-meta">
        It stands at the top of every page, on a phone in the menu. Only people who are signed in
        see it: the sign-in page does not have it. The private store keeps it.
      </p>
      {logo === null ? null : (
        <div className="pb-team-logo">
          <FirmMark />
          <span className="pb-meta">{`Added by ${logo.by}, ${momentOf(logo.at)}`}</span>
        </div>
      )}
      <Field
        className="pb-team-file"
        label={logo === null ? 'Add the logo' : 'Replace the logo'}
        hint="A PNG, JPEG or WebP picture of up to 1 MB. Take the version made for a light background."
      >
        {(control) => (
          <input
            {...control}
            ref={input}
            type="file"
            accept={PICTURES}
            // Switched off for real, the browser would take the keyboard off it.
            aria-disabled={change.busy}
            onClick={(event) => {
              if (change.busy) event.preventDefault();
            }}
            onChange={(event) => {
              const picture = event.target.files?.[0];
              // The same file can be chosen again after a refusal.
              event.target.value = '';
              if (picture !== undefined) change.run(picture);
            }}
          />
        )}
      </Field>
      <Said said={said} />
    </Card>
  );
}

function ActivityList({ events }: { events: readonly ActivityEvent[] }): ReactNode {
  return (
    <TableWrap label="Activity" tall file={{ none: 'kept by the site and not by the book' }}>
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
          <FirmName />
          <FirmLogo />
        </>
      ) : null}
      {seat.role === 'reader' ? null : <Activity />}
    </>
  );
}
