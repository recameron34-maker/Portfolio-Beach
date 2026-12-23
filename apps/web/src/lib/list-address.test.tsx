import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { ListSearch } from '../components/ListSearch.js';
import { searchNow, setSearch } from '../test/router-mock.js';
import { noFilters, useListAddress } from './list-address.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

afterEach(cleanup);

function Page(): ReactNode {
  const [address, narrowBy] = useListAddress('notices');
  return (
    <>
      <ListSearch words={address.q} narrowBy={narrowBy} />
      <output>{JSON.stringify(address)}</output>
      <button type="button" onClick={() => narrowBy({ settled: 'no', state: '' })}>
        Open ones
      </button>
      <button type="button" onClick={() => narrowBy(noFilters('notices'))}>
        Clear filters
      </button>
    </>
  );
}
const box = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('Search');
const read = (): unknown => JSON.parse(screen.getByRole('status').textContent ?? '');

describe('what a list is narrowed by, in the address', () => {
  it('reads it there, and changes the filters it is given and nothing else', async () => {
    setSearch({ q: 2021, state: 'Received', settled: 'maybe', from: 'home' });
    render(<Page />);
    expect(box().value).toBe('2021');
    expect(read()).toEqual({ q: '2021', state: 'Received' });
    await userEvent.click(screen.getByRole('button', { name: 'Open ones' }));
    expect(searchNow()).toEqual({ q: 2021, settled: 'no', from: 'home' });
    expect(read()).toEqual({ q: '2021', settled: 'no' });
  });

  it('takes every filter of the list away, and nothing else the address says', async () => {
    setSearch({ q: 'trial', state: 'Received', settled: 'no', from: 'home' });
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(searchNow()).toEqual({ from: 'home' });
    expect(read()).toEqual({});
    expect(box().value).toBe('');
  });

  it('takes the words once typing stops, and none at once', async () => {
    render(<Page />);
    await userEvent.type(box(), 'trial ');
    expect(searchNow()).toEqual({});
    await waitFor(() => expect(searchNow()).toEqual({ q: 'trial' }));
    // The space that is still being typed stays where it is.
    expect(box().value).toBe('trial ');
    await userEvent.type(box(), 'cedar');
    await waitFor(() => expect(searchNow()).toEqual({ q: 'trial cedar' }));
    await userEvent.clear(box());
    expect(searchNow()).toEqual({});
  });

  it('shows the words of an address that was opened over what was typed', async () => {
    render(<Page />);
    await userEvent.type(box(), 'trial');
    act(() => setSearch({ q: 'beach' }));
    expect(box().value).toBe('beach');
    act(() => setSearch({}));
    expect(box().value).toBe('');
  });
});
