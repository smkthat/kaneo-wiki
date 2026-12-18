import type { TranslateFunction } from "@kaneo/plugin-sdk/web";
import type { Node } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/core";
export function checkboxLabel(t: TranslateFunction, node: Node) {
  const title = node.firstChild?.textContent;
  return title ? t("editorTaskCheckboxTitle", { title }) : t("editorTaskCheckbox");
}

// Tiptap retains these controls across locale changes. Keep the DOM so expanded
// sections, loaded media and marked changes survive an interface language change.
export function refreshNodeLabels(editor: Editor, t: TranslateFunction) {
  editor.state.doc.descendants((node, pos) => {
    const kind = node.type.name;
    if (kind !== "taskItem" && kind !== "details" && kind !== "wikiCallout") return;
    const dom = editor.view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    if (kind === "taskItem") {
      dom.querySelector('[role="checkbox"]')?.setAttribute("aria-label", checkboxLabel(t, node));
    } else if (kind === "details") {
      dom
        .querySelector(":scope > button")
        ?.setAttribute(
          "aria-label",
          t(dom.classList.contains("is-open") ? "editorCollapseDetails" : "editorExpandDetails"),
        );
    } else {
      dom.setAttribute("aria-label", t("editorNote"));
    }
  });
}
