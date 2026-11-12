"use client";

import { isLocalMode } from "@/lib/local-mode";
import { loadAgentCommandTimeoutMs } from "@/lib/storage";

const CONNECTION_KEY = "nova_agent_companion_session_v1";
export const DEFAULT_AGENT_COMPANION_URL = "http://127.0.0.1:43127";

export type AgentCompanionConnection = {
  baseUrl: string;
  token: string;
};

export type AgentRuntimeProfile = {
  host: {
    os: string;
    platform: string;
    architecture: string;
    defaultShell: string;
  };
  execution: {
    kind: string;
    image: string;
    shell: string;
    workingDirectory: string;
    architecture: string;
    node: string;
    python?: string;
    dockerReady: boolean;
    dockerError?: string;
  };
};

export type AgentCompanionStatus = {
  connected: boolean;
  workspace: string;
  dockerReady: boolean;
  dockerError?: string;
  image: string;
  /*
   * Optional on purpose: a companion started before the runtime-profile
   * feature returns a status with no `system`. Typing it as required here let
   * the compiler accept `agentStatus.system.host.os`, which threw at runtime
   * for those older companions.
   */
  system?: AgentRuntimeProfile;
};

const PROFILE_KEY = "nova_agent_runtime_profile_session_v1";

export function loadAgentRuntimeProfile(): AgentRuntimeProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AgentRuntimeProfile> | null;
    // Validate the nested shape: stale or hand-edited entries must not reach
    // the Agent prompt or any code that reads `.host` / `.execution`.
    if (!parsed || typeof parsed !== "object" || !parsed.host || !parsed.execution) return null;
    return parsed as AgentRuntimeProfile;
  } catch {
    return null;
  }
}

export type AgentCommandEvent =
  | { type: "output"; stream: "stdout" | "stderr"; text: string }
  | { type: "exit"; ok: boolean; code: number | null; signal: string | null; stdout: string; stderr: string; error?: string }
  | { type: "error"; error: string };

export function loadAgentCompanionConnection(): AgentCompanionConnection {
  if (typeof window === "undefined") return { baseUrl: DEFAULT_AGENT_COMPANION_URL, token: "" };
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(CONNECTION_KEY) ?? "{}") as Partial<AgentCompanionConnection>;
    return {
      baseUrl: typeof stored.baseUrl === "string" ? stored.baseUrl : DEFAULT_AGENT_COMPANION_URL,
      token: typeof stored.token === "string" ? stored.token : "",
    };
  } catch {
    return { baseUrl: DEFAULT_AGENT_COMPANION_URL, token: "" };
  }
}

export function saveAgentCompanionConnection(connection: AgentCompanionConnection): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(CONNECTION_KEY, JSON.stringify(connection));
}

export async function agentCompanionRequest<T>(
  endpoint: string,
  connection: AgentCompanionConnection,
  init: RequestInit = {},
): Promise<T> {
  if (!connection.token) throw new Error("Pair the local companion in Settings first.");
  const baseUrl = connection.baseUrl.replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${endpoint}`, {
      ...init,
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${connection.token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch {
    if (init.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    throw new Error("NOVA Local Companion is unreachable. Start it on this computer and allow local network access in the browser.");
  }
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Local companion request failed (${response.status}).`);
  return payload;
}

export async function getAgentCompanionStatus(
  connection: AgentCompanionConnection,
): Promise<AgentCompanionStatus> {
  const status = await agentCompanionRequest<AgentCompanionStatus>("/status", connection);
  /*
   * Only cache a real profile. Writing `JSON.stringify(undefined)` produced the
   * literal string "undefined", which then failed to parse on the next read.
   */
  if (typeof window !== "undefined" && status.system) {
    window.sessionStorage.setItem(PROFILE_KEY, JSON.stringify(status.system));
  }
  return status;
}

/**
 * Cheap readiness probe used to gate Agent mode.
 *
 * Never throws: an unpaired browser or an unreachable companion simply reports
 * `ready: false` with a reason the UI can show, so the toggle can explain what
 * to do instead of failing silently when Agent is clicked.
 */
