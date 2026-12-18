const attrs = { kind: "task", id: "fixture-task" };
export const card = ":::wiki " + JSON.stringify({ type: "wikiEntityCard", attrs });
const mention =
  ":::wiki " +
  JSON.stringify({
    type: "paragraph",
    content: [{ type: "wikiEntityMention", attrs }],
  });
export const header = "\uFEFF---\r\ntags: []\r\nexample: '" + card + "'\r\n---\r\n";
export const body = [
  "# Fixture 0",
  "🧭 " + "Example paragraph. ".repeat(48),
  "Generation 0",
  "~~~",
  card,
  "~~~",
  card,
  mention,
].join("\r\n\r\n");
