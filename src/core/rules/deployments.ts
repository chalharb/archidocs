import type { IssueDraft } from "../model.ts";
import { asList, qualify } from "../refs.ts";
import { didYouMean } from "../suggest.ts";
import { withDeployments } from "./examples.ts";
import { at, outsideLoaded, qualifiedIds, unknownIn, wellFormedButUnknown } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

export const deploymentsRules: RuleDefinition[] = [
  {
    id: "duplicate-deployment",
    severity: "error",
    area: "deployments",
    since: "1.0.0",
    summary: "The same Service, Environment and Target appear twice.",
    why: "A Deployment is one Service in one Environment on one Deployment Target, and those three name it: it has no id of its own. A second one with the same three could carry a different `url`, with nothing to say which is right.",
    fix: "Remove the second Deployment, or merge its `url` and `endpoints` into the first.",
    example: {
      failing: withDeployments(
        "  - { service: web, environment: prod, target: eks-prod, url: https://shop.example.com }\n",
        { "shop/more.yaml": "deployments:\n  - { service: web, environment: prod, target: eks-prod, url: https://www.shop.example.com }\n" },
      ),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod, url: https://shop.example.com }\n"),
    },
    check: ({ ws }) => {
      const seen = new Map<string, { file: string; line: number }>();
      const issues: IssueDraft[] = [];
      for (const d of ws.deployments) {
        const service = qualify(d.data.service, d.project);
        const target = qualify(d.data.target, d.project);
        const environment = d.data.environment;
        if (service === undefined || target === undefined || typeof environment !== "string" || d.project.duplicateOf) continue;
        const key = `${service}\0${environment}\0${target}`;
        const first = seen.get(key);
        if (first) {
          issues.push({ file: d.file.path, line: d.line, column: d.column, message: `Service "${service}" is already deployed to "${target}" in Environment "${environment}"`, duplicateOf: first });
        } else {
          seen.set(key, { file: d.file.path, line: d.line });
        }
      }
      return issues;
    },
  },
  {
    id: "unknown-environment",
    severity: "error",
    area: "deployments",
    since: "1.0.0",
    summary: "A Deployment, or a Saved Deployment View, names no Environment.",
    why: "Environments are defined once, in `workspace.yaml`, so `prod` means the same thing in every Project. A Deployment that says `production` when the Environment is `prod` belongs to no Environment, and nobody asking where the Service runs in `prod` will find it.",
    fix: "Use the id of an Environment defined in `workspace.yaml`, or define the Environment there.",
    related: ["unknown-target", "target-outside-environment", "definition-outside-workspace"],
    example: {
      failing: withDeployments("  - { service: web, environment: production, target: eks-prod }\n"),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n"),
    },
    check: ({ ws }) => {
      const environments = new Set(ws.environments.map((e) => e.id));
      const unknown = wellFormedButUnknown(environments);
      return [...ws.deployments, ...ws.views].flatMap((d) => {
        const env = d.data.environment;
        return unknown(env) ? [at(d.file, [...d.path, "environment"], `Unknown Environment "${env}"${didYouMean(env, environments)}`)] : [];
      });
    },
  },
  {
    id: "unknown-target",
    severity: "error",
    area: "deployments",
    since: "1.0.0",
    summary: "A Deployment, or a Saved Deployment View's `targets`, names no Deployment Target.",
    why: "A Deployment says where a Service runs. If its `target` names no Deployment Target, the Deployment has nowhere to be placed in a Deployment View; a Saved Deployment View that names one narrows to a Target that doesn't exist.",
    fix: "Use the id of a Target declared in the Project, or `project:id` for one declared in another Project.",
    related: ["unknown-environment", "target-outside-environment", "wrong-kind"],
    example: {
      failing: withDeployments("  - { service: web, environment: prod, target: eks-prd }\n"),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n"),
    },
    check: ({ ws }) => {
      const known = qualifiedIds(ws.targets);
      const deployments = ws.deployments.flatMap((d) => {
        const ref = qualify(d.data.target, d.project);
        if (ref === undefined || d.target || outsideLoaded(ws, ref)) return [];
        return [at(d.file, [...d.path, "target"], unknownIn("Deployment Target", ref, ws.targets))];
      });
      const views = ws.views.flatMap((v) =>
        asList(v.data.targets).flatMap((target, i) => {
          const ref = qualify(target, v.project);
          return ref === undefined || known.has(ref) || outsideLoaded(ws, ref) ? [] : [at(v.file, [...v.path, "targets", i], unknownIn("Deployment Target", ref, ws.targets))];
        }),
      );
      return [...deployments, ...views];
    },
  },
];
