import { createServer } from "node:net";

/**
 * The port in `process.env[name]`, or a free one when it is unset. A picked port is written back to the environment, so Playwright's workers and the
 * server it starts, which inherit it, agree on it. Set the variable to reuse a server that is already running. shortcut: the port is released before the server binds it, so a very unlucky race can still collide.
 */
export async function envPort(name: string): Promise<number> {
  const set = process.env[name];
  if (set) return Number(set);
  const port = await new Promise<number>((resolve, reject) => {
    const probe = createServer().unref().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
  process.env[name] = String(port);
  return port;
}
