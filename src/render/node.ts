import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { renderPng, type PngOptions } from "./png.ts";

let wasm: Promise<Buffer> | undefined;

/** `renderPng` with resvg's wasm read from its installed package once per process; Node only. */
export function renderPngInNode(svg: string, options: PngOptions = {}): Promise<Uint8Array> {
  // A failed read clears the cache so the next export retries, and names the renderer so the message is clear.
  wasm ??= readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")).catch((error: unknown) => {
    wasm = undefined;
    throw new Error(`Could not load the PNG renderer (resvg wasm): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  });
  return renderPng(svg, wasm, options);
}
