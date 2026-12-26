import { act } from "react";
import { vi } from "vitest";

/** Hold a synthetic response until the test reaches the intended UI state. */
export function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Value>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** Flush scheduled query notifications before checking the DOM. */
export function until(assert: () => void) {
  return vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    assert();
  });
}
