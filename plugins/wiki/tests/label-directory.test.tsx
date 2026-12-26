// @vitest-environment jsdom
/** Verify directory access, keyboard filters and label editing without a live project. */
import { stubDomMethods } from "./stub-dom-methods.js";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LabelDirectory } from "../src/web/components/tags/directory.js";
import { PageLabels } from "../src/web/components/tags/labels.js";
import { LabelSearch } from "../src/web/components/tags/search.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { translate } from "./translate.js";

const scope = { projectId: "p", workspaceId: "w", userId: "u" };
const first = { id: "x", name: "Old", color: "#78716c", version: 1 };
let allowCreate = true;
let tag = first,
  count = 2;
const get = vi.fn(async (path: string) => {
  const url = new URL(path, "https://example.test");
  if (url.pathname.endsWith("/impact")) return { tag, count, confirmation: String(tag.version) };
  if (url.pathname.endsWith("/access")) return { create: allowCreate, update: true, remove: true };
  return [{ ...tag, count }];
});
const write = vi.fn(async (_path: string, _body: unknown) => {});
let root: Root, host: HTMLElement, client: QueryClient;
beforeEach(() => {
  tag = first;
  allowCreate = true;
  count = 2;
  stubDomMethods(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
      this.querySelector("button")?.focus();
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  get.mockReset();
  write.mockReset();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const api = { get, put: write, post: write };
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button", Input: "input" },
    usePluginApi: () => api,
    useT: () => translate("en-US"),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
});
async function render(child: ReactNode) {
  await act(async () => root.render(<QueryClientProvider client={client}>{child}</QueryClientProvider>));
}
async function settle(check: () => void) {
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    check();
  });
}
function button(label: string, area: ParentNode = document) {
  const result = Array.from(area.querySelectorAll("button")).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === label,
  );
  if (!result) throw new Error("Missing button " + label);
  return result;
}
function openDialog() {
  const element = host.querySelector("dialog");
  if (!element) throw new Error("Missing confirmation dialog");
  return element;
}

async function click(label: string, area: ParentNode = document) {
  await act(async () => button(label, area).click());
}
it.each(["Edit", "Delete"])(
  "refreshes %s on reopen and replaces a conflicting snapshot before confirmation",
  async (action) => {
    await render(<LabelDirectory scope={scope} openPage={vi.fn()} />);
    await settle(() => expect(button(action + " Old")).toBeTruthy());
    const confirm = () => button(action === "Edit" ? "Save" : "Delete " + tag.name, openDialog());
    await click(action + " Old");
    await settle(() => expect(confirm().disabled).toBe(false));
    await click("Close");
    await click(action + " Old");
    await settle(() => expect(confirm().disabled).toBe(false));
    expect(get.mock.calls.filter(([p]) => p.includes("/impact"))).toHaveLength(2);
    if (action === "Edit") await click("Ocean");
    write.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
    tag = { ...first, name: "New", color: "#059669", version: 2 };
    count = 3;
    const submit = button(action === "Edit" ? "Save" : "Delete Old", openDialog());
    await act(async () => submit.click());
    await settle(() => {
      const dialog = openDialog();
      expect(dialog.textContent).toContain("New");
      expect(dialog.textContent).toContain("3");
      expect(confirm().disabled).toBe(false);
      expect(dialog.querySelector("input")?.value).toBe(action === "Edit" ? "New" : undefined);
      expect(dialog.querySelector<HTMLInputElement>('[type="color"]')?.value).toBe(
        action === "Edit" ? "#059669" : undefined,
      );
    });
    expect(write).toHaveBeenCalledTimes(1);
    if (action === "Edit") await click("Ocean");
    await act(async () => confirm().click());
    expect(write.mock.lastCall?.[1]).toEqual(
      action === "Edit" ? { name: "New", color: "#2563eb", confirmation: "2" } : { confirmation: "2" },
    );
    expect(
      get.mock.calls.every(([p]) => new URL(p, "https://example.test").searchParams.get("expectedWorkspaceId") === "w"),
    ).toBe(true);
  },
);

