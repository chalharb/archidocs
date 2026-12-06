import type { SourceFile } from "./model.ts";

export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Orders declarations by file path, then line, then column. */
export const byPosition = (a: { file: SourceFile; line: number; column: number }, b: { file: SourceFile; line: number; column: number }) =>
  cmp(a.file.path, b.file.path) || a.line - b.line || a.column - b.column;
