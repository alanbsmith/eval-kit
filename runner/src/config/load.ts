import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { EvalCaseSchema, type EvalCase } from "../schemas/case.js";
import { RunConfigSchema, type RunConfig } from "../schemas/config.js";
import { errorMessage } from "../trace/helpers.js";
import { compareStrings } from "../util.js";

export interface LoadedConfig {
  config: RunConfig;
  hash: string;
  /** Directory relative MCP `cwd` values resolve against. */
  baseDir: string;
}

/** JSON with object keys sorted at every level, so key order never changes the hash. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).toSorted(([a], [b]) => compareStrings(a, b)),
      );
    }
    return v;
  });
}

/**
 * SHA-256 of the parts of the config that can change what a single run does,
 * so traces with the same hash are comparable. Left out: `name` (a label),
 * `repeats` and `concurrency` (how many runs, not what each does),
 * `settings.maxRetries` (transport retries), and `pricing` (only used for costs). Hashed after defaults are filled
 * in, so an explicit default hashes like an omitted one. `${VAR}` env
 * references are hashed unexpanded, so secrets never enter the hash.
 */
export function hashConfig(config: RunConfig): string {
  const { name: _name, repeats: _repeats, concurrency: _concurrency, pricing: _pricing, settings, ...rest } = config;
  const { maxRetries: _maxRetries, ...modelSettings } = settings;
  return createHash("sha256")
    .update(canonicalJson({ ...rest, settings: modelSettings }))
    .digest("hex");
}

export function parseConfig(raw: unknown, baseDir = process.cwd()): LoadedConfig {
  const config = RunConfigSchema.parse(raw);
  const names = new Set<string>();
  for (const s of config.mcpServers) {
    if (names.has(s.name)) throw new Error(`duplicate mcpServers name "${s.name}"`);
    names.add(s.name);
  }
  return { config, hash: hashConfig(config), baseDir };
}

export async function loadConfig(file: string): Promise<LoadedConfig> {
  const text = await readFile(file, "utf8");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: invalid JSON: ${errorMessage(err)}`, { cause: err });
  }
  try {
    return parseConfig(raw, path.dirname(path.resolve(file)));
  } catch (err) {
    throw new Error(`${file}: ${formatError(err)}`, { cause: err });
  }
}

export function parseCases(text: string, source = "cases"): EvalCase[] {
  const cases: EvalCase[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const where = `${source}:${i + 1}`;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch (err) {
      throw new Error(`${where}: invalid JSON: ${errorMessage(err)}`, { cause: err });
    }
    const parsed = EvalCaseSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`${where}: ${formatError(parsed.error)}`);
    if (seen.has(parsed.data.id)) throw new Error(`${where}: duplicate case id "${parsed.data.id}"`);
    seen.add(parsed.data.id);
    cases.push(parsed.data);
  });
  if (cases.length === 0) throw new Error(`${source}: no cases`);
  return cases;
}

export async function loadCases(file: string): Promise<EvalCase[]> {
  return parseCases(await readFile(file, "utf8"), file);
}

function formatError(err: unknown): string {
  return err instanceof z.ZodError ? z.prettifyError(err) : errorMessage(err);
}
