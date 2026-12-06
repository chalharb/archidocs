/**
 * Field tables from JSON Schemas, for the MCP tool pages (`fieldSections`)
 * and the Model YAML reference (`describedRows`). Both run one walker over a
 * schema and differ only in `style`: a tool page splits a union into a table
 * per variant, and the Model reference links each shape used in several
 * places (a `$defs` entry) from where it is used instead of listing it again.
 */
import { blocks, table, text } from "./page.ts";

export interface JsonSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  propertyNames?: JsonSchema;
  items?: JsonSchema;
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  default?: unknown;
  pattern?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  title?: string;
}

export interface Row {
  path: string;
  /** Markdown: it may link a shared shape. */
  type: string;
  required: boolean;
  /** Plain text; empty when the field has no default, or in the `tool` style, where the notes hold it. */
  default: string;
  /** Plain text. */
  description: string;
}

/** A table's worth of rows: the fields always there, or those of one variant of a union. */
export interface FieldSection {
  /** For a variant: "When `element.kind` is `service`". */
  when?: string;
  rows: Row[];
}

/** A shared shape's name, and where the reference lists its fields. */
export interface ShapeLink {
  label: string;
  href: string;
}

export interface DescribeOptions {
  /** The schema whose `$defs` the `$ref`s resolve against. */
  root: JsonSchema;
  /** Put before every path, as `services.<id>`. */
  prefix?: string;
  /** Where each shared shape (a `$defs` entry) is documented. A shape listed here is named and linked where it is used, not expanded there. */
  shapes?: Readonly<Record<string, ShapeLink>>;
  /** The one shape this table is the home of: expanded where it is first met, and linked from any use deeper inside it. */
  expand?: string | undefined;
  /** Properties of the `expand` shape to leave out because they are documented elsewhere. */
  omit?: readonly string[];
  /** What to call a string that must match a pattern: `{ "^[a-z0-9][a-z0-9-]*$": "id" }`. */
  patterns?: Readonly<Record<string, string>>;
  /** Collects each named type (`id`, `URL`) a row uses, so a page can explain it once. */
  used?: Set<string>;
}

/** One alternative of a shape that is a union: an id, or one of several maps. */
export interface Variant {
  /** Markdown: `{element}` for a map with that required key, or the type's name. */
  label: string;
  description: string;
  rows: Row[];
  /** Set when the alternative is itself a shared shape, listed in its own place. */
  shape?: ShapeLink;
}

interface WalkOptions extends DescribeOptions {
  style: "tool" | "model";
  maxDepth?: number;
}

const hasFields = (s: JsonSchema): boolean => s.properties !== undefined || typeof s.additionalProperties === "object" || s.items !== undefined;

const constOf = (s: JsonSchema): unknown => (s.const !== undefined ? s.const : s.enum?.length === 1 ? s.enum[0] : undefined);

function discriminator(objects: readonly JsonSchema[]): string | undefined {
  return Object.keys(objects[0]!.properties ?? {}).find((key) => {
    const values = objects.map((o) => (o.properties?.[key] ? constOf(o.properties[key]) : undefined));
    return values.every((v) => v !== undefined) && new Set(values.map((v) => JSON.stringify(v))).size === values.length;
  });
}

/**
 * The rows for a schema's fields, depth first. A map keyed by id shows as
 * `<id>` in the path and a list's items as `[]`. A `$ref` seen higher up the
 * same path is not expanded again. In the `tool` style a union of objects is
 * split: the fields every variant has stay in the table they are met in, and
 * each variant's other fields get a section of their own, named by the field
 * whose constant tells the variants apart (`kind`), or else by the required
 * fields only it has. In the `model` style a map or list whose fields follow
 * gets a row of its own, and a shared shape is linked, not expanded.
 */
