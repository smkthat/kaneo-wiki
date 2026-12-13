// @vitest-environment jsdom
import type { ButtonProps } from "@kaneo/plugin-sdk/ui";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { WikiLayout } from "../src/web/wiki-layout.js";
import { translate } from "./translate.js";

const key = "test-sidebar";

function Button({ size: _size, variant: _variant, ...props }: ButtonProps) {
	return <button {...props} />;
}

afterEach(() => {
	localStorage.clear();
	vi.unstubAllGlobals();
});

it("restores the user's width and tree after hiding the panel and reopening Wiki", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
		ui: { Button },
		useT: () => translate("en-US"),
	});
	const host = document.createElement("div");
	const root = createRoot(host);
	const render = async () =>
		act(async () =>
			root.render(
				<WikiLayout
					storageKey={key}
					sidebar={() => <input defaultValue="Page" />}
				>
					<section className="wiki-main" />
				</WikiLayout>,
			),
		);
	try {
		await render();
		const panel = host.querySelector<HTMLElement>(".wiki-sidebar-slot");
		const resize = host.querySelector("hr");
		const button = host.querySelector("button");
		const tree = host.querySelector("input");
		if (!panel || !resize || !button || !tree)
			throw new Error("Missing sidebar controls");
		expect(button.getAttribute("aria-controls")).toBe(panel.id);
		const main = host.querySelector(".wiki-main");
		await act(async () => {
			resize.dispatchEvent(
				new KeyboardEvent("keydown", {
					key: "ArrowRight",
					shiftKey: true,
					bubbles: true,
				}),
			);
		});
		expect(resize.getAttribute("aria-valuenow")).toBe("272");
		await act(async () => button.click());
		expect(panel.hidden).toBe(true);
		expect(resize.hidden).toBe(true);
		expect(button.getAttribute("aria-expanded")).toBe("false");
		expect(host.querySelector(".wiki-main")).toBe(main);
		await act(async () => button.click());
		expect(host.querySelector("input")).toBe(tree);
		expect(resize.getAttribute("aria-valuenow")).toBe("272");
		await act(async () => button.click());
		await act(async () => root.render(null));
		await render();
		const restored = host.querySelector("button");
		expect(restored?.getAttribute("aria-expanded")).toBe("false");
		await act(async () => restored?.click());
		expect(host.querySelector("hr")?.getAttribute("aria-valuenow")).toBe("272");
	} finally {
		await act(async () => root.unmount());
	}
});
