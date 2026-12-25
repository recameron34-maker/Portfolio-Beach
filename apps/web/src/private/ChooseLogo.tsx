import { useContext, useState } from 'react';
import type { ReactNode } from 'react';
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
} from '@fluentui/react-components';
import { dialogSurfaceMotion, useReducedMotion } from '../components/motion.js';
import { LogoContext } from '../components/record-logos.js';
import type { LogoKind } from '../components/record-logos.js';
import { RecordLogo } from '../components/RecordLogo.js';
import { joinList } from '../lib/format.js';
import { useDesk } from './desk-context.js';
import { logoKey } from './logo-match.js';
import type { LogoFound } from './logo-match.js';
import { LogoShelf } from './logos.js';
import { ownLogo } from './own-logo.js';
import { Said } from './team-parts.js';
import type { Outcome } from './team-parts.js';
import { useAction } from './use-action.js';
import './private.css';

const listedBy = ({ by }: LogoFound): string =>
  by.length === 0
    ? 'A manager'
    : `Listed by ${joinList(by.length > 2 ? [...by.slice(0, 2), `${String(by.length - 2)} more`] : by)}`;

/** A logo of the file, small, before it stands beside anything, with the name it has there. */
export function FoundLogo({ found }: { found: LogoFound }): ReactNode {
  const shelf = useContext(LogoContext);
  return (
    <span className="pb-logo-found">
      {shelf instanceof LogoShelf ? (
        <LogoContext value={shelf.of(found.piece)}>
          <RecordLogo of="company" name={found.piece} place="head" />
        </LogoContext>
      ) : null}
      <span>
        {found.name}
        <span className="pb-logo-sub">{listedBy(found)}</span>
      </span>
    </span>
  );
}

/**
 * Giving a name its logo by hand (decision 0044): a picture of one's own, chosen or pasted, or one
 * of the file by any words. It stays open until the store has kept what was said.
 */
export function ChooseLogo({
  of: kind,
  name,
  shelf,
  onClose,
}: {
  of: LogoKind;
  name: string;
  shelf: LogoShelf;
  /** `said` is there when something was changed. */
  onClose: (said?: string) => void;
}): ReactNode {
  const { server } = useDesk();
  const motion = dialogSurfaceMotion(useReducedMotion());
  const [words, setWords] = useState(name);
  const [said, say] = useState<Outcome | null>(null);
  const give = useAction(
    say,
    async (given: File | string | null) => {
      const picture = given instanceof File ? await ownLogo(server, given) : given;
      await server.pickLogos([{ record: logoKey(kind, name) ?? '', picture }]);
      return picture === null ? `${name} has no logo now.` : `${name} has its logo.`;
    },
    (done) => {
      onClose(done);
      return done;
    },
  );
  const giveFirst = ([file]: Iterable<File>): void => {
    if (file !== undefined && !give.busy) give.run(file);
  };
  const found = shelf.matcher.search(words);
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_event, data) => {
        if (!data.open) onClose();
      }}
    >
      <DialogSurface
        className="pb-dialog"
        backdrop={{ className: 'pb-dialog-backdrop' }}
        onPaste={(event) => {
          giveFirst(event.clipboardData.files);
        }}
      >
        <DialogBody>
          <DialogTitle>{`A logo for ${name}`}</DialogTitle>
          <DialogContent className="pb-dialog-content pb-logo-dialog">
            <Field
              className="pb-team-file"
              label="A picture of your own"
              hint={
                give.busy
                  ? 'The picture is on its way.'
                  : 'Choose a file, or copy a picture anywhere and paste it here (Ctrl+V). It is cut to its edges and made small for you.'
              }
            >
              {(control) => (
                <input
                  {...control}
                  className="pb-file"
                  type="file"
                  accept="image/*"
                  aria-disabled={give.busy}
                  onChange={(event) => {
                    const files = [...(event.target.files ?? [])];
                    // The same file can be chosen again after a refusal.
                    event.target.value = '';
                    giveFirst(files);
                  }}
                />
              )}
            </Field>
            <Said said={said?.tone === 'bad' ? said : null} />
            {shelf.hasFile ? (
              <>
                <Field label="Or one from the file of logos">
                  <Input
                    type="search"
                    value={words}
                    onChange={(_event, { value }) => {
                      setWords(value);
                    }}
                  />
                </Field>
                <div className="pb-logo-choice" role="group" aria-label="Logos in the file">
                  {found.length === 0 ? (
                    <p className="pb-meta">
                      The file has none by these words. Try one word of the name.
                    </p>
                  ) : (
                    found.map((one) => (
                      <Button
                        key={`${one.piece} ${one.name}`}
                        disabledFocusable={give.busy}
                        onClick={() => {
                          give.run(one.piece);
                        }}
                      >
                        <FoundLogo found={one} />
                      </Button>
                    ))
                  )}
                </div>
              </>
            ) : null}
          </DialogContent>
          <DialogActions>
            {shelf.piece(kind, name) === null ? null : (
              <Button
                disabledFocusable={give.busy}
                onClick={() => {
                  give.run(null);
                }}
              >
                Show no logo
              </Button>
            )}
            <Button
              onClick={() => {
                onClose();
              }}
            >
              Cancel
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
