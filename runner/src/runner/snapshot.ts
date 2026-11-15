import type { Snapshot } from "../schemas/config.js";
import type { McpServerInfo, SnapshotStatus } from "../schemas/trace.js";

const formatSnapshot = (s: Snapshot) => `${s.id}@${s.version}`;

/** A snapshot check failure; `status` is what the trace records for it. */
export class SnapshotCheckError extends Error {
  constructor(
    readonly status: Extract<SnapshotStatus, "mismatch" | "invalid">,
    message: string,
  ) {
    super(message);
    this.name = "SnapshotCheckError";
  }
}

/**
 * Compare the config's snapshot with what the MCP servers report. Throws a
 * `SnapshotCheckError` if a server's report can't be read, reports a different
 * snapshot, or reports one the config doesn't record.
 */
export function checkSnapshot(
  configured: Snapshot | undefined,
  servers: McpServerInfo[],
): Extract<SnapshotStatus, "verified" | "unverified" | "none"> {
  for (const s of servers) {
    if (s.snapshotError) throw new SnapshotCheckError("invalid", `mcp server "${s.name}": ${s.snapshotError}`);
  }
  const reports = servers.flatMap((s) => (s.snapshot ? [{ server: s.name, snapshot: s.snapshot }] : []));
  for (const { server, snapshot } of reports) {
    if (!configured) {
      throw new SnapshotCheckError(
        "mismatch",
        `mcp server "${server}" reports snapshot ${formatSnapshot(snapshot)}, but the config has no snapshot; ` +
          `add "snapshot": ${JSON.stringify({ id: snapshot.id, version: snapshot.version })}`,
      );
    }
    if (snapshot.id !== configured.id || snapshot.version !== configured.version) {
      throw new SnapshotCheckError(
        "mismatch",
        `mcp server "${server}" reports snapshot ${formatSnapshot(snapshot)}, but the config says ${formatSnapshot(configured)}`,
      );
    }
  }
  if (reports.length) return "verified";
  return configured ? "unverified" : "none";
}
