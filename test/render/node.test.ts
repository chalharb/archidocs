import type { PathLike } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderPngInNode } from "../../src/render/node.ts";
import { structuralView } from "../support/views.ts";
import { layoutView, renderSvg } from "../../src/render/index.ts";
import { landscapeWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";

// Counts reads of resvg's wasm and fails the next one when asked; other reads pass through.
const wasmReads = vi.hoisted(() => ({ count: 0, fail: false }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    readFile: (async (path: PathLike, options?: Parameters<typeof fs.readFile>[1]) => {
      if (String(path).endsWith("index_bg.wasm")) {
        wasmReads.count++;
        if (wasmReads.fail) {
          wasmReads.fail = false;
          throw new Error("EACCES: permission denied");
        }
      }
      return options === undefined ? fs.readFile(path) : fs.readFile(path, options);
    }) as typeof fs.readFile,
  };
});

async function svgOf(viewId: string) {
  const { bundle } = await loadWorkspace(landscapeWorkspace);
  const view = structuralView(bundle, viewId)!;
  return renderSvg({ bundle, view, layout: await layoutView(view), source: { workspace: "acme", commit: null, date: null } });
}

describe("node PNG renderer", () => {
  // Must stay first: the failed read is the first wasm load this process makes.
  it("rejects a failed wasm read with a clear message, then a later export succeeds", async () => {
    const svg = await svgOf("c1");
    wasmReads.fail = true;
    await expect(renderPngInNode(svg)).rejects.toThrow(/Could not load the PNG renderer.*EACCES/);

    const png = Buffer.from(await renderPngInNode(svg));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
  });

  it("reads the wasm once for several PNGs", async () => {
    const svg = await svgOf("c1");
    await renderPngInNode(svg);
    const before = wasmReads.count;

    for (let i = 0; i < 3; i++) await renderPngInNode(svg);
    expect(wasmReads.count).toBe(before);
  });
});
