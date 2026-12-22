import { describe, expect, it } from 'vitest';
import type { Runtime } from '@pb/api/dist/composition.js';
import { createPageApp } from './page-app.js';

describe('the API in a page', () => {
  it('says why it did not start, instead of ending the program it is part of', async () => {
    class Unfinished {}
    const module = {
      module: Unfinished,
      providers: [
        {
          provide: 'trial-part',
          useFactory: () => {
            throw new Error('The trial part is not there.');
          },
        },
      ],
    };
    await expect(createPageApp({} as Runtime, { module })).rejects.toThrow(
      'The trial part is not there.',
    );
  });
});