it("allows 110 UUID filters, explains the limit and still allows removal", async () => {
  const tags = Array.from({ length: 111 }, (_, i) => ({
    ...first,
    id: "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
    name: "Tag " + i,
    count: 1,
  }));
  get.mockResolvedValueOnce(tags);
  const onIds = vi.fn();
  const show = (n: number) =>
    render(
      <LabelSearch
        scope={scope}
        query=""
        onQuery={vi.fn()}
        ids={tags.slice(0, n).map((t) => t.id)}
        onIds={onIds}
        mode="any"
        onMode={vi.fn()}
      />,
    );
  await show(109);
  await act(async () => host.querySelector("input")?.click());
  await settle(() => expect(button("Tag 109")).toBeTruthy());
  const option = button("Tag 109");
  await act(async () => {
    option.focus();
    option.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(host.querySelector(".wiki-label-options")).toBeNull();
  expect(document.activeElement).toBe(host.querySelector("input"));
  await act(async () => host.querySelector("input")?.click());
  await act(async () => button("Tag 109").focus());
  await click("Tag 109");
  expect(onIds.mock.lastCall?.[0]).toHaveLength(110);
  await show(110);
  expect(document.activeElement).toBe(host.querySelector("input"));
  await click("Tag 110");
  expect(onIds).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="status"]')?.textContent).toContain("110");
  await click("Remove Tag 0");
  expect(onIds.mock.lastCall?.[0]).toHaveLength(109);
});

it.each(["Remove Old", "Reset filters"])("returns focus to search after %s disappears", async (label) => {
  const onIds = vi.fn();
  const show = (ids: string[]) =>
    render(
      <LabelSearch scope={scope} query="" onQuery={vi.fn()} ids={ids} onIds={onIds} mode="any" onMode={vi.fn()} />,
    );
  await show([first.id]);
  await settle(() => expect(button("Remove Old")).toBeTruthy());
  await act(async () => button(label).focus());
  await click(label);
  expect(onIds).toHaveBeenCalledWith([]);
  await show([]);
  expect(document.activeElement).toBe(host.querySelector("input"));
  expect(host.querySelector(".wiki-label-options")).toBeNull();
});

it("waits for a visible label choice before reading the directory on an unlabelled article", async () => {
  await render(
    <>
      <PageLabels scope={scope} source="Body" />
      <LabelSearch scope={scope} query="" onQuery={vi.fn()} ids={[]} onIds={vi.fn()} mode="any" onMode={vi.fn()} />
    </>,
  );
  expect(get).not.toHaveBeenCalled();
  await act(async () => host.querySelector("input")?.click());
  await settle(() => expect(button("Old")).toBeTruthy());
});

function Draft() {
  const [source, setSource] = useState("---\ntags: [Pending]\n---\nBody");
  const [labels, setLabels] = useState([{ name: "Pending", color: "#059669" }]);
  return (
    <>
      <textarea aria-label="Article body" />
      <PageLabels
        scope={scope}
        source={source}
        pending={labels}
        onChange={(next, selection) => {
          setSource(next);
          setLabels(selection);
        }}
      />
    </>
  );
}

async function startLabel() {
  await render(<Draft />);
  await settle(() => expect(button("Edit labels")).toBeTruthy());
  await click("Edit labels");
  const input = document.querySelector<HTMLInputElement>(".wiki-label-picker input");
  if (!input) throw new Error("Missing label picker");

  const open = async (name: string) => {
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, name);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(`Create “${name}”`);
  };
  await open("A");
  await click("Ocean");
  button("Ocean").focus();
  return { input, open };
}

it.each(["Close", "Escape", "Save"])("starts the next label at Stone after %s", async (exit) => {
  const { input, open } = await startLabel();
  if (exit === "Escape")
    await act(async () => {
      openDialog().dispatchEvent(new Event("cancel", { cancelable: true }));
    });
  else await click(exit);
  expect(host.querySelector("dialog")).toBeNull();
  expect(document.activeElement).toBe(input);
  const chips = await saveNextLabel(open);
  expect(chips).toHaveLength(exit === "Save" ? 3 : 2);
  expect(chips.filter(([name]) => name === "A")).toEqual(exit === "Save" ? [["A", "rgb(37, 99, 235)"]] : []);
});

