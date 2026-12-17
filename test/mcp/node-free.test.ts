import { builtinModules } from "node:module";
import { relative } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

describe("the hosted endpoints' import graphs", () => {
  // The endpoints run on hosts with no Node, such as Workers.
  it.each([
    { entry: "src/mcp/hosted.ts", conditions: [] },
    // `ai` always loads Vercel's gateway provider, whose sign-in code reads files unless `browser` is set, as Wrangler sets it.
    { entry: "src/chat/hosted.ts", conditions: ["browser"] },
  ])("$entry bundles for a neutral platform with no node:* import", async ({ entry, conditions }) => {
    const nodeImports: string[] = [];
    await build({
      configFile: false,
      logLevel: "silent",
      resolve: { conditions: ["workerd", "worker", ...conditions, "import", "default"], mainFields: ["module", "main"] },
      plugins: [
        {
          name: "node-imports",
          enforce: "pre",
          resolveId(id, importer) {
            if (!id.startsWith("node:") && !builtinModules.includes(id)) return null;
            nodeImports.push(`${id} <- ${relative(process.cwd(), importer ?? "")}`);
            return { id, external: true };
          },
        },
      ],
      build: { write: false, lib: { entry, formats: ["es"] }, rolldownOptions: { platform: "neutral" } },
    });
    expect(nodeImports).toEqual([]);
  });
});
