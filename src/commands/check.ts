import type { Issue, SkippedCheck } from "../core/index.ts";
import type { Checkout } from "../workspace/index.ts";

/** `skipped` is present only for Projects alone, with no Workspace around them. */
export type CheckResult = { kind: "checked"; issues: Issue[]; skipped?: readonly SkippedCheck[] };

/** The Workspace's issues. */
export async function check(checkout: Checkout): Promise<CheckResult> {
  const { issues, skipped } = await checkout.load();
  return { kind: "checked", issues, ...(skipped ? { skipped } : {}) };
}
