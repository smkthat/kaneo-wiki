import { expect, it } from "vitest";
import { insertMention, mentionParts, queryMention } from "./mentions.js";

it("offers mentions at the caret and resolves identity without trusting the saved label", () => {
  const source = "Hello @Ali, Robin";
  const query = queryMention(source, 10);
  expect(query).toEqual({ from: 6, to: 10, term: "Ali" });
  expect(queryMention("a@b", 3)).toBeNull();
  if (!query) throw new Error("Missing mention");
  const result = insertMention(source, query, { name: "Alice", id: "u" });
  expect(result.body).toBe("Hello @[Alice](user:u), Robin");
  expect(mentionParts(result.body, new Map([["u", "Alicia"]]))).toEqual([
    "Hello ",
    { name: "Alicia", id: "u" },
    ", Robin",
  ]);
  expect(mentionParts("@[Secret](user:gone)", new Map())).toEqual([{ name: undefined, id: "gone" }]);
});
