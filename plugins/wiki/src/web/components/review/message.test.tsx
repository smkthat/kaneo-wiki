// @vitest-environment jsdom

import { act } from "react";
import { expect, it } from "vitest";
import { api, button, click, enter, pressKey } from "./review-fixture.js";

/** Return the selected member announced by the field. */
function activeMember(field: HTMLTextAreaElement) {
  const active = field.getAttribute("aria-activedescendant");
  if (!active) throw new Error("Missing active mention");
  const option = document.getElementById(active);
  expect(option?.getAttribute("role")).toBe("option");
  expect(option?.getAttribute("aria-selected")).toBe("true");
  return option?.textContent;
}

it("wraps mention navigation and inserts a member at the caret without submitting", async () => {
  await click("Comment");
  const field = await enter("Add comment", "Hi @, please review", 4);
  expect(document.querySelector('[role="listbox"]')?.id).toBe(field.getAttribute("aria-controls"));
  expect(activeMember(field)).toBe("Jordan");
  await pressKey(field, "ArrowUp");
  expect(activeMember(field)).toBe("Alex");
  await pressKey(field, "ArrowDown");
  expect(activeMember(field)).toBe("Jordan");

  const key = await pressKey(field, "Enter");
  expect(key.defaultPrevented).toBe(true);
  expect(field.value).toBe("Hi @[Jordan](user:other), please review");
  expect(document.activeElement).toBe(field);
  expect(field.selectionStart).toBe(field.value.indexOf(","));
  expect(field.selectionEnd).toBe(field.selectionStart);
  expect(field.hasAttribute("aria-activedescendant")).toBe(false);
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

it("lets Escape dismiss mention choices before the review can prompt to discard the draft", async () => {
  await click("Comment");
  const field = await enter("Add comment", "@al");
  expect(activeMember(field)).toBe("Alex");
  const key = await pressKey(field, "Escape");
  expect(key.defaultPrevented).toBe(true);
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(field.value).toBe("@al");

  await pressKey(field, "Escape");
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Discard draft?");
  expect(api.post).not.toHaveBeenCalled();
});

it("leaves mention navigation, selection and submission to the IME while composing", async () => {
  await click("Comment");
  const field = await enter("Add comment", "@");
  expect(activeMember(field)).toBe("Jordan");
  await act(async () => field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })));
  const navigation = await pressKey(field, "ArrowDown", { isComposing: true });
  const selection = await pressKey(field, "Enter", { isComposing: true });
  const submission = await pressKey(field, "Enter", { isComposing: true, ctrlKey: true });
  expect(navigation.defaultPrevented).toBe(false);
  expect(selection.defaultPrevented).toBe(false);
  expect(submission.defaultPrevented).toBe(false);
  expect(activeMember(field)).toBe("Jordan");
  expect(field.value).toBe("@");
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));

  await pressKey(field, "ArrowDown");
  expect(activeMember(field)).toBe("Alex");
});

it.each([{ ctrlKey: true }, { metaKey: true }])(
  "submits a nonempty message using %j even with mention choices open",
  async (modifiers) => {
    await click("Comment");
    const field = await enter("Add comment", "   ");
    await pressKey(field, "Enter", modifiers);
    expect(api.post).not.toHaveBeenCalled();
    await enter("Add comment", "Review @al");
    expect(activeMember(field)).toBe("Alex");

    const key = await pressKey(field, "Enter", modifiers);
    expect(key.defaultPrevented).toBe(true);
    expect(api.post).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/review\/threads\?/), {
      body: "Review @al",
      anchor: undefined,
      suggestionId: undefined,
    });
  },
);

it("allows a mention to reach 4000 characters and rejects adding one past that limit", async () => {
  await click("Comment");
  const mention = "@[Alex](user:me) ";
  const atLimit = `${"x".repeat(4000 - mention.length - 1)} `;
  const tooLong = `x${atLimit}@al`;
  const field = await enter("Add comment", tooLong);
  expect(field.maxLength).toBe(4000);
  expect(activeMember(field)).toBe("Alex");
  await pressKey(field, "Enter");
  expect(field.value).toBe(tooLong);
  expect(activeMember(field)).toBe("Alex");

  await enter("Add comment", `${atLimit}@al`);
  await pressKey(field, "Enter");
  expect(field.value).toBe(atLimit + mention);
  expect(field.value.length).toBe(4000);
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

it("opens a mention with the button at 3998 characters and disables the button above that", async () => {
  await click("Comment");
  const text = "x".repeat(3998);
  const field = await enter("Add comment", `${text}x`);
  expect(button("Mention a member")?.disabled).toBe(true);
  await enter("Add comment", text);
  expect(button("Mention a member")?.disabled).toBe(false);
  await click("Mention a member");
  expect(field.value).toBe(`${text} @`);
  expect(field.value.length).toBe(4000);
  expect(field.selectionStart).toBe(4000);
  expect(document.activeElement).toBe(field);
  expect(activeMember(field)).toBe("Jordan");
  expect(button("Mention a member")?.disabled).toBe(true);
});
