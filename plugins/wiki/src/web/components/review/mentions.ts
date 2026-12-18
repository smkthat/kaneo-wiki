export type Member = { id: string; name: string };

export function queryMention(body: string, to: number) {
  const match = body.slice(0, to).match(/(?:^|\s)@([^\s@[\]]{0,48})$/u);
  return match ? { from: to - match[1].length - 1, to, term: match[1] } : null;
}
export function insertMention(body: string, query: NonNullable<ReturnType<typeof queryMention>>, user: Member) {
  const after = body.slice(query.to);
  const name = user.name.replace(/[[\]\n]/g, " ");
  const prefix = `${body.slice(0, query.from)}@[${name}](user:${user.id})${after ? "" : " "}`;
  return { body: prefix + after, caret: prefix.length };
}
export function mentionParts(body: string, members: Map<string, string>) {
  const parts: (string | { id: string; name?: string })[] = [];
  let last = 0;
  for (const match of body.matchAll(/@\[[^\]\n]*\]\(user:([A-Za-z0-9_-]{1,256})\)/g)) {
    if (last < match.index) parts.push(body.slice(last, match.index));
    const id = match[1];
    parts.push({ id, name: members.get(id) });
    last = match.index + match[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}
