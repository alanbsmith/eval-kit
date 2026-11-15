import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { SNAPSHOT_RESOURCE_URI, SnapshotSchema, type McpServerConfig } from "../schemas/config.js";
import type { McpServerInfo, ToolInfo } from "../schemas/trace.js";
import type { ToolCallRecord, ToolExecutor } from "../agent/tools.js";
import type { ToolSpec } from "../model/types.js";
import { errorMessage } from "../trace/helpers.js";
import { PACKAGE_NAME, PACKAGE_VERSION } from "../version.js";

export interface McpHostOptions {
  baseDir: string;
  /** Per-call timeout. */
  toolTimeoutMs?: number;
  /** Where server stderr goes; defaults to the runner's stderr. */
  stderr?: "inherit" | "ignore" | "pipe";
  clientName?: string;
}

interface Connected {
  config: McpServerConfig;
  client: Client;
  info: McpServerInfo;
}

/** A set of started MCP servers with their (allow-listed) tools. */
export class McpHost implements ToolExecutor {
  /** Exposed tools as recorded in the trace; `tools` is derived from this. */
  readonly toolInfo: ToolInfo[] = [];
  readonly servers: McpServerInfo[] = [];
  private readonly owner = new Map<string, Connected>();
  private readonly connected: Connected[] = [];

  private constructor(private readonly opts: McpHostOptions) {}

  get tools(): ToolSpec[] {
    return this.toolInfo.map((t) => ({
      name: t.name,
      description: t.description ?? undefined,
      inputSchema: t.inputSchema,
    }));
  }

  static async start(configs: McpServerConfig[], opts: McpHostOptions): Promise<McpHost> {
    const host = new McpHost(opts);
    try {
      for (const cfg of configs) await host.connect(cfg);
    } catch (err) {
      await host.close();
      throw err;
    }
    return host;
  }

  private async connect(cfg: McpServerConfig): Promise<void> {
    const transport = new StdioClientTransport({
      command: cfg.command,
      args: cfg.args,
      cwd: path.resolve(this.opts.baseDir, cfg.cwd ?? "."),
      env: { ...getDefaultEnvironment(), ...expandEnv(cfg.env) },
      stderr: this.opts.stderr ?? "inherit",
    });
    const client = new Client({ name: this.opts.clientName ?? PACKAGE_NAME, version: PACKAGE_VERSION });
    try {
      await client.connect(transport);
    } catch (err) {
      throw new Error(`mcp server "${cfg.name}" failed to start: ${errorMessage(err)}`, { cause: err });
    }
    const version = client.getServerVersion();
    const conn: Connected = {
      config: cfg,
      client,
      info: {
        name: cfg.name,
        serverName: version?.name ?? null,
        serverVersion: version?.version ?? null,
        snapshot: null,
        snapshotError: null,
      },
    };
    this.connected.push(conn);
    this.servers.push(conn.info);
    Object.assign(conn.info, await readReportedSnapshot(client));

    const listed = await listAllTools(client);
    const allow = cfg.allowTools ? new Set(cfg.allowTools) : null;
    if (allow) {
      const missing = [...allow].filter((n) => !listed.some((t) => t.name === n));
      if (missing.length) {
        throw new Error(
          `mcp server "${cfg.name}": allowTools not offered by server: ${missing.join(", ")} ` +
            `(server has: ${listed.map((t) => t.name).join(", ")})`,
        );
      }
    }
    for (const t of listed) {
      if (allow && !allow.has(t.name)) continue;
      const other = this.owner.get(t.name);
      if (other) {
        throw new Error(`tool "${t.name}" is offered by both "${other.config.name}" and "${cfg.name}"`);
      }
      this.owner.set(t.name, conn);
      this.toolInfo.push({
        server: cfg.name,
        name: t.name,
        description: t.description ?? null,
        inputSchema: t.inputSchema,
      });
    }
  }

