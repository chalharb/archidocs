import { Id, type ElementKind } from "../../schema/workspace.ts";
import { FRONTMATTER_LINE_OFFSET } from "../adr.ts";
import type { AdrDecl, ElementDecl, Finding, IssueDraft, LoadedWorkspace, Project, SourceFile } from "../model.ts";
import { ancestry } from "../model-index.ts";
import { didYouMean } from "../suggest.ts";
import type { RuleContext } from "./context.ts";

/** A rule that reports the schema findings of one rule id, at the position each was found. */
export const findings = (rule: Finding["rule"]) => ({ ws }: RuleContext) =>
  ws.files.flatMap((file) =>
    file.findings.filter((f) => f.rule === rule).map((f) => ({ file: file.path, line: f.line, column: f.column, message: f.message })),
  );

export const at = (file: SourceFile, path: readonly (string | number)[], message: string, key = false): IssueDraft => {
  const pos = file.parsed.positionOf(path, { key });
  return { file: file.path, line: pos.line, column: pos.column, message };
};

/** A position in an ADR's frontmatter, as an issue at its line in the file; line 1 when it has none. */
export const atAdr = (adr: AdrDecl, path: readonly (string | number)[], message: string, key = false): IssueDraft => {
  if (!adr.frontmatter) return { file: adr.path, line: 1, message };
  const pos = adr.frontmatter.positionOf(path, { key });
  return { file: adr.path, line: pos.line + FRONTMATTER_LINE_OFFSET, column: pos.column, message };
};

/** In Projects-alone mode, whether the Qualified id `ref` points into a Project that isn't loaded: outside what is checked. */
export const outsideLoaded = (ws: LoadedWorkspace, ref: string) => ws.projectsAlone === true && !ws.projects.some((p) => p.id === ref.slice(0, ref.indexOf(":")));

export const kindName: Record<ElementKind, string> = { person: "Person", system: "System", service: "Service", component: "Component" };
export const named = (e: ElementDecl) => `${kindName[e.kind]} "${e.id}"`;

export const ancestors = (e: ElementDecl): ElementDecl[] => ancestry(e, (x) => x.parent).slice(1);

/** The qualified ids of declarations in Projects that have a usable id. */
export const qualifiedIds = (decls: readonly { id: string; project: Project }[]) =>
  new Set(decls.filter((d) => d.project.id !== undefined && !d.project.duplicateOf).map((d) => `${d.project.id}:${d.id}`));

/** "Unknown <what> "id" in Project "p"", suggesting the nearest id declared in that Project. */
export const unknownIn = (what: string, qualified: string, decls: readonly { id: string; project: Project }[]) => {
  const [project, id] = qualified.split(":") as [string, string];
  const ids = decls.filter((d) => d.project.id === project && !d.project.duplicateOf).map((d) => d.id);
  return `Unknown ${what} "${id}" in Project "${project}"${didYouMean(id, ids)}`;
};

/** A well-formed id that isn't in `known`. A malformed one is already an `invalid-value`, so it is left to that rule. */
export const wellFormedButUnknown = (known: ReadonlySet<string>) => (id: unknown): id is string =>
  typeof id === "string" && Id.safeParse(id).success && !known.has(id);
