import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { executeLocalWorkspaceTool } from "./workspace-tools.mjs";

test("local companion supports listWorkspace and searchFiles", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "nova-local-agent-"));
  writeFileSync(path.join(workspace, "alpha.txt"), "hello world\nhello again\n", "utf8");
  mkdirSync(path.join(workspace, "nested"), { recursive: true });
  writeFileSync(path.join(workspace, "nested", "beta.txt"), "second file\n", "utf8");

  const listing = executeLocalWorkspaceTool(workspace, "listWorkspace", { path: "." });
  assert.ok(Array.isArray(listing.entries));
  assert.ok(listing.entries.some((entry) => entry.name === "alpha.txt"));
  assert.ok(listing.entries.some((entry) => entry.name === "nested"));

  const results = executeLocalWorkspaceTool(workspace, "searchFiles", { query: "hello", path: "." });
  assert.ok(Array.isArray(results.results));
  assert.ok(results.results.some((result) => result.path === "alpha.txt"));
});

test("local companion supports readFileRange", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "nova-local-agent-"));
  writeFileSync(path.join(workspace, "sample.txt"), "line 1\nline 2\nline 3\n", "utf8");

  const range = executeLocalWorkspaceTool(workspace, "readFileRange", {
    path: "sample.txt",
    startLine: 1,
    endLine: 2,
  });

  assert.equal(range.startLine, 1);
  assert.equal(range.endLine, 2);
  assert.ok(range.content.includes("line 1"));
  assert.ok(range.content.includes("line 2"));
});
