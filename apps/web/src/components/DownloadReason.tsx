import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';

/** Asked for now and then, and it draws on the frame the button of a download stands in. */
const ReasonDialog = lazy(async () => ({
  default: (await import('./WorkflowActions.js')).ReasonDialog,
}));

/** Asks what a large file is for (SEC-5.5), in the words the portal asked with. */
export function DownloadReason({
  asked,
  onCancel,
  onSubmit,
}: {
  asked: string;
  onCancel: () => void;
  onSubmit: (reason: string) => void;
}): ReactNode {
  return (
    <Suspense fallback={null}>
      <ReasonDialog title="Download" subject={asked} onCancel={onCancel} onSubmit={onSubmit} />
    </Suspense>
  );
}
