/** Build insertion and block action menus for the editor toolbar and slash commands. */
import type { Editor } from "@tiptap/core";
import {
  ArrowDown,
  ArrowUp,
  AtSign,
  AudioLines,
  Braces,
  ChevronRight,
  CircleCheck,
  Copy,
  File,
  FileText,
  Folder,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Image,
  Info,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Minus,
  Paperclip,
  Plus,
  Quote,
  Radical,
  Smile,
  Table2,
  Text,
  Trash2,
  User,
  Video,
} from "lucide-react";
import { activeBlockPosition, actOnBlock } from "./block-commands.js";
import { openEntityPicker } from "./entities/index.js";
import type { PanelName } from "./format-panel.js";
import { openMediaPicker } from "./media/index.js";
import type { EditorTranslationKey } from "../../../shared/document/translations.js";

export type Choice = { key: EditorTranslationKey; icon: LucideIcon; run: () => void };
export type Menu = "insert" | "block";
export type BlockPickerProps = { editor: Editor; panel: (name: PanelName) => void };

export function showBlocks(editor: Editor, menu: Menu = "insert") {
  editor.view.focus();
  editor.view.dom.dispatchEvent(new CustomEvent("wiki-blocks", { detail: menu }));
}

/** Pair each heading level with the icon for the command it applies. */
export function choices({ editor: e, panel }: BlockPickerProps, mode: Menu): Choice[] {
  const block = activeBlockPosition(e.state);
  const chain = () => e.chain().focus();
  if (mode === "block")
    return [
      {
        key: "editorInsertBelow",
        icon: Plus,
        run: () => {
          if (actOnBlock(e, block, "below")) showBlocks(e);
        },
      },
      {
        key: "editorMoveUp",
        icon: ArrowUp,
        run: () => actOnBlock(e, block, "up"),
      },
      {
        key: "editorMoveDown",
        icon: ArrowDown,
        run: () => actOnBlock(e, block, "down"),
      },
      {
        key: "editorDuplicate",
        icon: Copy,
        run: () => actOnBlock(e, block, "duplicate"),
      },
      {
        key: "editorDeleteBlock",
        icon: Trash2,
        run: () => actOnBlock(e, block, "delete"),
      },
      { key: "editorTurnInto", icon: ChevronRight, run: () => showBlocks(e) },
    ];
  return [
    {
      key: "editorText",
      icon: Text,
      run: () => chain().clearNodes().setParagraph().run(),
    },
    ...(
      [
        [2, Heading2],
        [3, Heading3],
        [4, Heading4],
        [5, Heading5],
        [6, Heading6],
      ] as const
    ).map(([level, icon]) => ({
      key: `editorBlockHeading${level}` as const,
      icon,
      run: () => chain().setHeading({ level }).run(),
    })),
    {
      key: "editorBulletList",
      icon: List,
      run: () => chain().toggleBulletList().run(),
    },
    {
      key: "editorOrderedList",
      icon: ListOrdered,
      run: () => chain().toggleOrderedList().run(),
    },
    {
      key: "editorTaskList",
      icon: ListTodo,
      run: () => chain().toggleTaskList().run(),
    },
    {
      key: "editorQuote",
      icon: Quote,
      run: () => chain().toggleBlockquote().run(),
    },
    {
      key: "editorCallout",
      icon: Info,
      run: () => chain().toggleWrap("wikiCallout").run(),
    },
    {
      key: "editorToggleSection",
      icon: ChevronRight,
      run: () => (e.isActive("details") ? chain().unsetDetails().run() : chain().setDetails().run()),
    },
    {
      key: "editorDivider",
      icon: Minus,
      run: () => chain().setHorizontalRule().run(),
    },
    {
      key: "editorCodeBlock",
      icon: Braces,
      run: () => chain().toggleCodeBlock().run(),
    },
    {
      key: "editorTable",
      icon: Table2,
      run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    ...(
      [
        ["task", "editorTaskCard", CircleCheck],
        ["page", "editorPageCard", FileText],
        ["project", "editorProjectCard", Folder],
        ["user", "editorUserCard", User],
      ] as const
    ).map(([kind, key, icon]) => ({
      key,
      icon,
      run: () => openEntityPicker(e, kind, "card"),
    })),
    {
      key: "editorMention",
      icon: AtSign,
      run: () => openEntityPicker(e, undefined, "mention"),
    },
    { key: "editorEmoji", icon: Smile, run: () => panel("editorEmoji") },
    {
      key: "editorInlineMath",
      icon: Radical,
      run: () => panel("editorInlineMath"),
    },
    {
      key: "editorMathBlock",
      icon: Radical,
      run: () => panel("editorMathBlock"),
    },
    ...(
      [
        ["image", "editorImage", Image],
        ["audio", "editorAudio", AudioLines],
        ["video", "editorVideo", Video],
        ["youtube", "editorYouTube", Video],
        ["twitch", "editorTwitch", Video],
        ["embed", "editorEmbed", File],
        ["file", "editorUploadFile", Paperclip],
      ] as const
    ).map(([type, key, icon]) => ({
      key,
      icon,
      run: () => openMediaPicker(e, type),
    })),
  ];
}
