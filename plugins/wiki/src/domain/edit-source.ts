// Textareas expose LF offsets. Match around the post-edit caret so repeated
// blank lines retain the terminators on the actual unedited side of the edit.
export function editSource(source: string, value: string, caret: number) {
  if (!source.includes("\r")) return value;
  const normalized = source.replace(/\r\n?/g, "\n");
  let end = normalized.length;
  let to = value.length;
  while (end > 0 && to > caret && normalized[end - 1] === value[to - 1]) {
    end--;
    to--;
  }
  let from = 0;
  while (from < end && from < to && normalized[from] === value[from]) from++;
  let rawFrom = 0,
    rawEnd = 0;
  for (let i = 0; i < end; i++) {
    rawEnd += source.startsWith("\r\n", rawEnd) ? 2 : 1;
    if (i < from) rawFrom = rawEnd;
  }
  const prefix = source.slice(0, rawFrom);
  const lastBreak = prefix.lastIndexOf("\n");
  const eol =
    lastBreak >= 0 ? (prefix[lastBreak - 1] === "\r" ? "\r\n" : "\n") : (source.match(/\r\n|\r|\n/)?.[0] ?? "\n");
  return prefix + value.slice(from, to).replaceAll("\n", eol) + source.slice(rawEnd);
}
