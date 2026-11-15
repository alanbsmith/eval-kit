import { describe, expect, it } from "vitest";
import { SnapshotCheckError, checkSnapshot } from "../src/runner/snapshot.js";
import type { McpServerInfo } from "../src/schemas/trace.js";

const server = (
  name: string,
  snapshot: McpServerInfo["snapshot"],
  snapshotError: McpServerInfo["snapshotError"] = null,
): McpServerInfo => ({ name, serverName: name, serverVersion: "1.0.0", snapshot, snapshotError });

const failure = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof SnapshotCheckError) return { status: err.status, message: err.message };
    throw err;
  }
  throw new Error("expected checkSnapshot to throw");
};
const v1 = { id: "graph", version: "1" };

describe("checkSnapshot", () => {
  it("is verified when every reporting server matches the config", () => {
    expect(checkSnapshot(v1, [server("graph", v1), server("other", null)])).toBe("verified");
  });

  it("ignores extra fields on either side", () => {
    expect(checkSnapshot({ ...v1, source: "docs@1" }, [server("graph", { ...v1, built: "x" })])).toBe("verified");
  });

  it("is unverified when the config names a snapshot but no server reports one", () => {
    expect(checkSnapshot(v1, [server("graph", null)])).toBe("unverified");
    expect(checkSnapshot(v1, [])).toBe("unverified");
  });

  it("is none when there is no snapshot anywhere", () => {
    expect(checkSnapshot(undefined, [server("graph", null)])).toBe("none");
  });

  it("fails on a different version or id", () => {
    expect(() => checkSnapshot(v1, [server("graph", { id: "graph", version: "2" })])).toThrow(
      'mcp server "graph" reports snapshot graph@2, but the config says graph@1',
    );
    expect(() => checkSnapshot(v1, [server("graph", { id: "docs", version: "1" })])).toThrow(/docs@1/);
  });

  it("tags failures with the status the trace records", () => {
    expect(failure(() => checkSnapshot(v1, [server("graph", { id: "graph", version: "2" })])).status).toBe("mismatch");
    expect(failure(() => checkSnapshot(undefined, [server("graph", v1)])).status).toBe("mismatch");
  });

  it("is invalid when a server's report couldn't be read, even if another server matches", () => {
    expect(
      failure(() =>
        checkSnapshot(v1, [server("graph", v1), server("broken", null, "resource eval-kit://snapshot: is not JSON")]),
      ),
    ).toEqual({ status: "invalid", message: 'mcp server "broken": resource eval-kit://snapshot: is not JSON' });
  });

  it("fails when a server reports a snapshot the config doesn't record", () => {
    expect(() => checkSnapshot(undefined, [server("graph", v1)])).toThrow(
      /reports snapshot graph@1, but the config has no snapshot; add "snapshot": \{"id":"graph","version":"1"\}/,
    );
  });
});
