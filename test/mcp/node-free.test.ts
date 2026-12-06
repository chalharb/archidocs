import { builtinModules } from "node:module";
import { relative } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

describe("the read-only server's import graph", () => {
  // The hosted handler runs this server on hosts with no Node, such as Workers.
  it("bundles for a neutral platform with no node:* import", async () => {
    const nodeImports: string[] = [];
    await build({
      configFile: false,
      logLevel: "silent",
      resolve: { conditions: ["workerd", "worker", "import", "default"], mainFields: ["module", "main"] },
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
      build: { write: false, lib: { entry: "src/mcp/read-server.ts", formats: ["es"] }, rolldownOptions: { platform: "neutral" } },
    });
    expect(nodeImports).toEqual([]);
  });
});
