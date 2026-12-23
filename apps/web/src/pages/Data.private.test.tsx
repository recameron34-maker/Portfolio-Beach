import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import definitions from '../../../../config/definitions.json';
import { mockApi, ok } from '../test/api-mock.js';
import { dictionaryFixture } from '../test/fixtures-everything.js';
import { renderWithQuery } from '../test/render.js';
import { DataDictionaryPage } from './Data.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('says what the figures are and what they are judged by, and none of the settings of the build', async () => {
  mockApi({ '/api/v1/data-dictionary': ok(dictionaryFixture(definitions)) });
  renderWithQuery(<DataDictionaryPage />);
  expect(await screen.findByTestId('limits')).toHaveTextContent('Net debt above 6.0x EBITDA');
  expect(screen.getByTestId('figures-returns')).toHaveTextContent('Gross IRR');
  // The one table says what each column of the file of everything holds.
  expect(screen.getAllByRole('table')).toEqual([
    screen.getByRole('table', { name: 'Columns of the data file' }),
  ]);
  expect(document.body).not.toHaveTextContent(/platform stack|agent models|mock/i);
});