export async function probeAgentCompanion(): Promise<{ ready: boolean; reason: string }> {
  if (isLocalMode()) {
    return { ready: true, reason: "" };
  }

  const connection = loadAgentCompanionConnection();
  if (!connection.token) {
    return {
      ready: false,
      reason: "Download the NOVA Local Companion and run it with Node, then pair it here.",
    };
  }
  try {
    const status = await agentCompanionRequest<AgentCompanionStatus>("/status", connection);
    if (typeof window !== "undefined" && status.system) {
      window.sessionStorage.setItem(PROFILE_KEY, JSON.stringify(status.system));
    }
    if (!status.dockerReady) {
      return {
        ready: false,
        reason: "The local companion is running, but Docker is unavailable. Start Docker to use Agent mode.",
      };
    }
    return { ready: true, reason: "" };
  } catch {
    return {
      ready: false,
      reason: "The NOVA Local Companion is not running. Start it with node nova-agent-companion.mjs, then pair it here.",
    };
  }
}

export async function streamAgentCommand(
  input: { command: string; cwd?: string; timeoutMs?: number },
  onEvent: (event: AgentCommandEvent) => void,
  signal?: AbortSignal,
): Promise<{ command: string; cwd: string; stdout: string; stderr: string; ok: boolean; error?: string }> {
  if (isLocalMode()) {
    const response = await fetch("/api/local-agent/execute", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        command: input.command,
        cwd: input.cwd ?? ".",
        timeoutMs: input.timeoutMs ?? loadAgentCommandTimeoutMs(),
      }),
    });

    const payload = await response.json().catch(() => ({})) as {
      command?: string;
      cwd?: string;
      stdout?: string;
      stderr?: string;
      ok?: boolean;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(payload.error || "The local shell command failed.");
    }

    const result = {
      command: payload.command ?? input.command,
      cwd: payload.cwd ?? input.cwd ?? ".",
      stdout: payload.stdout ?? "",
      stderr: payload.stderr ?? "",
      ok: payload.ok ?? false,
      ...(payload.error ? { error: payload.error } : {}),
    };

    onEvent({ type: "output", stream: "stdout", text: result.stdout });
    onEvent({ type: "output", stream: "stderr", text: result.stderr });
    onEvent({ type: "exit", ok: result.ok, code: result.ok ? 0 : 1, signal: null, stdout: result.stdout, stderr: result.stderr, ...(result.error ? { error: result.error } : {}) });

    return result;
  }

  const connection = loadAgentCompanionConnection();
  if (!connection.token) throw new Error("Pair the local companion in Settings first.");
  let response: Response;
  try {
    response = await fetch(`${connection.baseUrl.replace(/\/+$/, "")}/execute-stream`, {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${connection.token}`,
        "Content-Type": "application/json",
      },
      signal,
      body: JSON.stringify({ tool: "runCommand", input }),
    });
  } catch {
    if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    throw new Error("NOVA Local Companion is unreachable. Start it on this computer and allow local network access in the browser.");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(payload.error || `Local companion request failed (${response.status}).`);
  }
  if (!response.body) throw new Error("Local companion did not provide a command output stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let stdout = "";
  let stderr = "";
  let finalEvent: Extract<AgentCommandEvent, { type: "exit" }> | undefined;
  const processFrames = () => {
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const data = frame.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
      if (!data) continue;
      const event = JSON.parse(data) as AgentCommandEvent;
      if (event.type === "output") {
        if (event.stream === "stdout") stdout += event.text;
        else stderr += event.text;
      }
      if (event.type === "exit") finalEvent = event;
      onEvent(event);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      processFrames();
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
  if (!finalEvent) throw new Error("Local command stream ended before reporting a result.");
  return {
    command: input.command,
    cwd: input.cwd ?? ".",
    stdout,
    stderr,
    ok: finalEvent.ok,
    ...(finalEvent.error ? { error: finalEvent.error } : {}),
  };
}
