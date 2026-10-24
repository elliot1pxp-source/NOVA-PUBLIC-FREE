import assert from "node:assert/strict";
import { test } from "node:test";

import { executeBuiltInAgentCommand, executeBuiltInAgentTool, importAttachmentIntoBuiltInAgentWorkspace, loadBuiltInAgentWorkspace, readBuiltInAgentFile, resetBrowserPythonRuntime, writeBuiltInAgentFile } from "./browser-agent-tools";
import { countAgentToolStepCalls, DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS, loadAgentCommandTimeoutSeconds, saveAgentCommandTimeoutSeconds } from "./storage";

const store = new Map<string, string>();

(globalThis as any).window = {
  localStorage: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  },
};


test("agent command timeout defaults to one hour and clamps to the supported range", () => {
  assert.equal(DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS, 3600);
  assert.equal(loadAgentCommandTimeoutSeconds(), 3600);

  saveAgentCommandTimeoutSeconds(240);
  assert.equal(loadAgentCommandTimeoutSeconds(), 240);

  saveAgentCommandTimeoutSeconds(99999);
  assert.equal(loadAgentCommandTimeoutSeconds(), 3600);
});

test("agent tool step count ignores the current call when checking whether the configured limit is reached", () => {
  const messages = [
    { role: "assistant", parts: [{ type: "tool-runCommand", toolCallId: "first" }] },
    { role: "assistant", parts: [{ type: "dynamic-tool", toolName: "readFile", toolCallId: "second" }] },
    { role: "assistant", parts: [{ type: "tool-writeFile", toolCallId: "current" }] },
  ];

  assert.equal(countAgentToolStepCalls(messages), 3);
  assert.equal(countAgentToolStepCalls(messages, "current"), 2);
  assert.equal(countAgentToolStepCalls(messages, "second"), 2);
});

test("built-in agent stores uploaded text attachments in the chat workspace", () => {
  const chatId = "attachment-import-chat";
  const result = importAttachmentIntoBuiltInAgentWorkspace(
    chatId,
    "notes.txt",
    "data:text/plain;base64,aGVsbG8gd29ybGQ=",
    "text/plain",
  );

  assert.equal(result.ok, true);
  assert.match(result.path, /^uploads\/notes\.txt$/);

  const workspace = loadBuiltInAgentWorkspace(chatId);
  assert.equal(workspace.files[result.path], "");

  const content = readBuiltInAgentFile(chatId, result.path).content;
  assert.equal(content, "hello world");
});

test("built-in agent dispatches supported browser tools and reports unsupported ones explicitly", async () => {
  const chatId = "tool-dispatch-chat";
  writeBuiltInAgentFile(chatId, "notes.txt", "hello\nworld\n");

  const ranged = await executeBuiltInAgentTool(chatId, "readFileRange", { path: "notes.txt", startLine: 1, endLine: 2 }) as any;
  assert.equal(ranged.ok, true);
  assert.equal(ranged.stdout, "hello\nworld");

  const stat = await executeBuiltInAgentTool(chatId, "getFileInfo", { path: "notes.txt" }) as any;
  assert.equal(stat.ok, true);
  assert.equal(stat.path, "notes.txt");

  const unsupported = await executeBuiltInAgentTool(chatId, "previewEdit", { path: "notes.txt", before: "hello", after: "hi" }) as any;
  assert.equal(unsupported.ok, false);
  assert.match(String(unsupported.error), /Unsupported built-in tool/i);
});

test("built-in agent rejects malformed writeFile payloads with a helpful error", async () => {
  const chatId = "malformed-write-chat";
  const result = await executeBuiltInAgentTool(chatId, "writeFile", { path: "wifi_scanner.py" } as any) as any;
  assert.equal(result.ok, false);
  assert.match(String(result.error), /both "path" and "content" are required/i);
});

test("built-in agent rejects empty runCommand payloads without throwing", async () => {
  const result = await executeBuiltInAgentTool("empty-run-command-chat", "runCommand", {} as any) as any;
  assert.equal(result.ok, false);
  assert.match(String(result.error), /browser-side command is required/i);
});

