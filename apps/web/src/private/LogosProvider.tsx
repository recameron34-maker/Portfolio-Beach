import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { everyInvestmentQuery, LIST_LIMIT } from '../app/queries.js';
import { LogoContext } from '../components/record-logos.js';
import type { LogoKind } from '../components/record-logos.js';
import { ChooseLogo } from './ChooseLogo.js';
import { useDesk, useDeskView } from './desk-context.js';
import { readLogoIndex } from './logo-file.js';
import type { LogoIndex } from './logo-file.js';
import { LogoShelf, PictureShelf } from './logos.js';
import type { FirmLogo, PrivateServer } from './server.js';
import { useLogos } from './use-logos.js';

/** The lists of the files that were read, each once: a file never changes under its name. */
class Files {
  private readonly lists = new Map<string, Promise<LogoIndex>>();
  private readonly server: PrivateServer;
  constructor(server: PrivateServer) {
    this.server = server;
  }
  read({ sha, bytes }: FirmLogo): Promise<LogoIndex> {
    const known = this.lists.get(sha);
    if (known !== undefined) return known;
    const list = readLogoIndex({ sha, bytes }, async (from, length) => {
      const [piece] = await this.server.pieces([`${sha}.${String(from)}.${String(length)}.l`]);
      return piece ?? new Uint8Array();
    });
    this.lists.set(sha, list);
    // What did not arrive is asked for again the next time.
    list.catch(() => this.lists.delete(sha));
    return list;
  }
}

/**
 * Gives every page the logos of the names on it (decision 0044). The names are matched here, in the
 * browser, with the list of the file; the store is asked for pictures by where they lie in it. On the
 * page of a record, who may change logos gives it one from here.
 */
export function LogosProvider({ children }: { children: ReactNode }): ReactNode {
  const { server } = useDesk();
  const mayChange = useDeskView().seat.role !== 'reader';
  const [files] = useState(() => new Files(server));
  const [pictures] = useState(() => new PictureShelf(server));
  const [choosing, setChoosing] = useState<{ of: LogoKind; name: string } | null>(null);
  const [said, setSaid] = useState('');
  const change = useCallback((of: LogoKind, name: string) => {
    setChoosing({ of, name });
  }, []);
  // Who goes to another page meanwhile leaves the question behind with its own.
  useEffect(() => {
    const leave = (): void => {
      setChoosing(null);
    };
    window.addEventListener('hashchange', leave);
    return () => {
      window.removeEventListener('hashchange', leave);
    };
  }, []);
  const { data } = useLogos();
  const library = data?.library ?? null;
  const index = useQuery({
    queryKey: ['logo-file', library?.sha],
    queryFn: () => (library === null ? null : files.read(library)),
    enabled: library !== null,
    staleTime: Infinity,
  });
  const held = useQuery({
    ...everyInvestmentQuery({ limit: LIST_LIMIT }),
    enabled: library !== null,
  });
  const sponsors = useMemo(() => {
    const of = new Map<string, Set<string>>();
    for (const { companyName, sponsorName } of held.data?.items ?? [])
      of.set(companyName, (of.get(companyName) ?? new Set()).add(sponsorName));
    return of;
  }, [held.data]);
  // Until its list is read, nobody knows what the file has; one that cannot be read has nothing.
  const list = library === null || index.isError ? null : index.data;
  const picks = data?.picks;
  const shelf = useMemo(
    () =>
      list === undefined || picks === undefined
        ? null
        : new LogoShelf({
            index: list,
            picks,
            sponsors,
            pictures,
            change: mayChange ? change : undefined,
          }),
    [list, picks, sponsors, pictures, mayChange, change],
  );
  return (
    <LogoContext value={shelf}>
      {children}
      <p className="pb-visually-hidden" role="status">
        {said}
      </p>
      {choosing === null || shelf === null ? null : (
        <ChooseLogo
          {...choosing}
          shelf={shelf}
          onClose={(done) => {
            setChoosing(null);
            if (done !== undefined) setSaid(done);
          }}
        />
      )}
    </LogoContext>
  );
}
