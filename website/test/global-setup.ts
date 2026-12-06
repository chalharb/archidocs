import { buildSite, removeTempDirs } from "./support.ts";

declare module "vitest" {
  export interface ProvidedContext {
    siteDir: string;
  }
}

export default async function setup(project: { provide(key: "siteDir", value: string): void }) {
  const site = await buildSite();
  if (!site.ok) {
    removeTempDirs();
    throw new Error(`The site didn't build:\n${site.output}`);
  }
  project.provide("siteDir", site.outDir);
  return removeTempDirs;
}