it("starts the next label at Stone after revoking access", async () => {
  const { input, open } = await startLabel();

  const access = (create: boolean) =>
    client.setQueryData([...wikiKey(scope), "labelAccess"], {
      create,
      update: true,
      remove: true,
    });
  await act(async () => {
    access(false);
  });
  await settle(() => expect(host.querySelector("dialog")).toBeNull());
  await act(async () => input.click());
  const body = host.querySelector("textarea");
  body?.focus();
  await act(async () => {
    access(true);
  });
  expect(document.activeElement).toBe(body);
  if (button("Edit labels").getAttribute("aria-expanded") !== "true") await click("Edit labels");
  await settle(() => expect(button("Create “A”")).toBeTruthy());
  expect(host.querySelector("dialog")).toBeNull();
  const chips = await saveNextLabel(open);
  expect(chips).toHaveLength(2);
});

async function saveNextLabel(open: (name: string) => Promise<void>) {
  await open("B");
  expect(button("Stone").getAttribute("aria-pressed")).toBe("true");
  await click("Save", openDialog());
  const chips = [...host.querySelectorAll<HTMLElement>(".wiki-label-chip")].map((chip) => [
    chip.textContent,
    chip.querySelector("i")?.style.backgroundColor,
  ]);
  expect(chips).toContainEqual(["B", "rgb(120, 113, 108)"]);
  expect(chips).toContainEqual(["Pending", "rgb(5, 150, 105)"]);
  return chips;
}

async function pickerInput() {
  await settle(() => expect(button("Edit labels")).toBeTruthy());
  if (button("Edit labels").getAttribute("aria-expanded") !== "true") await click("Edit labels");
  const input = document.querySelector<HTMLInputElement>(".wiki-label-picker input");
  if (!input) throw new Error("Missing picker input");
  return input;
}
async function fillPicker(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function press(input: HTMLElement, key: string) {
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
}
it("toggles selected labels repeatedly, searches normalized names and restores trigger focus on Escape", async () => {
  await render(<Draft />);
  const input = await pickerInput();
  await fillPicker(input, "  oLD  ");
  expect(button("Old").getAttribute("aria-selected")).toBe("false");
  expect(document.querySelector('[role="option"]')?.textContent).toBe("Old");
  expect(Array.from(document.querySelectorAll("button")).some((el) => el.textContent?.startsWith("Create"))).toBe(
    false,
  );
  await press(input, "Enter");
  expect(button("Old").getAttribute("aria-selected")).toBe("true");
  await click("Old");
  expect(button("Old").getAttribute("aria-selected")).toBe("false");
  await press(input, "ArrowDown");
  await press(input, "ArrowUp");
  await press(input, "1");
  expect(button("Old").getAttribute("aria-selected")).toBe("true");
  await press(input, "Escape");
  expect(document.querySelector(".wiki-label-picker")).toBeNull();
  expect(document.activeElement).toBe(button("Edit labels"));
  expect(write).not.toHaveBeenCalled();
});
it("can assign existing labels without create rights and removes the editor after update access is revoked", async () => {
  allowCreate = false;
  client.setQueryData([...wikiKey(scope), "labelAccess"], {
    create: false,
    update: true,
    remove: false,
  });
  await render(<Draft />);
  const input = await pickerInput();
  await fillPicker(input, "New forbidden");
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
  await fillPicker(input, "Old");
  await click("Old");
  expect(button("Old").getAttribute("aria-selected")).toBe("true");
  await act(async () =>
    client.setQueryData([...wikiKey(scope), "labelAccess"], {
      create: false,
      update: false,
      remove: false,
    }),
  );
  await settle(() => expect(document.querySelector(".wiki-label-picker")).toBeNull());
  expect(host.querySelector(".wiki-label-trigger")).toBeNull();
  expect(host.querySelector(".wiki-labels")?.textContent).toContain("Old");
});
