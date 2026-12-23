import { useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLeaveQuestion } from './leave-question.js';

afterEach(cleanup);

/** A form with one amount, which is written in full once it is left: that counts as typing. */
function Form(): ReactNode {
  const [typed, setTyped] = useState('');
  const { leaving, mayClose, stay, goOn } = useLeaveQuestion(() => typed !== '');
  const [isOpen, setIsOpen] = useState(true);
  const type = (value: string): void => {
    setTyped(value);
    goOn();
  };
  if (!isOpen) return <p>Closed</p>;
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape' && mayClose()) setIsOpen(false);
      }}
    >
      <input
        aria-label="Amount"
        value={typed}
        onChange={(event) => type(event.target.value)}
        onBlur={() => type(typed.replace(/^4400$/, '4,400'))}
      />
      {leaving ? (
        <button type="button" autoFocus onClick={stay}>
          Keep typing
        </button>
      ) : null}
    </div>
  );
}

describe('the question before a form is left', () => {
  it('stands though the field it was asked from is tidied, and leads back to it', async () => {
    render(<Form />);
    const amount = screen.getByRole('textbox', { name: 'Amount' });
    await userEvent.type(amount, '4400{Escape}');
    expect(screen.getByRole('button', { name: 'Keep typing' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Keep typing' }));
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue('4,400');
    await userEvent.type(amount, '0');
    expect(screen.queryByRole('button', { name: 'Keep typing' })).toBeNull();
  });

  it('is not asked where nothing was typed', async () => {
    render(<Form />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Amount' }), '{Escape}');
    expect(screen.getByText('Closed')).toBeInTheDocument();
  });
});
