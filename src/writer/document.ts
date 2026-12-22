import { Document, isCollection, isMap, isSeq, parseDocument, type ToStringOptions } from "yaml";

type Path = readonly (string | number)[];

export class YamlSyntaxError extends Error {
  constructor(where: string, detail: string) {
    super(`${where} is not valid YAML (${detail}); nothing was written.`);
  }
}

const BOM = "\uFEFF";

/** `text` as the writer works on it: no byte order mark, LF line endings. */
export const plainText = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text).replaceAll("\r\n", "\n");

/**
 * One YAML file being edited. Edits go through the parsed document, which
 * keeps comments, key order, quoting and flow style; the file's own indent,
 * sequence indent, flow padding, line ending and byte order mark are detected
 * so untouched lines come back as they were. A file with mixed line endings is
 * written with the majority one (LF on a tie).
 */
export class YamlFile {
  readonly #doc: Document;
  readonly #style: ToStringOptions;
  readonly #mark: string;
  readonly #eol: "\n" | "\r\n";

  /** The text before any edit; null for a file that does not exist yet. */
  readonly original: string | null;

  constructor(original: string | null, repoPath: string, startLine = 1) {
    this.original = original;
    const text = plainText(original ?? "");
    this.#mark = original?.startsWith(BOM) ? BOM : "";
    const crlfLines = (original?.split("\r\n").length ?? 1) - 1;
    this.#eol = crlfLines * 2 > text.split("\n").length - 1 ? "\r\n" : "\n";
    this.#doc = original === null ? new Document({}) : parseDocument(text);
    const [error] = this.#doc.errors;
    if (error) throw new YamlSyntaxError(`${repoPath}:${(error.linePos?.[0].line ?? 1) + startLine - 1}`, error.message.split("\n")[0]!.replace(/ at line \d+, column \d+:?$/, ""));
    this.#style = detectStyle(text);
  }

  has(path: Path): boolean {
    return this.#doc.hasIn(path);
  }

  get(path: Path): unknown {
    const node = this.#doc.getIn(path, true);
    return isCollection(node) ? node.toJSON() : this.#doc.getIn(path);
  }

  /** Sets the value at `path`, creating any missing maps on the way; `flow` writes a collection inline. */
  set(path: Path, value: unknown, { flow = false } = {}): void {
    this.#doc.setIn(path, this.#doc.createNode(value, { flow }));
  }

  /** Appends to the sequence at `path`, creating it if missing. */
  append(path: Path, value: unknown): void {
    const seq = this.#doc.getIn(path, true);
    if (isSeq(seq)) seq.add(this.#doc.createNode(value));
    else this.set(path, [value]);
  }

  /** Deletes the value at `path`, then any collection it leaves empty on the way up. */
  delete(path: Path): void {
    this.#doc.deleteIn(path);
    for (let up = path.slice(0, -1); up.length > 0; up = up.slice(0, -1)) {
      const node = this.#doc.getIn(up, true);
      if ((isMap(node) || isSeq(node)) && node.items.length === 0) this.#doc.deleteIn(up);
      else break;
    }
  }

  toString(): string {
    const text = this.#doc.toString(this.#style);
    return this.#mark + (text === "{}\n" ? "" : text.replaceAll("\n", this.#eol));
  }
}

/** Matches a line that opens a block scalar (`key: |`, `- >-`, …), whose more-indented lines are text, not YAML. */
const BLOCK_SCALAR = /(^|[:-])\s*[|>][+-]?\d*[+-]?\s*(#.*)?$/;

/** The file's lines that are YAML structure: no blank lines, comments or block scalar text (such as a Markdown `description: |`). */
function structuralLines(text: string): string[] {
  const out: string[] = [];
  let blockAt = -1;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const own = line.length - line.trimStart().length;
    if (blockAt >= 0 && own > blockAt) continue;
    blockAt = -1;
    if (line.trim().startsWith("#")) continue;
    out.push(line);
    if (BLOCK_SCALAR.test(line)) blockAt = own;
  }
  return out;
}

function detectStyle(text: string): ToStringOptions {
  const lines = structuralLines(text);
  let indent = 2;
  let indentFound = false;
  let indentSeq = true;
  for (const [i, line] of lines.entries()) {
    const own = line.length - line.trimStart().length;
    const next = lines[i + 1];
    if (next === undefined || !/:\s*(#.*)?$/.test(line)) continue;
    const child = next.length - next.trimStart().length;
    if (next.trimStart().startsWith("- ")) {
      if (child === own) indentSeq = false;
    } else if (child > own && !indentFound) {
      indent = child - own;
      indentFound = true;
    }
  }
  return {
    indent,
    indentSeq,
    lineWidth: 0,
    flowCollectionPadding: /[[{] \S/.test(text),
  };
}