function collect(schema: JsonSchema, options: WalkOptions): FieldSection[] {
  const { root, prefix = "", shapes = {}, expand, omit = [], style, maxDepth = Infinity } = options;
  const tool = style === "tool";
  const sections: FieldSection[] = [];
  const open = (when?: string): FieldSection => {
    const section: FieldSection = when === undefined ? { rows: [] } : { when, rows: [] };
    sections.push(section);
    return section;
  };
  const join = (path: string, key: string) => (path ? `${path}.${key}` : key);
  const closed = (ref: string | undefined, inside: boolean, seen: readonly string[]) => ref !== undefined && (seen.includes(ref) || (ref in shapes && (ref !== expand || inside)));

  const fields = (s: JsonSchema, keys: readonly string[], path: string, depth: number, inside: boolean, seen: readonly string[], into: FieldSection) => {
    for (const key of keys) {
      const child = s.properties![key]!;
      const childPath = join(path, key);
      into.rows.push(rowOf(child, childPath, s.required?.includes(key) ?? false, inside, options));
      walk(child, childPath, depth + 1, inside, seen, into);
    }
  };

  const split = (objects: JsonSchema[], path: string, depth: number, seen: readonly string[], into: FieldSection) => {
    const shared = sharedProperties(objects);
    const tag = discriminator(objects);
    const first = objects[0]!;
    for (const key of Object.keys(first.properties!)) {
      if (key === tag) {
        const values = objects.map((o) => constOf(o.properties![key]!));
        const required = objects.every((o) => o.required?.includes(key));
        into.rows.push({ ...rowOf(first.properties![key]!, join(path, key), required, false, options), type: values.map((v) => `\`${JSON.stringify(v)}\``).join(" or ") });
      } else if (shared.includes(key)) fields(first, [key], path, depth, false, seen, into);
    }
    const subject = path === "" ? "the result" : `\`${path}\``;
    for (const o of objects) {
      const own = (o.required ?? []).filter((k) => !objects.some((other) => other !== o && other.properties?.[k]));
      const label = tag !== undefined ? `When \`${join(path, tag)}\` is \`${String(constOf(o.properties![tag]!))}\`` : `When ${subject} has ${own.map((k) => `\`${k}\``).join(" and ")}`;
      const section = open(into.when ? `${into.when}, and ${label.replace(/^When /, "")}` : label);
      fields(o, Object.keys(o.properties!).filter((k) => k !== tag && !shared.includes(k)), path, depth, false, seen, section);
    }
  };

  const walk = (node: JsonSchema, path: string, depth: number, inside: boolean, seen: readonly string[], into: FieldSection) => {
    const { schema: s, ref } = deref(node, root);
    if (closed(ref, inside, seen)) return;
    const home = ref !== undefined && ref === expand;
    const within = inside || home;
    const nextSeen = ref ? [...seen, ref] : seen;
    if (depth >= maxDepth) return;
    const variants = s.anyOf ?? s.oneOf;
    if (variants) {
      const objects = tool ? variants.map((v) => deref(v, root).schema).filter((d) => d.properties) : [];
      if (objects.length >= 2) return split(objects, path, depth, nextSeen, into);
      for (const v of variants) if (hasFields(deref(v, root).schema)) walk(v, path, depth, within, nextSeen, into);
      if (tool) return;
    }
    fields(
      s,
      Object.keys(s.properties ?? {}).filter((key) => !(home && omit.includes(key))),
      path,
      depth,
      within,
      nextSeen,
      into,
    );
    const map = typeof s.additionalProperties === "object" ? deref(s.additionalProperties, root).schema : undefined;
    const entries: [JsonSchema | boolean | undefined, string][] = [
      [map && (!tool || map.properties || map.anyOf || map.oneOf) ? s.additionalProperties : undefined, join(path, "<id>")],
      [s.items, `${path}[]`],
    ];
    for (const [entry, entryPath] of entries) {
      if (typeof entry !== "object") continue;
      const e = deref(entry, root);
      if (!tool && e.schema.properties && !closed(e.ref, within, nextSeen)) into.rows.push(rowOf(entry, entryPath, false, within, options));
      walk(entry, entryPath, depth + 1, within, nextSeen, into);
    }
  };

  walk(schema, prefix, 0, false, [], open());
  return sections;
}

/** The sections of a tool's input or output schema: the fields always there, then one per variant of a union. */
export const fieldSections = (schema: JsonSchema, { root = schema, maxDepth = Infinity }: { root?: JsonSchema; maxDepth?: number } = {}): FieldSection[] => collect(schema, { root, maxDepth, style: "tool" });

/** The rows for a schema's fields, with a row for each entry of a map or list whose fields are listed here. */
export const describedRows = (schema: JsonSchema, options: DescribeOptions): Row[] => collect(schema, { ...options, style: "model" })[0]!.rows;

const rowTable = (columns: readonly string[], rows: readonly string[][]): string => table([...columns], rows);

export const fieldTable = (rows: readonly Row[]): string =>
  rowTable(
    ["Field", "Type", "Required", "Notes"],
    rows.map((r) => [`\`${r.path}\``, r.type, r.required ? "yes" : "", text(r.description)]),
  );

