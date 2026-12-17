import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import type { LanguageModel } from "ai";
import type { ChatEndpoint } from "./dev.ts";

/** The packages the Assistant needs besides its provider; optional peers, so a plain install has neither. */
const PEERS = ["ai", "@modelcontextprotocol/client"];

/** A package name segment: what can follow `@ai-sdk/` without leaving that scope or the module tree. */
const PROVIDER = /^[a-z0-9][a-z0-9-]*$/;

export type LoadedChat = { chat: ChatEndpoint } | { problem: string };

const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/**
 * Lets the packages a user installed in their project be found when Archidocs
 * runs from elsewhere, as `npx` and a global install do: a package Node can't
 * find from Archidocs's own folder is looked up from `cwd`. One that resolves
 * the usual way is unaffected, and so is any other package.
 */
function resolveFrom(cwd: string, packages: string[]) {
  const parentURL = pathToFileURL(`${cwd}/`).href;
  const wanted = (specifier: string) => packages.some((p) => specifier === p || specifier.startsWith(`${p}/`));
  registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if (!wanted(specifier)) throw error;
        return next(specifier, { ...context, parentURL });
      }
    },
  });
}

const resolves = (specifier: string) => {
  try {
    import.meta.resolve(specifier);
    return true;
  } catch {
    return false;
  }
};

/**
 * Builds the Assistant for `archidocs dev` from `ARCHIDOCS_CHAT_MODEL`
 * (`provider:model-id`; the id may hold `:`): the model comes from the
 * `@ai-sdk/<provider>` package the user installed. A value that can't be used
 * gives a `problem` to print, never a throw; an error inside an installed
 * package is shown as it is. `has` says whether a package can be loaded.
 */
export async function loadChat(value: string, cwd: string, has: (specifier: string) => boolean = resolves): Promise<LoadedChat> {
  const colon = value.indexOf(":");
  const provider = value.slice(0, colon);
  const id = value.slice(colon + 1);
  if (colon < 1 || id === "" || !PROVIDER.test(provider)) {
    return { problem: `ARCHIDOCS_CHAT_MODEL is "${value}", which is not provider:model-id, such as anthropic:claude-sonnet-5-5 (the provider is the name after @ai-sdk/). No Assistant.` };
  }
  const pkg = `@ai-sdk/${provider}`;
  resolveFrom(cwd, [...PEERS, pkg]);
  const missing = [...PEERS, pkg].filter((p) => !has(p));
  if (missing.length > 0) {
    return { problem: `The Assistant needs ${missing.join(", ")}. Install ${missing.length === 1 ? "it" : "them"} next to Archidocs, in your project or globally, with: npm install ${missing.join(" ")}. No Assistant.` };
  }
  try {
    const exports = (await import(pkg)) as Record<string, unknown>;
    const instance = [exports[camel(provider)], ...Object.values(exports)].find((e) => typeof (e as { languageModel?: unknown } | undefined)?.languageModel === "function") as
      | { languageModel(id: string): LanguageModel }
      | undefined;
    if (!instance) return { problem: `${pkg} exports no provider instance with a languageModel function. No Assistant.` };
    const { createChatEndpoint } = await import("../chat/hosted.ts");
    const model = instance.languageModel(id);
    return { chat: ({ url, fetch }) => createChatEndpoint({ url, fetch, model, access: "gated" }) };
  } catch (error) {
    // Installed but failing is its own error: the install hint would hide it.
    return { problem: `The Assistant could not start: ${error instanceof Error ? error.message : String(error)}. No Assistant.` };
  }
}
