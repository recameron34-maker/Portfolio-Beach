import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startTextSize, textSize } from '../app/text-size.js';
import { renderWithQuery } from '../test/render.js';
import { TextSize } from './TextSize.js';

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
});
