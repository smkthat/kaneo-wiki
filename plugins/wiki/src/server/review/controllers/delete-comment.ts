import { param } from "../../routes/support.js";
import { changeComment } from "../comments.js";
import type { ReviewRequest, RunReview } from "./review-request.js";

export function deleteComment(run: RunReview) {
  return async (c: ReviewRequest) => {
    await run(c, (s) => changeComment(s, param(c, "threadId"), param(c, "commentId")));
    return c.body(null, 204);
  };
}
