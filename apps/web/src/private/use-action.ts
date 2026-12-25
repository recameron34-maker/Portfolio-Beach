import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useDesk } from './desk-context.js';
import { SignedOutError } from './server.js';
import type { Outcome } from './team-parts.js';
import { wordsOf } from './words.js';

type Say = (said: Outcome | null) => void;

/** One action with the store: it says its result or its refusal, and the lists are read again. */
export function useAction<A, R>(
  say: Say,
  work: (input: A) => Promise<R>,
  done: (result: R, input: A) => string,
): { run: (input: A) => void; busy: boolean } {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: work,
    onMutate: () => {
      say(null);
    },
    onSuccess: (result, input) => {
      say({ tone: 'good', text: done(result, input) });
      return queryClient.invalidateQueries({ queryKey: ['private'] });
    },
    onError: (error) => {
      if (error instanceof SignedOutError) void desk.check();
      say({ tone: 'bad', text: wordsOf(error) });
    },
  });
  return { run: action.mutate, busy: action.isPending };
}