export const describedTable = (rows: readonly Row[]): string =>
  rowTable(
    ["Field", "Type", "Required", "Default", "Description"],
    rows.map((r) => [`\`${r.path}\``, r.type, r.required ? "yes" : "", text(r.default), text(r.description)]),
  );

/** Follows a local `$ref` (`#/$defs/Target`), returning the target and its name. */
function deref(node: JsonSchema, root: JsonSchema): { schema: JsonSchema; ref?: string } {
  if (!node.$ref) return { schema: node };
  const name = node.$ref.replace(/^#\/(?:\$defs|definitions)\//, "");
  const target = root.$defs?.[name];
  if (!target) throw new Error(`Unresolved $ref ${node.$ref}`);
  return { schema: target, ref: name };
}

const sentence = (n: string): string => (/[.!?]$/.test(n) ? n : `${n}.`);

function rowOf(node: JsonSchema, path: string, required: boolean, inside: boolean, options: WalkOptions): Row {
  const s = deref(node, options.root).schema;
  const type = typeOf(node, inside, options);
  if (options.style === "tool") {
    const notes = [
      node.description ?? s.description,
      s.default !== undefined && `Default: \`${JSON.stringify(s.default)}\`.`,
      s.format && `Format: ${s.format}.`,
      s.minimum !== undefined && `At least ${s.minimum}.`,
      s.maximum !== undefined && `At most ${s.maximum}.`,
      s.minItems !== undefined && s.minItems > 0 && `At least ${s.minItems} item${s.minItems === 1 ? "" : "s"}.`,
    ].filter((n): n is string => typeof n === "string" && n !== "");
    return { path, type, required, default: "", description: notes.map(sentence).join(" ") };
  }
  const stated = splitDefault(node.description ?? s.description ?? "");
  const unnamed = s.pattern !== undefined && options.patterns?.[s.pattern] === undefined && FORMATS[s.format ?? ""] === undefined ? s.pattern : undefined;
  const limits = [
    unnamed !== undefined && `Must match \`${unnamed}\`.`,
    s.maximum !== undefined && s.maximum < Number.MAX_SAFE_INTEGER && `At most ${s.maximum}.`,
    s.minItems !== undefined && s.minItems > 0 && `At least ${s.minItems} item${s.minItems === 1 ? "" : "s"}.`,
    s.maxItems !== undefined && `At most ${s.maxItems} item${s.maxItems === 1 ? "" : "s"}.`,
  ].filter((n): n is string => typeof n === "string");
  const description = stated.description === "" ? "" : sentence(stated.description);
  return { path, type, required, default: s.default !== undefined ? literal(s.default) : stated.default, description: [description, ...limits].filter((n) => n !== "").join(" ") };
}

/**
 * A schema's type in words. The `tool` style gives `string`, `"app" or
 * "datastore"`, `list of string`, `map of id → object`. The `model` style
 * reads as someone writing YAML does: `sync` or `async`, `list of
 * reference`, `map of id → [Service](…)`, `integer ≥ 1`, with a string that
 * must match a named pattern taking that name and one with a format taking
 * the format's (`URL`, `date`).
 */
function typeOf(node: JsonSchema, inside: boolean, options: WalkOptions): string {
  const { root, shapes = {}, expand, patterns = {}, used, style } = options;
  const tool = style === "tool";
  const named = (name: string) => {
    used?.add(name);
    return name;
  };
  const quote = (v: unknown) => (tool ? `\`${JSON.stringify(v)}\`` : literal(v));
  const of = (n: JsonSchema): string => {
    const { schema: s, ref } = deref(n, root);
    if (tool && ref && !s.type && !s.enum) return ref;
    const shape = ref === undefined ? undefined : shapes[ref];
    if (shape) return ref === expand && !inside ? shape.label : `[${shape.label}](${shape.href})`;
    if (!tool && ref !== undefined && s.title) return s.title;
    if (s.const !== undefined) return quote(s.const);
    if (s.enum) return tool ? s.enum.map(quote).join(" or ") : oneOf(s.enum.map(quote));
    const alternatives = s.anyOf ?? s.oneOf;
    if (alternatives) return [...new Set(alternatives.map(of))].join(" or ");
    const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
    const names = types.map((t) => {
      if (t === "array") return s.items ? `list of ${of(s.items)}` : "list";
      if (t === "object" && !s.properties && typeof s.additionalProperties === "object") {
        if (tool) return `map of id → ${of(s.additionalProperties)}`;
        const key = s.propertyNames?.pattern === undefined ? undefined : patterns[s.propertyNames.pattern];
        return `map of ${key === undefined ? "key" : named(key)} → ${of(s.additionalProperties)}`;
      }
      if (tool) return t === "string" && ref ? ref : t;
      if (t === "string" && s.pattern !== undefined && patterns[s.pattern] !== undefined) return named(patterns[s.pattern]!);
      if (t === "string" && s.format !== undefined) return named(FORMATS[s.format] ?? `string (${s.format})`);
      if ((t === "integer" || t === "number") && s.minimum !== undefined) return `${t} ≥ ${s.minimum}`;
      return t;
    });
    return names.join(" or ") || (ref ?? "any");
  };
  return of(node);
}

const FORMATS: Record<string, string> = { uri: "URL", date: "date" };

/** A value as it is written in YAML, in a code span: `app`, `false`, `4`. */
const literal = (value: unknown): string => `\`${typeof value === "string" ? value : JSON.stringify(value)}\``;

const oneOf = (items: readonly string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)!}`);

/**
 * The alternatives of a shape that is a union, or undefined for any other
 * shape. A map alternative carries its fields; a shared shape among them is
 * linked instead.
 */
function variants(schema: JsonSchema, options: DescribeOptions): Variant[] | undefined {
  const { root, shapes = {} } = options;
  const union = deref(schema, root).schema;
  return (union.anyOf ?? union.oneOf)?.map((v): Variant => {
    const { schema: s, ref } = deref(v, root);
    const description = v.description ?? s.description ?? "";
    const keys = s.required?.length ? s.required : Object.keys(s.properties ?? {});
    const label = s.properties ? `\`{${keys.join(", ")}}\`` : typeOf(v, false, { ...options, style: "model" });
    const shape = ref === undefined ? undefined : shapes[ref];
    if (shape) return { label, description, rows: [], shape };
    return { label, description, rows: s.properties ? describedRows(s, { ...options, prefix: "", expand: undefined, omit: [] }) : [] };
  });
}

