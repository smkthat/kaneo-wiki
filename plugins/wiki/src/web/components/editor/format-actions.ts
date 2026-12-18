import type { Editor } from "@tiptap/core";
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  Braces,
  Code,
  Columns3,
  Grid2x2X,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Merge,
  PanelLeft,
  PanelTop,
  Quote,
  Rows3,
  Split,
  Square,
  Strikethrough,
  Table2,
  Underline,
} from "lucide-react";
import type { EditorTranslationKey } from "../../../shared/document/translations.js";

type FormatAction = {
  title: EditorTranslationKey;
  icon: LucideIcon;
  mark?: string;
  attrs?: { level: number };
  run: (editor: Editor) => boolean;
};

const blocks: FormatAction[] = [
  ...(
    [
      { level: 2, title: "editorHeadingTwo", icon: Heading2 },
      { level: 3, title: "editorHeadingThree", icon: Heading3 },
      { level: 4, title: "editorHeadingFour", icon: Heading4 },
      { level: 5, title: "editorHeadingFive", icon: Heading5 },
      { level: 6, title: "editorHeadingSix", icon: Heading6 },
    ] as const
  ).map(({ level, title, icon }) => ({
    title,
    icon,
    mark: "heading",
    attrs: { level },
    run: (editor: Editor) => editor.chain().focus().toggleHeading({ level }).run(),
  })),
  {
    title: "editorBulletList",
    icon: List,
    mark: "bulletList",
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    title: "editorTaskList",
    icon: ListTodo,
    mark: "taskList",
    run: (editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    title: "editorOrderedList",
    icon: ListOrdered,
    mark: "orderedList",
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    title: "editorQuote",
    icon: Quote,
    mark: "blockquote",
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    title: "editorCodeBlock",
    icon: Braces,
    mark: "codeBlock",
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    title: "editorInsertTable",
    icon: Table2,
    run: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
];

export const marks: FormatAction[] = [
  {
    title: "editorBold",
    icon: Bold,
    mark: "bold",
    run: (editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    title: "editorItalic",
    icon: Italic,
    mark: "italic",
    run: (editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    title: "editorCode",
    icon: Code,
    mark: "code",
    run: (editor) => editor.chain().focus().toggleCode().run(),
  },
  {
    title: "editorUnderline",
    icon: Underline,
    mark: "underline",
    run: (e) => e.chain().focus().toggleUnderline().run(),
  },
  {
    title: "editorStrike",
    icon: Strikethrough,
    mark: "strike",
    run: (e) => e.chain().focus().toggleStrike().run(),
  },
  {
    title: "editorHighlight",
    icon: Highlighter,
    mark: "highlight",
    run: (e) => e.chain().focus().toggleHighlight({ color: "#facc1555" }).run(),
  },
];

export const tableActions = [
  { command: "addColumnBefore", icon: BetweenVerticalStart },
  { command: "addColumnAfter", icon: BetweenVerticalEnd },
  {
    command: "deleteColumn",
    icon: Columns3,
    destructive: true,
    separator: true,
  },
  { command: "addRowBefore", icon: BetweenHorizontalStart },
  { command: "addRowAfter", icon: BetweenHorizontalEnd },
  { command: "deleteRow", icon: Rows3, destructive: true, separator: true },
  { command: "toggleHeaderRow", icon: PanelTop },
  { command: "toggleHeaderColumn", icon: PanelLeft },
  { command: "toggleHeaderCell", icon: Square },
  { command: "mergeCells", icon: Merge },
  { command: "splitCell", icon: Split, separator: true },
  { command: "deleteTable", icon: Grid2x2X, destructive: true },
] as const;

export const formatActions = [...marks, ...blocks];
