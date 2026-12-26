/** Parse and insert review mentions without trusting display names stored in messages. */
export type Member = { id: string; name: string };

/** An empty term immediately after @ opens the full list of available members. */
export function queryMention(body: string, to: number) {
  const term = body.slice(0, to).match(/(?:^|\s)@([^\s@[\]]{0,48})$/u)?.[1];
  return term === undefined ? null : { from: to - term.length - 1, to, term };
}
export function insertMention(body: string, query: NonNullable<ReturnType<typeof queryMention>>, user: Member) {
  const after = body.slice(query.to);
  const name = user.name.replace(/[[\]\n]/g, " ");
  const prefix = `${body.slice(0, query.from)}@[${name}](user:${user.id})${after ? "" : " "}`;
  return { body: prefix + after, caret: prefix.length };
}
/** Preserve unmatched text and look up each captured member ID in the current workspace. */
export function mentionParts(body: string, members: Map<string, string>) {
  const parts: (string | { id: string; name?: string })[] = [];
  let last = 0;
  for (const match of body.matchAll(/@\[[^\]\n]*\]\(user:([A-Za-z0-9_-]{1,256})\)/g)) {
    const id = match[1];
    if (!id) continue;
    if (last < match.index) parts.push(body.slice(last, match.index));
    parts.push({ id, name: members.get(id) });
    last = match.index + match[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}
