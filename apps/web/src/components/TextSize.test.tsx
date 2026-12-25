import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startTextSize, textSize } from '../app/text-size.js';
import { renderWithQuery } from '../test/render.js';
import { navigate } from '../test/router-mock.js';
import { TextSize } from './TextSize.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

beforeEach(() => {
  localStorage.clear();
  startTextSize();
});
afterEach(cleanup);

describe('the text size on every page (decision 0045)', () => {
  it('says which size is on, changes the page at once and stays open to try another', async () => {
    const user = userEvent.setup();
    renderWithQuery(<TextSize />);
    await user.click(screen.getByRole('button', { name: 'Text size' }));
    expect(screen.getByRole('menuitemradio', { name: 'Standard' })).toBeChecked();
    await user.click(screen.getByRole('menuitemradio', { name: 'Largest' }));
    expect(textSize()).toBe('largest');
    expect(document.documentElement.style.getPropertyValue('--pb-text-size')).toBe('1.3');
    expect(screen.getByRole('menuitemradio', { name: 'Largest' })).toBeChecked();
    await user.click(screen.getByRole('menuitemradio', { name: 'Large' }));
    expect(textSize()).toBe('large');
    expect(screen.getByRole('menuitemradio', { name: 'Largest' })).not.toBeChecked();
  });

  it('leads to everything else a person can change, and closes what it stands in', async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn();
    renderWithQuery(<TextSize onLeave={onLeave} />);
    await user.click(screen.getByRole('button', { name: 'Text size' }));
    await user.click(screen.getByRole('menuitem', { name: 'All preferences' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/preferences' });
    expect(onLeave).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menuitem', { name: 'All preferences' })).toBeNull();
  });
});
