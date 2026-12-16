import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FocusManagerHost } from './focus-manager.js';

/**
 * Renders a page inside a fresh query client that never retries, so a failing read settles at
 * once, and with Fluent's focus manager held as the app shell holds it.
 */
export function renderWithQuery(ui: ReactElement): RenderResult {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FocusManagerHost>{ui}</FocusManagerHost>
    </QueryClientProvider>,
  );
}
