/** Coordinate writes and cache refreshes for one task or document panel. */
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { type WikiScope, wikiKey } from "../../lib/wiki-data.js";

type Options<Input> = {
  mutationFn: (input: Input) => Promise<unknown>;
  onSuccess: (input: Input) => void;
};

/** Keep one page panel locked across remounts until its write and scoped refresh settle. */
export function usePageLinkMutation<Input>(
  scope: WikiScope,
  pageId: string,
  kind: "tasks" | "documents",
  { mutationFn, onSuccess }: Options<Input>,
) {
  const client = useQueryClient();
  const mutationKey = [...wikiKey(scope), kind, pageId];
  const filter = { mutationKey, exact: true };
  const isPending = useIsMutating(filter) > 0;
  const mutation = useMutation({
    mutationKey,
    mutationFn,
    retry: false,
    onSuccess: async (_, input) => {
      onSuccess(input);
      await client.invalidateQueries({ queryKey: wikiKey(scope) });
    },
  });

  /** Read the shared mutation cache synchronously before the pending render disables controls. */
  function mutate(input: Input) {
    if (client.isMutating(filter)) return false;
    mutation.mutate(input);
    return true;
  }

  /** Never detach the mutation observer while a write can still report an error. */
  function resetIfIdle() {
    if (client.isMutating(filter)) return false;
    mutation.reset();
    return true;
  }

  return {
    mutate,
    resetIfIdle,
    isPending,
    pending: mutation.isPending ? mutation.variables : null,
    isError: mutation.isError,
    error: mutation.error,
  };
}
