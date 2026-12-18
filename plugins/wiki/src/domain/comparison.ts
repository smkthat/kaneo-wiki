import type { TokenEncoder } from "@tiptap/pm/changeset";
import type { Mark, Node } from "@tiptap/pm/model";
import { StepMap } from "@tiptap/pm/transform";

// The default encoder ignores marks and attributes. Both are part of a Wiki edit.
const markKeys = new WeakMap<readonly Mark[], string>();
export const tokens: TokenEncoder<string | number> = {
  encodeCharacter(code, marks) {
    if (!marks.length) return code;
    let key = markKeys.get(marks);
    if (!key) {
      key = JSON.stringify(marks);
      markKeys.set(marks, key);
    }
    return code + key;
  },
  encodeNodeStart: (node) => JSON.stringify([node.type.name, node.attrs, node.marks]),
  encodeNodeEnd: () => -1,
  compareTokens: (a, b) => a === b,
};

// Keep unchanged blocks out of the bounded Myers diff, even for long pages.
export function changedBlocks(a: Node, b: Node) {
  if (a.childCount !== b.childCount) return new StepMap([0, a.content.size, b.content.size]);
  const ranges: number[] = [];
  a.forEach((node, offset, index) => {
    const other = b.child(index);
    if (!node.eq(other)) ranges.push(offset, node.nodeSize, other.nodeSize);
  });
  return new StepMap(ranges);
}
