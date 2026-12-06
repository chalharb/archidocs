import { envPort } from "../../e2e/free-port.ts";

/** Where the e2e suite serves the built docs site: `E2E_DOCS_PORT` when set, else a free port, so suites in several checkouts can run side by side. */
export const DOCS_PORT = await envPort("E2E_DOCS_PORT");
