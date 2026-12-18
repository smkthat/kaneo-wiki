import type { ApiClient } from "@kaneo/plugin-sdk/web";
import type { NewBatch, NewSuggestion, ReviewDecision } from "../../../shared/review/contracts.js";
import type { WikiPage } from "../../../contracts.js";

export function createSuggestion(api: ApiClient, path: string, input: NewSuggestion | NewBatch) {
  return "contents" in input
    ? api.post<{ ids: string[] }>(`${path}/suggestions/batch`, input)
    : api.post<{ id: string }>(`${path}/suggestions`, input);
}

export function decideSuggestions(api: ApiClient, path: string, input: ReviewDecision) {
  return api.post<WikiPage>(`${path}/decisions`, input);
}
