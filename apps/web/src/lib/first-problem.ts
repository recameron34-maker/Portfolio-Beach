import { useEffect } from 'react';

/**
 * To the first field of a form that needs another look, after each try to send it and each answer
 * that came back: the button that was pressed can stand out of sight of what it waits for. Where
 * no field is marked, `orElse` names the one to go to.
 */
export function useFirstProblem(
  formId: string,
  tries: number,
  answer?: unknown,
  orElse?: string,
): void {
  useEffect(() => {
    if (tries === 0) return;
    const marked = document
      .getElementById(formId)
      ?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (marked ?? (orElse === undefined ? null : document.getElementById(orElse)))?.focus();
  }, [tries, answer, formId, orElse]);
}
