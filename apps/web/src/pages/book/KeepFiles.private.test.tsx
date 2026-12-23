import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { AddFilesPage } from './AddFiles.js';
import { forgetHeldFiles, holdFiles } from './held-files.js';
import { STAND_IN_FILES } from './test-api.js';

/*
 * Papers to keep in the private portal (decision 0041, D24), which has no walls: a file about
 * nothing on record is as open as every other, so nothing is said of who can open it.
 */

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
});

it('says nothing of who can open a paper about nothing on record', async () => {
  setCredential('ops.one');
  mockBookApi();
  renderWithQuery(<AddFilesPage />);
  await screen.findByRole('button', { name: 'Choose files' });
  const { deck, letter, memo } = STAND_IN_FILES;
  act(() => holdFiles([deck, letter, memo].map((name) => fileNamed(name))));
  const card = await screen.findByTestId('files-to-keep');
  await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(4));
  const about = await within(card).findByRole('combobox', { name: `What it is about, ${letter}` });
  expect(about).toHaveValue('');
  expect(card).toHaveTextContent('Named in the file.');
  expect(card).not.toHaveTextContent('can open');
});
