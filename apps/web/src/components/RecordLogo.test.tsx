import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { LogoContext } from './record-logos.js';
import type { LogoPicture, RecordLogos } from './record-logos.js';
import { HeadLogo, InvestmentLogo, RecordLogo } from './RecordLogo.js';

afterEach(cleanup);

/** Logos that arrive when the test says so. */
function logos(): RecordLogos & { arrive: (name: string, picture: LogoPicture) => void } {
  const there = new Map<string, LogoPicture>();
  const listeners = new Set<() => void>();
  return {
    hasAny: true,
    subscribe: (listen) => {
      listeners.add(listen);
      return () => listeners.delete(listen);
    },
    picture: (kind, name) => there.get(`${kind} ${name}`) ?? null,
    want: vi.fn(),
    arrive: (name, picture) => {
      there.set(name, picture);
      for (const listen of listeners) listen();
    },
  };
}

it('is not there at all where the portal has no logos, as in the demo', () => {
  const { container } = render(<RecordLogo of="company" name="Dunegrass Software" />);
  expect(container).toBeEmptyDOMElement();
});

it('keeps its place in a row, asks for the picture, and shows it when it is there', () => {
  const store = logos();
  render(
    <LogoContext value={store}>
      <RecordLogo of="company" name="Dunegrass Software" />
    </LogoContext>,
  );
  const place = screen.getByTestId('record-logo');
  expect(place).toBeEmptyDOMElement();
  expect(store.want).toHaveBeenCalledWith('company', 'Dunegrass Software');
  act(() => {
    store.arrive('company Dunegrass Software', { src: 'blob:one', isForDark: true });
  });
  const picture = place.querySelector('img');
  expect(picture).toHaveAttribute('src', 'blob:one');
  // The name stands beside it: a screen reader would hear it twice.
  expect(picture).toHaveAttribute('alt', '');
  expect(place).toHaveClass('is-for-dark');
});

it('leaves no gap at the head of a page until it is there', () => {
  const store = logos();
  render(
    <LogoContext value={store}>
      <RecordLogo of="sponsor" name="Harborlight Partners" place="head" />
    </LogoContext>,
  );
  expect(screen.queryByTestId('record-logo')).toBeNull();
  act(() => {
    store.arrive('sponsor Harborlight Partners', { src: 'blob:two', isForDark: false });
  });
  expect(screen.getByTestId('record-logo')).toHaveClass('is-head');
});

it('keeps no place in a row while the portal has no logo at all', () => {
  const { container } = render(
    <LogoContext value={{ ...logos(), hasAny: false }}>
      <RecordLogo of="company" name="Dunegrass Software" />
    </LogoContext>,
  );
  expect(container).toBeEmptyDOMElement();
});

it("is added and changed at the head of a record's own page, by who may", async () => {
  const store = { ...logos(), change: vi.fn() };
  render(
    <LogoContext value={store}>
      <HeadLogo of="company" name="Dunegrass Software" />
    </LogoContext>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Add a logo' }));
  expect(store.change).toHaveBeenLastCalledWith('company', 'Dunegrass Software');
  act(() => {
    store.arrive('company Dunegrass Software', { src: 'blob:one', isForDark: false });
  });
  const change = screen.getByRole('button', { name: 'Change the logo' });
  expect(change.querySelector('img')).toHaveAttribute('src', 'blob:one');
  await userEvent.click(change);
  expect(store.change).toHaveBeenCalledTimes(2);
});

it('is only shown there to a person who may not change it', () => {
  const store = logos();
  render(
    <LogoContext value={store}>
      <HeadLogo of="company" name="Dunegrass Software" />
    </LogoContext>,
  );
  act(() => {
    store.arrive('company Dunegrass Software', { src: 'blob:one', isForDark: false });
  });
  expect(screen.getByTestId('record-logo')).toHaveClass('is-head');
  expect(screen.queryByRole('button')).toBeNull();
});

it('is not asked for where there is no name', () => {
  const store = logos();
  render(
    <LogoContext value={store}>
      <RecordLogo of="sponsor" name={null} />
    </LogoContext>,
  );
  expect(store.want).not.toHaveBeenCalled();
  expect(screen.getByTestId('record-logo')).toBeEmptyDOMElement();
});

it("is the company's beside an investment, and the manager's beside a commitment to a fund", () => {
  const store = logos();
  const of = { companyName: 'Dunegrass Software', sponsorName: 'Harborlight Partners' };
  render(
    <LogoContext value={store}>
      <InvestmentLogo investment={{ ...of, dealType: 'deal_type.co_invest_equity' }} />
      <InvestmentLogo investment={{ ...of, dealType: 'deal_type.primary_fund' }} />
    </LogoContext>,
  );
  expect(vi.mocked(store.want).mock.calls).toEqual([
    ['company', 'Dunegrass Software'],
    ['sponsor', 'Harborlight Partners'],
  ]);
});
