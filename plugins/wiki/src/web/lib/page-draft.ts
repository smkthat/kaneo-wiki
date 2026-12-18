import type { LabelValue } from "../../domain/input.js";
export type Draft = {
  title: string;
  content: string;
  expectedRevision: number;
  tagColors?: LabelValue[];
};
type SavedDraft = { key: string; base: Draft; value: Draft };
let retainedDraft: SavedDraft | undefined;

export function hasDraft(userId: string, key: string) {
  const savedKey = JSON.stringify([userId, key]);
  return retainedDraft?.key === savedKey;
}

export function readDraft(key: string) {
  return retainedDraft?.key === key ? retainedDraft : undefined;
}
export function retainDraft(value: SavedDraft) {
  retainedDraft = value;
}
export function forgetDraft(key: string) {
  if (retainedDraft?.key === key) retainedDraft = undefined;
}
