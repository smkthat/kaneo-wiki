/** Coordinate writes and cache refreshes for one task or document panel. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { type WikiScope, wikiKey } from "../../lib/wiki-data.js";

type Options<Input> = {
  mutationFn: (input: Input) => Promise<unknown>;
  onSuccess: (input: Input) => void;
};

/** Ignore overlapping actions until the write and its scoped refresh settle. Failures require an explicit retry. */
export function usePageLinkMutation<Input>(scope: WikiScope, { mutationFn, onSuccess }: Options<Input>) {
  const client = useQueryClient();
  const writing = useRef(false);
  const mutation = useMutation({
    mutationFn,
    retry: false,
    onSuccess: async (_, input) => {
      onSuccess(input);
      await client.invalidateQueries({ queryKey: wikiKey(scope) });
    },
    onSettled: () => {
      writing.current = false;
    },
  });

  /** Claim the panel immediately, before the pending render disables its controls. */
  function mutate(input: Input) {
    if (writing.current || mutation.isPending) return false;
    writing.current = true;
    mutation.mutate(input);
    return true;
  }

  /** Never detach the mutation observer while a write can still report an error. */
  function resetIfIdle() {
    if (writing.current || mutation.isPending) return false;
    mutation.reset();
    return true;
  }

  return {
    mutate,
    resetIfIdle,
    isPending: mutation.isPending,
    pending: mutation.isPending ? mutation.variables : null,
    isError: mutation.isError,
    error: mutation.error,
  };
}