  async call(name: string, args: unknown): Promise<ToolCallRecord> {
    const conn = this.owner.get(name);
    if (!conn) {
      const error = `tool "${name}" is not available`;
      return { server: null, result: null, isError: true, error, latencyMs: 0, output: `Error: ${error}` };
    }
    const toolArgs = args ?? {};
    if (!isJsonObject(toolArgs)) {
      const error = `arguments for tool "${name}" must be a JSON object`;
      return { server: conn.config.name, result: null, isError: true, error, latencyMs: 0, output: `Error: ${error}` };
    }
    const t0 = performance.now();
    try {
      const result = await conn.client.callTool({ name, arguments: toolArgs }, undefined, {
        timeout: this.opts.toolTimeoutMs ?? 60_000,
      });
      const latencyMs = performance.now() - t0;
      const server = conn.config.name;
      if (!hasContent(result)) {
        // Servers on the 2024-10-07 protocol return `{ toolResult }` instead of `content`.
        return { server, result, isError: false, error: null, latencyMs, output: JSON.stringify(result.toolResult) };
      }
      return { server, result, isError: result.isError === true, error: null, latencyMs, output: resultToText(result) };
    } catch (err) {
      const latencyMs = performance.now() - t0;
      const error = errorMessage(err);
      return { server: conn.config.name, result: null, isError: true, error, latencyMs, output: `Error: ${error}` };
    }
  }

  async close(): Promise<void> {
    await Promise.allSettled(this.connected.map((c) => c.client.close()));
  }
}

/**
 * The snapshot a server reports through `SNAPSHOT_RESOURCE_URI`. A server that
 * doesn't list that resource doesn't report one. A server that lists it but
 * can't serve a valid report gets `snapshotError`, which `checkSnapshot` turns
 * into a failure; recording it here (instead of throwing) keeps the server's
 * details in the trace.
 */
async function readReportedSnapshot(client: Client): Promise<Pick<McpServerInfo, "snapshot" | "snapshotError">> {
  const none = { snapshot: null, snapshotError: null };
  if (!client.getServerCapabilities()?.resources) return none;
  const uris: string[] = [];
  try {
    let cursor: string | undefined;
    do {
      const page = await client.listResources(cursor ? { cursor } : undefined);
      uris.push(...page.resources.map((r) => r.uri));
      cursor = page.nextCursor;
    } while (cursor);
  } catch {
    // Declares resources but can't list them: it doesn't report a snapshot, which
    // is a warning (unverified), not a failure, so third-party servers stay usable.
    return none;
  }
  if (!uris.includes(SNAPSHOT_RESOURCE_URI)) return none;

  try {
    const { contents } = await client.readResource({ uri: SNAPSHOT_RESOURCE_URI });
    const text = contents.find((c) => "text" in c)?.text;
    if (typeof text !== "string") throw new Error("has no text content");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      throw new Error(`is not JSON: ${errorMessage(err)}`, { cause: err });
    }
    const parsed = SnapshotSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`must be {"id", "version"}: ${z.prettifyError(parsed.error)}`);
    return { snapshot: parsed.data, snapshotError: null };
  } catch (err) {
    return { snapshot: null, snapshotError: `resource ${SNAPSHOT_RESOURCE_URI}: ${errorMessage(err)}` };
  }
}

async function listAllTools(client: Client) {
  const tools: Array<{ name: string; description?: string; inputSchema: Record<string, unknown> }> = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  return tools;
}

/** Expand `${VAR}` from the runner's env. Missing vars are an error, not an empty string. */
function expandEnv(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    out[k] = v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, name: string) => {
      const val = process.env[name];
      if (val === undefined) throw new Error(`env var ${name} (used by mcp env ${k}) is not set`);
      return val;
    });
  }
  return out;
}

/** Flatten an MCP CallToolResult into the text the model receives. */
function resultToText(result: CallToolResult): string {
  const parts = result.content.map((c) => (c.type === "text" ? c.text : JSON.stringify(c)));
  if (parts.length) return parts.join("\n");
  if (result.structuredContent !== undefined) return JSON.stringify(result.structuredContent);
  return "";
}

function hasContent(result: CallToolResult | { toolResult: unknown }): result is CallToolResult {
  return Array.isArray((result as Partial<CallToolResult>).content);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
