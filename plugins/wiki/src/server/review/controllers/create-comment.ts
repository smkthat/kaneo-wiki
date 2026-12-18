import { commentInput } from "../../../shared/review/contracts.js";
import { param, readBody } from "../../routes/support.js";
import { addComment } from "../comments.js";
import type { ReviewRequest, RunReview } from "./review-request.js";

export function createComment(run: RunReview) {
  return async (c: ReviewRequest) => {
    const { body } = await readBody(c, commentInput);
    return c.json(await run(c, (s) => addComment(s, param(c, "threadId"), body)), 201);
  };
}
