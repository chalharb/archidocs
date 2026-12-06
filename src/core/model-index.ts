import type { Bundle, BundleElement, BundleRelationship, BundleTarget } from "../schema/bundle.ts";

/** `start`, then its parent, and so on to the top. Ends on a repeat, so a parent cycle can't loop. */
export function ancestry<T>(start: T, parentOf: (x: T) => T | undefined): T[] {
  const out = [start];
  for (let p = parentOf(start); p !== undefined && !out.includes(p); p = parentOf(p)) out.push(p);
  return out;
}

/** Lookups over a Bundle's Elements and Deployment Targets. `ancestry` and `descendants` walk both; the rest cover one or the other. */
export class ModelIndex {
  readonly elements: BundleElement[];
  readonly relationships: BundleRelationship[];
  /** Elements only. */
  readonly byId: Map<string, BundleElement>;
  readonly targetById: Map<string, BundleTarget>;
  private readonly parentOf = new Map<string, string | null>();
  private readonly childElements = new Map<string, BundleElement[]>();
  private readonly childIds = new Map<string, string[]>();

  constructor(bundle: Bundle) {
    this.elements = bundle.elements;
    this.relationships = bundle.relationships;
    this.byId = new Map(bundle.elements.map((e) => [e.id, e]));
    this.targetById = new Map(bundle.targets.map((t) => [t.id, t]));
    const items = [...bundle.elements, ...bundle.targets];
    for (const i of items) this.parentOf.set(i.id, i.parent);
    const push = <T>(m: Map<string, T[]>, k: string, v: T) => {
      const list = m.get(k) ?? [];
      list.push(v);
      m.set(k, list);
    };
    for (const i of items) if (i.parent !== null) push(this.childIds, i.parent, i.id);
    for (const e of bundle.elements) if (e.parent !== null) push(this.childElements, e.parent, e);
  }

  /** An Element's child Elements; a Target's children aren't listed. */
  children(id: string): BundleElement[] {
    return this.childElements.get(id) ?? [];
  }

  /** The Element or Target itself, then its parent, and so on up to the top level. Unknown ids yield only themselves. */
  ancestry(id: string): string[] {
    return ancestry(id, (x) => {
      const p = this.parentOf.get(x);
      return p != null && this.parentOf.has(p) ? p : undefined;
    });
  }

  /** The Element or Target itself and everything nested under it. */
  descendants(id: string): Set<string> {
    const out = new Set([id]);
    for (const x of out) for (const c of this.childIds.get(x) ?? []) out.add(c);
    return out;
  }
}
