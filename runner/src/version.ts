import { createRequire } from "node:module";

// Resolves to the package root from both src/ (tsx) and dist/ (built).
const pkg = createRequire(import.meta.url)("../package.json") as { name: string; version: string };

export const PACKAGE_NAME = pkg.name;
export const PACKAGE_VERSION = pkg.version;
