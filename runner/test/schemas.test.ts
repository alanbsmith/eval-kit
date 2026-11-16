import { describe, expect, it } from "vitest";
import { canonicalJson, parseCases, parseConfig } from "../src/config/load.js";

const base = { schemaVersion: 1, model: "anthropic:claude-sonnet-5-5" };

const withServer = (extra: object) => ({ ...base, mcpServers: [{ name: "g", command: "node", ...extra }] });

describe("config", () => {
  it("fills defaults", () => {
    const { config } = parseConfig(base);
    expect(config).toMatchObject({ system: "", maxSteps: 10, repeats: 1, mcpServers: [], settings: { maxRetries: 2 } });
  });

  it("hash ignores key order and explicit defaults", () => {
    const a = parseConfig({ ...base, system: "hi", settings: { temperature: 0 } }).hash;
    const b = parseConfig({ settings: { temperature: 0, maxRetries: 2 }, system: "hi", maxSteps: 10, ...base }).hash;
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hash changes with anything that affects behavior", () => {
    const a = parseConfig(base).hash;
    expect(parseConfig({ ...base, model: "anthropic:claude-haiku-5-5" }).hash).not.toBe(a);
    expect(parseConfig({ ...base, settings: { temperature: 1 } }).hash).not.toBe(a);
    expect(parseConfig({ ...base, system: "be brief" }).hash).not.toBe(a);
    expect(parseConfig({ ...base, maxSteps: 3 }).hash).not.toBe(a);
    expect(parseConfig({ ...base, snapshot: { id: "g", version: "2" } }).hash).not.toBe(a);
  });

  it("hash changes with a server's toolTimeoutMs, and ignores an explicit default", () => {
    const a = parseConfig(withServer({})).hash;
    expect(parseConfig(withServer({ toolTimeoutMs: 5000 })).hash).not.toBe(a);
    expect(parseConfig(withServer({ toolTimeoutMs: 60_000 })).hash).toBe(a);
  });

  it("toolTimeoutMs defaults to 60s, is set per server, and must be a positive integer", () => {
    const servers = [
      { name: "a", command: "node" },
      { name: "b", command: "node", toolTimeoutMs: 1500 },
    ];
    const { config } = parseConfig({ ...base, mcpServers: servers });
    expect(config.mcpServers.map((s) => s.toolTimeoutMs)).toEqual([60_000, 1500]);
    for (const bad of [0, -1, 1.5, "10"]) {
      expect(() => parseConfig({ ...base, mcpServers: [{ ...servers[0], toolTimeoutMs: bad }] })).toThrow(
        /toolTimeoutMs/,
      );
    }
  });

  it("snapshot is optional, but needs a version when given", () => {
    expect(() => parseConfig(base)).not.toThrow();
    expect(() => parseConfig({ ...base, snapshot: { id: "g" } })).toThrow(/version/);
    expect(() => parseConfig({ ...base, snapshot: { id: "g", version: "" } })).toThrow(/version/);
    const v1 = parseConfig({ ...base, snapshot: { id: "g", version: "1" } }).hash;
    expect(parseConfig({ ...base, snapshot: { id: "g", version: "2" } }).hash).not.toBe(v1);
  });

  it("hash ignores labels, run counts and transport retries", () => {
    const a = parseConfig(base).hash;
    const b = parseConfig({ ...base, name: "renamed", repeats: 5, concurrency: 4, settings: { maxRetries: 0 } }).hash;
    expect(b).toBe(a);
  });

  it("rejects bad model strings, unknown keys and duplicate servers", () => {
    expect(() => parseConfig({ ...base, model: "claude-sonnet" })).toThrow(/provider:model/);
    expect(() => parseConfig({ ...base, temprature: 0 })).toThrow(/temprature/);
    const s = { name: "g", command: "node" };
    expect(() => parseConfig({ ...base, mcpServers: [s, s] })).toThrow(/duplicate/);
  });

  it("canonicalJson sorts nested keys but not arrays", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: 0 } })).toBe('{"a":{"c":0,"d":[2,1]},"b":1}');
  });
});

describe("cases", () => {
  it("parses JSONL, keeps extra fields, skips blank lines", () => {
    const cases = parseCases(
      '{"id":"a","turns":[{"role":"user","content":"q"}],"expected":"x","tags":["t"]}\n\n' +
        '{"id":"b","turns":[{"role":"user","content":"q2"}]}\n',
    );
    expect(cases.map((c) => c.id)).toEqual(["a", "b"]);
    expect(cases[0]).toMatchObject({ schemaVersion: 1, expected: "x", tags: ["t"] });
  });

  it("reports the line of a bad case", () => {
    const two = '{"id":"a","turns":[{"role":"user","content":"1"},{"role":"user","content":"2"}]}';
    expect(() => parseCases(`{"id":"ok","turns":[{"role":"user","content":"q"}]}\n${two}`, "c.jsonl")).toThrow(
      /c\.jsonl:2.*multi-turn/s,
    );
    expect(() =>
      parseCases(
        '{"id":"a","turns":[{"role":"user","content":"q"}]}\n{"id":"a","turns":[{"role":"user","content":"q"}]}',
      ),
    ).toThrow(/duplicate/);
  });
});
