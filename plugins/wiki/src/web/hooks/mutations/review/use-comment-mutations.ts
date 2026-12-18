import { type ApiClient, isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../use-wiki-t.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { NewThread, NewBatch, NewSuggestion, ReviewDecision } from "../../../../shared/review/contracts.js";
import { createComment } from "../../../fetchers/review/create-comment.js";
import { editComment } from "../../../fetchers/review/edit-comment.js";
import { deleteComment } from "../../../fetchers/review/delete-comment.js";
import { createThread, deleteThread, resolveThread } from "../../../fetchers/review/threads.js";
import { createSuggestion, decideSuggestions } from "../../../fetchers/review/suggestions.js";
import type { WikiPage } from "../../../../contracts.js";

type Options = {
  api: ApiClient;
  path: string;
  root: readonly string[];
  key: readonly string[];
  revoke: () => void;
  flush?: () => Promise<WikiPage>;
  onAccepted?: (page: WikiPage) => void;
};

// One pending state protects all writes while switching review tabs.
export function useCommentMutations({ api, path, root, key, revoke, flush, onAccepted }: Options) {
  const t = useWikiT();
  const client = useQueryClient();
  const reload = () => client.invalidateQueries({ queryKey: key });
  const mutation = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: (run: () => Promise<{ id: string } | { ids: string[] } | void>) => run(),
    onSuccess: reload,
    onError: (error) => {
      if (!isPluginApiError(error)) return;
      if (error.status === 401 || error.status === 403) revoke();
      if (error.status === 409) void client.invalidateQueries({ queryKey: root });
    },
  });
  const error = mutation.error;
  const conflict = isPluginApiError(error) && error.status === 409;
  const trouble = error ? (conflict ? t("reviewConflict") : t("reviewSaveFailed")) : null;

  async function decide(input: ReviewDecision) {
    await mutation.mutateAsync(async () => {
      if (flush && (await flush()).revision !== input.expectedRevision) {
        throw Object.assign(new Error("Page changed"), { status: 409 });
      }
      const saved = await decideSuggestions(api, path, input);
      if (input.decision === "accept") {
        client.setQueryData([...root, "page", saved.id], saved);
        void client.invalidateQueries({
          queryKey: [...root, "revisions", saved.id],
        });
        void client.invalidateQueries({ queryKey: [...root, "pages"] });
        onAccepted?.(saved);
      }
    });
  }

  const save = mutation.mutateAsync;
  return {
    conflict,
    trouble,
    reload,
    decide,
    pending: mutation.isPending,
    reset: mutation.reset,
    createThread: (input: NewThread) => save(() => createThread(api, path, input)),
    deleteThread: (threadId: string) => save(() => deleteThread(api, path, threadId)),
    resolveThread: (threadId: string, resolved: boolean) => save(() => resolveThread(api, path, threadId, resolved)),
    createComment: (threadId: string, body: string) => save(() => createComment(api, path, threadId, body)),
    editComment: (threadId: string, id: string, body: string) => save(() => editComment(api, path, threadId, id, body)),
    deleteComment: (threadId: string, id: string) => save(() => deleteComment(api, path, threadId, id)),
    suggest: async (input: NewSuggestion | NewBatch) => {
      const result = await save(() => createSuggestion(api, path, input));
      if (!result) return "";
      return "id" in result ? result.id : (result.ids?.[0] ?? "");
    },
  };
}
