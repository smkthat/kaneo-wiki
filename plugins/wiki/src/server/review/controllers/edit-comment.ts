import { commentInput } from "../../../shared/review/contracts.js";
import { param, readBody } from "../../routes/support.js";
import { changeComment } from "../comments.js";
import type { ReviewRequest, RunReview } from "./review-request.js";

export function editComment(run: RunReview) {
  return async (c: ReviewRequest) => {
    const { body } = await readBody(c, commentInput);
    await run(c, (s) => changeComment(s, param(c, "threadId"), param(c, "commentId"), body));
    return c.body(null, 204);
  };
}
