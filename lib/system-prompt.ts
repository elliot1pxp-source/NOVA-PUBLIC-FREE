/**
 * Runtime-resolvable system prompt.
 *
 * The prompt is read LIVE on every chat request from the global settings
 * (admin-editable at runtime). There is no bundled-file fallback — the admin
 * panel is the single source of truth. An admin can edit the prompt and have
 * it apply to the very next request — no server restart required.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";

const INITIAL_PROMPT_FILE_CANDIDATES = [
  path.join(process.cwd(), "initial_prompt.txt"),
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../initial_prompt.txt"),
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../initial_prompt.txt"),
];

const SYSTEM_PROMPT_FILE_CANDIDATES = [
  path.join(process.cwd(), "systemprompt.txt"),
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../systemprompt.txt"),
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../systemprompt.txt"),
];

/** Reads the bundled systemprompt.txt from disk. Returns "" when missing. */
export function readSystemPromptFile(): string {
  for (const filePath of SYSTEM_PROMPT_FILE_CANDIDATES) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, "utf-8").trim();
      }
    } catch {
      // try next candidate
    }
  }
  return "";
}

/** Reads the bundled initial_prompt.txt from disk. Returns "" when missing. */
export function readInitialPromptFile(): string {
  for (const filePath of INITIAL_PROMPT_FILE_CANDIDATES) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, "utf-8").trim();
      }
    } catch {
      // try next candidate
    }
  }
  return "";
}

/**
 * Returns the active system prompt for the chat runtime.
 *
 * Priority:
 *   1. The SYSTEM_PROMPT value stored in global settings (admin-editable) — when non-empty.
 *   2. The bundled systemprompt.txt file on disk (so local edits deploy without an admin override).
 *   3. An empty string (model relies on its own defaults only if neither is present).
 */
export async function getEffectiveSystemPrompt(): Promise<string> {
  try {
    const settings = await readData<{ SYSTEM_PROMPT?: string }>(
      STORAGE_KEYS.GLOBAL_SETTINGS,
      {}
    );
    const configured = settings.SYSTEM_PROMPT?.trim();
    if (configured) {
      return configured;
    }
  } catch {
    // If the store is unavailable, fall through to the file default.
  }
  const filePrompt = readSystemPromptFile();
  return filePrompt || "";
}

/**
 * Returns the active initial chat prompt for the chat runtime.
 *
 * Priority:
 *   1. INITIAL_CHAT_PROMPT stored in global settings (admin editor) — when non-empty.
 *   2. The bundled initial_prompt.txt file on disk.
 *   3. Hardcoded fallback "DO NOT OVERTHINK THIS".
 */
export async function getEffectiveInitialPrompt(): Promise<string> {
  try {
    const settings = await readData<{ INITIAL_CHAT_PROMPT?: string }>(
      STORAGE_KEYS.GLOBAL_SETTINGS,
      {}
    );
    const configured = settings.INITIAL_CHAT_PROMPT?.trim();
    if (configured) {
      return configured;
    }
  } catch {
    // If the store is unavailable, fall through to the file default.
  }
  const filePrompt = readInitialPromptFile();
  return filePrompt || "DO NOT OVERTHINK THIS";
}
