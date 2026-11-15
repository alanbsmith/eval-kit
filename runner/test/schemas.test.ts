import { describe, expect, it } from "vitest";
import { canonicalJson, parseCases, parseConfig } from "../src/config/load.js";

const base = { schemaVersion: 1, model: "anthropic:claude-sonnet-5-5" };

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

  it("hash changes with anything that affects behaviour", () => {
    const a = parseConfig(base).hash;
    expect(parseConfig({ ...base, model: "anthropic:claude-haiku-5-5" }).hash).not.toBe(a);
    expect(parseConfig({ ...base, settings: { temperature: 1 } }).hash).not.toBe(a);
    expect(parseConfig({ ...base, system: "be brief" }).hash).not.toBe(a);
    expect(parseConfig({ ...base, maxSteps: 3 }).hash).not.toBe(a);
    expect(parseConfig({ ...base, snapshot: { id: "g", version: "2" } }).hash).not.toBe(a);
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