test("built-in agent supports partial file edits", async () => {
  const chatId = "edit-test-chat";
  writeBuiltInAgentFile(chatId, "notes.txt", "hello world");
  await executeBuiltInAgentCommand(chatId, "edit notes.txt 'hello' 'hello nova'");
  const result = (await executeBuiltInAgentCommand(chatId, "cat notes.txt")) as any;
  assert.equal(result.stdout, "hello nova world");
});

test("built-in agent can fetch remote page content", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    assert.match(String(target), /^\/api\/fetch-url\?/);
    return new Response(JSON.stringify({
      ok: true,
      url: "https://example.com/page",
      status: 200,
      contentType: "text/html; charset=utf-8",
      text: "<html><body>hello from the web</body></html>",
      headers: { "content-type": "text/html; charset=utf-8" },
    }), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  };

  try {
    const result = (await executeBuiltInAgentCommand("fetch-test-chat", "fetch https://example.com/page")) as any;
    assert.equal(result.ok, true);
    assert.match(String(result.stdout), /hello from the web/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("built-in agent supports explicit fetch bypass with custom headers", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(target, "http://localhost");
    const headerJson = url.searchParams.get("headers") ?? "{}";
    const headers = JSON.parse(headerJson) as Record<string, string>;
    assert.equal(url.searchParams.get("bypass"), "true");
    assert.equal(headers["Authorization"], "Bearer test-token");
    return new Response(JSON.stringify({
      ok: true,
      url: "https://example.com/api/gateway/models",
      status: 200,
      contentType: "application/json; charset=utf-8",
      text: '{"models":[{"id":"test"}]}',
      headers: { "content-type": "application/json; charset=utf-8" },
    }), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  };

  try {
    const result = (await executeBuiltInAgentCommand(
      "fetch-bypass-chat",
      'fetch --bypass --header "Authorization: Bearer test-token" https://example.com/api/gateway/models',
    )) as any;
    assert.equal(result.ok, true);
    assert.match(String(result.stdout), /\{"models\":\[\{"id":"test"\}\]\}/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test("built-in agent supports the new range and stat commands", async () => {
  const chatId = "range-stat-chat";
  writeBuiltInAgentFile(chatId, "alpha.txt", "one\ntwo\nthree\nfour\n");

  const rangeResult = (await executeBuiltInAgentCommand(chatId, "readFileRange alpha.txt 2 2")) as any;
  assert.equal(rangeResult.ok, true);
  assert.equal(rangeResult.stdout, "two\nthree");

  const statResult = (await executeBuiltInAgentCommand(chatId, "stat alpha.txt")) as any;
  assert.equal(statResult.ok, true);
  assert.equal(statResult.path, "alpha.txt");
  assert.equal(statResult.size, 19);
});

test("built-in agent supports lightweight URL parsing and validation", async () => {
  const validated = (await executeBuiltInAgentCommand("url-validate-chat", "validateUrl https://example.com/path?x=1#section")) as any;
  assert.equal(validated.ok, true);
  assert.equal(validated.valid, true);
  assert.equal(validated.protocol, "https:");

  const parsed = (await executeBuiltInAgentCommand("url-parse-chat", "parseUrl https://example.com:8443/path?x=1&y=2#frag")) as any;
  assert.equal(parsed.ok, true);
  assert.equal(parsed.hostname, "example.com");
  assert.equal(parsed.port, "8443");
  assert.equal(parsed.path, "/path");
  assert.equal(parsed.fragment, "frag");
});

test("built-in agent can extract page metadata from a fetched URL", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    assert.match(String(target), /^\/api\/fetch-url\?/);
    return new Response(JSON.stringify({
      ok: true,
      url: "https://example.com/page",
      status: 200,
      contentType: "text/html; charset=utf-8",
      text: "<html><head><title>Example Title</title><meta name=\"description\" content=\"Example summary\"><meta name=\"author\" content=\"Nova\"><link rel=\"canonical\" href=\"https://example.com/canonical\"></head><body><h1>Hello</h1><a href=\"/about\">About</a><img src=\"/image.png\"></body></html>",
      headers: { "content-type": "text/html; charset=utf-8" },
    }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });
  };

  try {
    const titleResult = (await executeBuiltInAgentCommand("url-title-chat", "getPageTitle https://example.com/page")) as any;
    assert.equal(titleResult.ok, true);
    assert.equal(titleResult.title, "Example Title");

    const metadata = (await executeBuiltInAgentCommand("url-metadata-chat", "getPageMetadata https://example.com/page")) as any;
    assert.equal(metadata.ok, true);
    assert.equal(metadata.description, "Example summary");
    assert.equal(metadata.author, "Nova");
    assert.equal(metadata.canonical, "https://example.com/canonical");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("built-in agent resolves './' and '..' path prefixes to the same workspace entry", async () => {
  const chatId = "path-prefix-chat";
  writeBuiltInAgentFile(chatId, "dice_sim.py", "print('root')\n");
  writeBuiltInAgentFile(chatId, "src/dice_sim.py", "print('src')\n");

  /*
   * Every one of these addresses the same stored file. Models routinely
   * prefix the current directory, and the lookup used to miss the entry and
   * fail with "File not found: ./dice_sim.py".
   */
  for (const path of ["dice_sim.py", "./dice_sim.py", "/dice_sim.py", "dice_sim.py/"]) {
    const result = await executeBuiltInAgentCommand(chatId, `cat ${path}`) as any;
    assert.equal(result.ok, true, `cat ${path} resolved`);
    assert.match(String(result.stdout), /root/);
    assert.equal(result.path, "dice_sim.py", `cat ${path} reported a canonical path`);
  }

  // Middle-directory segments collapse too.
  const nested = await executeBuiltInAgentCommand(chatId, "cat src/./dice_sim.py") as any;
  assert.equal(nested.ok, true);
  assert.equal(nested.path, "src/dice_sim.py");

  const resolved = await executeBuiltInAgentCommand(chatId, "cat src/../dice_sim.py") as any;
  assert.equal(resolved.ok, true);
  assert.equal(resolved.path, "dice_sim.py", "'..' climbs to the parent entry");

  // A directory that legitimately starts with a dot is not treated as "current".
  writeBuiltInAgentFile(chatId, ".venv/bin/python", "x\n");
  const dottedDir = await executeBuiltInAgentCommand(chatId, "cat .venv/bin/python") as any;
  assert.equal(dottedDir.ok, true);
  assert.equal(dottedDir.path, ".venv/bin/python", "dot-prefixed directories survive normalization");
});

test("built-in agent can locate a file by name across every workspace folder", async () => {
  const chatId = "which-chat";
  writeBuiltInAgentFile(chatId, "dice_sim.py", "print('root')\n");
  writeBuiltInAgentFile(chatId, "src/dice_sim.py", "print('src')\n");
  writeBuiltInAgentFile(chatId, "uploads/notes.txt", "hello world\n");

  const result = await executeBuiltInAgentCommand(chatId, "which dice_sim.py") as any;
  assert.equal(result.ok, true);
  assert.equal(result.matches.length, 2, "finds the same file name in more than one folder");
  assert.deepEqual(result.matches, ["dice_sim.py", "src/dice_sim.py"]);
  assert.match(result.stdout, /dice_sim\.py/);

  // An extensionless name resolves too, since callers rarely know the extension.
  const byStem = await executeBuiltInAgentCommand(chatId, "which dice_sim") as any;
  assert.equal(byStem.ok, true);
  assert.deepEqual(byStem.matches, ["dice_sim.py", "src/dice_sim.py"]);

  // A single match in a nested folder reports its full workspace path.
  const nested = await executeBuiltInAgentCommand(chatId, "which notes.txt") as any;
  assert.equal(nested.ok, true);
  assert.deepEqual(nested.matches, ["uploads/notes.txt"]);

  const missing = await executeBuiltInAgentCommand(chatId, "which nope.py") as any;
  assert.equal(missing.ok, false);
  assert.match(String(missing.error), /not found: nope\.py/);
});

test("built-in agent can execute Python and install pip packages in the browser runtime", async () => {
  const originalLoadPyodide = (globalThis as any).loadPyodide;
  const originalDocument = (globalThis as any).document;
  const fakeRuntime = {
    FS: {
      mkdir: () => undefined,
      writeFile: () => undefined,
    },
    runPythonAsync: async (code: string) => {
      if (code.includes("import micropip")) return "pip ready";
      if (code.includes("print(2 + 3)")) return "5";
      if (code.includes("runpy.run_path")) return "script ok";
      return "ok";
    },
    loadPackage: async () => undefined,
  };

  (globalThis as any).loadPyodide = async () => fakeRuntime;
  (globalThis as any).document = {
    head: { appendChild: () => undefined },
    querySelector: () => null,
  };

  try {
    const pythonResult = await executeBuiltInAgentCommand("python-chat", 'python -c "print(2 + 3)"');
    assert.equal((pythonResult as any).ok, true);
    assert.match(String((pythonResult as any).stdout), /5/);

    const pipResult = await executeBuiltInAgentCommand("python-pip-chat", "pip install requests");
    assert.equal((pipResult as any).ok, true);
    assert.match(String((pipResult as any).stdout), /pip ready|installed/i);

    writeBuiltInAgentFile("python-script-chat", "demo.py", "print('script ok')\n");
    const scriptResult = await executeBuiltInAgentCommand("python-script-chat", "python demo.py");
    assert.equal((scriptResult as any).ok, true);
    assert.match(String((scriptResult as any).stdout), /script ok/);
  } finally {
    (globalThis as any).loadPyodide = originalLoadPyodide;
    (globalThis as any).document = originalDocument;
  }
});

test("built-in agent still runs a Python script when the Pyodide filesystem write fails", async () => {
  const originalLoadPyodide = (globalThis as any).loadPyodide;
  const originalDocument = (globalThis as any).document;
  // Earlier tests seed the cached runtime; drop it so this test installs its own.
  resetBrowserPythonRuntime();

  /*
   * Pyodide's FS is Emscripten's and rejects with plain objects instead of
   * Error instances. The previous implementation let that non-Error escape,
   * which made every `python <file>` run fail even though executing the same
   * source through the Run code button worked.
   *
   * The important part is *which* Python the runtime receives. Keeping runpy on
   * a path that was never written produced the bare "FileNotFoundError:
   * /workspace/demo.py" traceback, so the fallback has to send the source.
   */
  const failingFs = {
    mkdir: () => {
      throw { errno: 44, message: "FS error: no such file/dir for '/workspace'" };
    },
    writeFile: () => {
      throw { errno: 44, message: "FS error: no such file/dir for '/workspace/demo.py'" };
    },
  };

  const executed: string[] = [];
  const fakeRuntime = {
    FS: failingFs,
    runPythonAsync: async (code: string) => {
      executed.push(code);
      if (code.includes("runpy.run_path")) return "ran via runpy";
      if (code.includes("print('script ok')")) return "script ok";
      return "ok";
    },
    loadPackage: async () => undefined,
  };

  (globalThis as any).loadPyodide = async () => fakeRuntime;
  (globalThis as any).document = {
    head: { appendChild: () => undefined },
    querySelector: () => null,
  };

  try {
    writeBuiltInAgentFile("python-fs-failure-chat", "demo.py", "print('script ok')\n");
    const result = await executeBuiltInAgentCommand("python-fs-failure-chat", "python3 demo.py");
    assert.equal((result as any).ok, true, "script execution survived the filesystem failure");
    assert.match(String((result as any).stdout), /script ok/);
    // The script source itself reached the runtime; runpy was not used.
    const ranViaRunpy = executed.some((code) => code.includes("runpy.run_path"));
    assert.equal(ranViaRunpy, false, "must not point runpy at a file that was never written");
    const ranInline = executed.some((code) => code.includes("print('script ok')"));
    assert.equal(ranInline, true, "the script source was executed directly");
  } finally {
    (globalThis as any).loadPyodide = originalLoadPyodide;
    (globalThis as any).document = originalDocument;
  }
});

