import { afterAll } from "vitest";
import { removeTempDirs } from "./support.ts";

afterAll(removeTempDirs);
