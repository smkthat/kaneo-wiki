// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { taskOccurrences } from "../src/domain/task-occurrences.js";
import { publishedTaskOccurrences } from "../src/server/task-source.js";
import {
	createWikiExtensions,
	serializeWikiMarkdown,
} from "../src/web/editor/markdown.js";
import {
	applyEntity,
	entityMarkRange,
	switchEntityDisplay,
} from "../src/web/editor/entities/commands.js";
import {
	createEntitySchema,
	entityKinds,
	entityNames,
	readEntity,
} from "../src/web/editor/entities/schema.js";
import { translate } from "./translate.js";

let editor: Editor | undefined;

function open(content = "<p>before chosen after</p>") {
	editor = new Editor({
		extensions: [StarterKit, ...createEntitySchema()],
		content,
	});
	return editor;
}

afterEach(() => {
	editor?.destroy();
	editor = undefined;
});

describe("Wiki entity schema", () => {
	it.each([
		["Open <code>CLI</code> now", 1],
		["<code>CLI</code> in <code>PATH</code>", 1],
		["<code>CLI</code>", 0],
	] as const)(
		"counts a marked phrase once unless it is all code: %s",
		(text, count) => {
			const instance = new Editor({
				extensions: createWikiExtensions(),
				content: `<p>${text}</p>`,
			});
			editor = instance;
			const ref = { kind: "task", id: "task-1" } as const;
			const selection = { from: 1, to: 1 + instance.getText().length };
			expect(applyEntity(instance, selection, ref, "link")).toBe(true);
			const doc = instance.state.doc;
			expect(entityMarkRange(instance, 2, ref)).toEqual(selection);
			const expected = count
				? [{ ...selection, taskId: ref.id, atom: false }]
				: [];
			expect(taskOccurrences(doc)).toEqual(expected);
			expect(
				publishedTaskOccurrences(serializeWikiMarkdown(instance, doc)),
			).toEqual(expected);
			expect(
				switchEntityDisplay(instance, selection, ref, "link", "inline"),
			).toBe(true);
			expect(taskOccurrences(instance.state.doc)).toEqual([
				{ taskId: ref.id, from: 1, to: 2, atom: true },
			]);
		},
	);

	it.each(entityKinds)(
		"stores just the ID and kind for each %s display",
		(kind) => {
			const reference = { kind, id: "entity-1", title: "Private name" };
			for (const display of ["inline", "mention", "card", "link"] as const) {
				const instance = open();
				expect(
					applyEntity(instance, { from: 8, to: 14 }, reference, display),
				).toBe(true);
				const json = JSON.stringify(instance.getJSON());
				expect(json).toContain(entityNames[display]);
				expect(json).toContain(JSON.stringify({ kind, id: "entity-1" }));
				expect(json).not.toContain("Private name");
				expect(instance.getText()).toContain("before ");
				expect(instance.getText()).toContain(" after");
				instance.destroy();
			}
		},
	);

	it("preserves author text and formatting when applying a reference mark", () => {
		const instance = open(
			'<p>before <a href="/old"><strong>chosen</strong></a> after</p>',
		);
		expect(
			applyEntity(
				instance,
				{ from: 8, to: 14 },
				{ kind: "page", id: "page-2" },
				"link",
			),
		).toBe(true);
		expect(instance.getText()).toBe("before chosen after");
		expect(instance.getHTML()).toContain("<strong>");
		expect(instance.getHTML()).not.toContain("/old");
	});

	it("switches displays without replacing neighboring text or copying a resolved label", () => {
		const instance = open();
		const reference = { kind: "task", id: "task-1" } as const;
		const range = { from: 8, to: 14 };
		expect(applyEntity(instance, range, reference, "inline")).toBe(true);
		expect(
			switchEntityDisplay(
				instance,
				{ from: 8, to: 9 },
				reference,
				"inline",
				"card",
			),
		).toBe(true);
		expect(instance.state.doc.child(1).type.name).toBe(entityNames.card);
		const cardPos = instance.state.doc.child(0).nodeSize;
		expect(
			switchEntityDisplay(
				instance,
				{ from: cardPos, to: cardPos + 1 },
				reference,
				"card",
				"mention",
			),
		).toBe(true);
		expect(
			switchEntityDisplay(
				instance,
				{ from: cardPos + 1, to: cardPos + 2 },
				reference,
				"mention",
				"link",
			),
		).toBe(true);
		expect(instance.getText()).toContain("Task reference");
		expect(instance.getText()).toContain("before ");
		expect(instance.getText()).toContain(" after");
	});

	it("localizes newly inserted placeholder links without rewriting authored text", () => {
		const instance = open();
		const ru = translate("ru-RU");
		const reference = { kind: "project", id: "p1" } as const;
		expect(
			applyEntity(instance, { from: 1, to: 1 }, reference, "link", { t: ru }),
		).toBe(true);
		expect(instance.getText()).toBe(
			`${ru("entityProjectReference")}before chosen after`,
		);
	});

	it("rejects malformed or fabricated entity attributes", () => {
		const instance = open(
			'<p><span data-wiki-entity="wikiEntityInline" data-kind="team" data-id="entity">fallback</span></p>',
		);
		expect(instance.getText()).toBe("fallback");
		expect(readEntity({ kind: "page", id: "https://example.test" })).toBe(null);
		expect(readEntity({ kind: "page", id: "" })).toBe(null);
		expect(
			applyEntity(
				instance,
				{ from: 1, to: 1 },
				{ kind: "page", id: "../../private" },
				"inline",
			),
		).toBe(false);
	});
});
