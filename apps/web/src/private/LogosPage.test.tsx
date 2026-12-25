import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HeadLogo } from '../components/RecordLogo.js';
import { mockBookApi } from '../test/book-api.js';
import { investmentFixture, investmentPageFixture } from '../test/fixtures.js';
import { renderWithQuery } from '../test/render.js';
import { BookDesk } from './desk.js';
import { DeskContext } from './desk-context.js';
import { LogosProvider } from './LogosProvider.js';
import LogosPage from './LogosPage.js';
import { RefusedError } from './server.js';
import type { PrivateServer } from './server.js';
import { POINT, logoFile } from './test-logos.js';
import { SmallEngine, SmallStore } from './test-portal.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);
/** jsdom draws nothing: here a picture stays as it is, and the walk in a browser sees one drawn. */
vi.mock(import('./logo-picture.js'), async (original) => {
  const { PictureError } = await original();
  return {
    PictureError,
    asLogo: async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length !== POINT.length)
        throw new PictureError(`${file.name} does not open as a picture here.`);
      return { bytes, isForDark: file.name.includes('white') };
    },
  };
});

const FILE = logoFile({
  pictures: [POINT, POINT, POINT, POINT, POINT],
  managers: [
    ['Harborlight Partners', 0, []],
    ['Marram Capital', 1, []],
  ],
  companies: [
    ['Dunegrass Software', 2, [0]],
    ['Kelp', 3, [1]],
    ['Lantern Bay Foods', 4, [1]],
  ],
});

let pictures = 0;
beforeEach(() => {
  pictures = 0;
  // jsdom makes no addresses of its own for pictures.
  URL.createObjectURL = () => `blob:${String((pictures += 1))}`;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The page over a store and a book with two sponsors and three companies. */
async function open(store = new SmallStore(), held: [company: string, sponsor: string][] = []) {
  const api = mockBookApi({
    roles: ['operations'],
    empty: true,
    others: {
      '/api/v1/investments': investmentPageFixture(
        held.map(([companyName, sponsorName]) => investmentFixture({ companyName, sponsorName })),
      ),
    },
  });
  for (const sponsor of ['Harborlight Partners', 'Old Mill Advisors'])
    api.add('sponsor', { sponsor });
  for (const company of ['Dunegrass Software', 'Kelp', 'Project Heron'])
    api.add('company', { company });
  const desk = await BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: () => Promise.resolve(new SmallEngine()),
    onNewBook: () => undefined,
  });
  renderWithQuery(
    <DeskContext.Provider value={desk}>
      <LogosProvider>
        <LogosPage />
        <aside aria-label="Elsewhere">
          <HeadLogo of="company" name="Kelp" />
        </aside>
      </LogosProvider>
    </DeskContext.Provider>,
  );
  return { desk, store, api };
}
const withFile = (): SmallStore => {
  const store = new SmallStore();
  store.keepLogos(FILE);
  return store;
};
const rowsOf = (name: string): string[] =>
  within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent);
const choose = async (label: string, ...files: File[]): Promise<void> => {
  fireEvent.change(await screen.findByLabelText(label), { target: { files } });
};
const picture = (name: string): File => new File([POINT], name);
/** A picture of their own, the whole of a kept file. */
const OWN = expect.stringMatching(`^[0-9a-f]{64}\\.0\\.${String(POINT.length)}\\.l$`) as string;