/**
 * A shape's fields as Markdown, with paths that start at the shape: one
 * table, or for a union each alternative in turn with a table of its own.
 */
export function describedShape(schema: JsonSchema, options: DescribeOptions): string {
  const alternatives = variants(schema, options);
  if (!alternatives) return describedTable(describedRows(schema, { ...options, prefix: "", expand: undefined, omit: [] }));
  return blocks(
    ...alternatives.flatMap((v) => [
      `**${v.label}**: ${text(v.description)}${v.shape ? ` Its fields are under [${v.shape.label}](${v.shape.href}).` : ""}`,
      v.rows.length > 0 && describedTable(v.rows),
    ]),
  );
}

/**
 * The shared shapes a schema uses, in the order it first uses them, each
 * followed by the shapes it uses in turn. `enter` says which shapes to look
 * inside; the others are named and left closed.
 */
export function usedShapes(schema: JsonSchema, root: JsonSchema, enter: (name: string) => boolean = () => true): string[] {
  const found = new Set<string>();
  const walk = (node: JsonSchema) => {
    const { schema: s, ref } = deref(node, root);
    if (ref !== undefined) {
      if (found.has(ref)) return;
      found.add(ref);
      if (!enter(ref)) return;
    }
    for (const child of [...Object.values(s.properties ?? {}), ...(s.anyOf ?? []), ...(s.oneOf ?? []), ...(s.allOf ?? []), s.items, s.additionalProperties]) {
      if (typeof child === "object") walk(child);
    }
  };
  walk(schema);
  return [...found];
}

/** The properties every one of the shapes has, defined and required the same way in each. */
export function sharedProperties(shapes: readonly JsonSchema[]): string[] {
  const [first, ...rest] = shapes;
  if (!first) return [];
  const required = (s: JsonSchema, key: string) => s.required?.includes(key) ?? false;
  return Object.entries(first.properties ?? {})
    .filter(([key, value]) => rest.every((s) => JSON.stringify(s.properties?.[key]) === JSON.stringify(value) && required(s, key) === required(first, key)))
    .map(([key]) => key);
}

/**
 * A description that closes with a `Default: ….` sentence, split into the
 * two. Schema descriptions state a default this way, so an editor's hover
 * shows it and the reference gives it a column.
 */
export function splitDefault(description: string): { description: string; default: string } {
  const match = /^(.*?)\s*\bDefault: (.+?)\.?$/s.exec(description.trim());
  return match ? { description: match[1]!, default: match[2]! } : { description: description.trim(), default: "" };
}