describe('the page of logos', () => {
  it('asks for the file once, and then has a logo beside every name it knows', async () => {
    const { store } = await open();
    await choose('File of logos', new File([FILE as Uint8Array<ArrayBuffer>], 'logos.zip'));
    expect(await screen.findByText(/2 managers and 3 companies/)).toBeInTheDocument();
    expect(store.logosNow.library?.bytes).toBe(FILE.length);
    expect(await screen.findByText('2 of 5 sponsors and companies have a logo.')).toBeVisible();
    expect(rowsOf('With a logo')).toEqual([
      'Dunegrass SoftwareCompanyBy nameAnotherNone',
      'Harborlight PartnersSponsorBy nameAnotherNone',
    ]);
    const table = screen.getByRole('table', { name: 'With a logo' });
    await waitFor(() => {
      expect(table.querySelectorAll('img')).toHaveLength(2);
    });
  });

  it('refuses another file before it is sent, and says so', async () => {
    const { store } = await open();
    await choose('File of logos', new File(['Company,Value'], 'values.csv'));
    expect(await screen.findByText(/^This is not a file of logos\./)).toBeInTheDocument();
    expect(store.logosNow.library).toBeNull();
  });

  it('shows what is likely, and one press says yes to it, here and everywhere else', async () => {
    const { store } = await open(withFile());
    const asks = await screen.findByRole('table', { name: 'Likely logos' });
    expect(asks).toHaveTextContent('Kelp');
    expect(asks).toHaveTextContent('Listed by Marram Capital');
    expect(screen.getByRole('complementary').querySelector('img')).toBeNull();
    await userEvent.click(within(asks).getByRole('button', { name: 'Yes, use it: Kelp' }));
    await waitFor(() => {
      expect(screen.getByRole('complementary').querySelector('img')).not.toBeNull();
    });
    expect(store.logosNow.picks).toMatchObject([{ record: 'company:kelp', by: 'Alex Example' }]);
    expect(screen.queryByRole('table', { name: 'Likely logos' })).toBeNull();
    expect(rowsOf('With a logo')).toContain('KelpCompanyChosen by Alex ExampleAnotherNone');
  });

  it('asks nothing of a company whose sponsor on record lists it', async () => {
    await open(withFile(), [['Kelp', 'Marram Capital']]);
    expect(await screen.findByText('3 of 5 sponsors and companies have a logo.')).toBeVisible();
    expect(screen.queryByRole('table', { name: 'Likely logos' })).toBeNull();
  });

  it('takes a likely one off the list for good when it is not theirs', async () => {
    const { store } = await open(withFile());
    await userEvent.click(await screen.findByRole('button', { name: 'No: Kelp' }));
    await waitFor(() => {
      expect(screen.queryByRole('table', { name: 'Likely logos' })).toBeNull();
    });
    expect(store.logosNow.picks).toMatchObject([{ record: 'company:kelp', picture: null }]);
    expect(rowsOf('Without a logo')).toEqual([
      'KelpCompanyAdd a logo',
      'Old Mill AdvisorsSponsorAdd a logo',
      'Project HeronCompanyAdd a logo',
    ]);
  });

  it('finds one by hand for a name the file does not know', async () => {
    const { store } = await open(withFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Add a logo: Project Heron' }));
    const dialog = await screen.findByRole('dialog');
    const words = within(dialog).getByLabelText('Or one from the file of logos');
    expect(words).toHaveValue('Project Heron');
    expect(dialog).toHaveTextContent('The file has none by these words.');
    await userEvent.clear(words);
    await userEvent.type(words, 'lantern');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Lantern Bay Foods/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(store.logosNow.picks).toMatchObject([{ record: 'company:projectheron' }]);
    expect(store.logosNow.picks[0]?.picture).toMatch(/^[0-9a-f]{64}\.\d+\.\d+\.l$/);
  });

  it('takes a picture of their own', async () => {
    const { store } = await open(withFile());
    await userEvent.click(
      await screen.findByRole('button', { name: 'Add a logo: Old Mill Advisors' }),
    );
    await screen.findByRole('dialog');
    await choose('A picture of your own', picture('mill.png'));
    expect(await screen.findByText('Old Mill Advisors has its logo.')).toBeVisible();
    expect(store.logosNow.picks).toMatchObject([{ picture: OWN }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('takes one that was copied somewhere and is pasted', async () => {
    const { store } = await open(withFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Add a logo: Project Heron' }));
    fireEvent.paste(await screen.findByLabelText('A picture of your own'), {
      clipboardData: { files: [picture('image white.png')] },
    });
    await waitFor(() => {
      expect(store.logosNow.picks).toMatchObject([
        { record: 'company:projectheron', picture: expect.stringMatching(/\.d$/) as string },
      ]);
    });
  });

  it('says in its place why a picture was not taken, and keeps the place open', async () => {
    const { store } = await open(withFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Add a logo: Project Heron' }));
    const dialog = await screen.findByRole('dialog');
    await choose('A picture of your own', new File(['no picture'], 'heron.png'));
    expect(await within(dialog).findByText(/^heron\.png does not open/)).toBeVisible();
    expect(store.logosNow.picks).toEqual([]);
  });

  it('takes many at once, each for the record its file is named after', async () => {
    const { store } = await open(withFile());
    await choose(
      'Many at once',
      picture('Project Heron.png'),
      picture('old-mill-logo.png'),
      new File(['no picture'], 'Kelp.png'),
      picture('holiday.png'),
      picture('project heron (1).png'),
    );
    expect(
      await screen.findByText('2 logos added: Project Heron and Old Mill Advisors.'),
    ).toBeVisible();
    expect(
      screen.getByText(/^Not used: Kelp\.png, holiday\.png and project heron \(1\)\.png\./),
    ).toBeVisible();
    expect(store.logosNow.picks).toMatchObject([
      { record: 'company:projectheron', picture: OWN },
      { record: 'sponsor:oldmilladvisors', picture: OWN },
    ]);
  });

  it('needs no file of logos for pictures of their own', async () => {
    const { store } = await open();
    expect(await screen.findByText('0 of 5 sponsors and companies have a logo.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Add a logo: Kelp' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('searchbox')).toBeNull();
    await choose('A picture of your own', picture('kelp.png'));
    await waitFor(() => {
      expect(rowsOf('With a logo')).toEqual(['KelpCompanyChosen by Alex ExampleAnotherNone']);
    });
    expect(store.logosNow.library).toBeNull();
  });

  it("is given and taken away on the record's own page", async () => {
    await open(withFile());
    const page = within(screen.getByRole('complementary'));
    await userEvent.click(await page.findByRole('button', { name: 'Add a logo' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'A logo for Kelp' }));
    expect(dialog.queryByRole('button', { name: 'Show no logo' })).toBeNull();
    await choose('A picture of your own', picture('kelp.png'));
    await userEvent.click(await page.findByRole('button', { name: 'Change the logo' }));
    expect(screen.getByText('Kelp has its logo.')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Show no logo' }));
    const add = await page.findByRole('button', { name: 'Add a logo' });
    // Who goes back leaves the question behind with its page.
    await userEvent.click(add);
    await screen.findByRole('dialog');
    fireEvent(window, new HashChangeEvent('hashchange'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('says why a word was not kept', async () => {
    const store = withFile();
    await open(store);
    const yes = await screen.findByRole('button', { name: 'Yes, use it: Kelp' });
    store.refusal = new RefusedError('Your access is to read.');
    await userEvent.click(yes);
    expect(await screen.findByText('Your access is to read.')).toBeInTheDocument();
  });

  it('only shows them to a reader', async () => {
    const store = withFile();
    store.seat = { ...store.seat, role: 'reader' };
    await open(store);
    expect(await screen.findByText('2 of 5 sponsors and companies have a logo.')).toBeVisible();
    expect(screen.queryByLabelText('File of logos')).toBeNull();
    expect(screen.queryByLabelText('Many at once')).toBeNull();
    expect(screen.queryByRole('button', { name: /Kelp|Dunegrass|logo/ })).toBeNull();
  });
});
