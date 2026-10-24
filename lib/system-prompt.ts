

import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));


/**
 * Walks up from this module's directory looking for the directory that actually
 * contains the prompt files. Needed because the module lives at <root>/lib but
 * can be bundled/compiled at a different depth (e.g. .next/server/...), so a
 * fixed '../..' can land outside the repo and silently yield empty prompts.
 */
function resolveRepoRoot(): string {
  const marker = 'systemprompt.txt';
  let current = __dirname;

  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(current, marker))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  // Fall back to a static relative path from this module instead of tracing the
  // entire project root via process.cwd(). This avoids the Turbopack warning and
  // keeps prompt loading working for local/self-hosted builds.
  return path.resolve(__dirname, "..");
}


const repoRoot = resolveRepoRoot();

const SYSTEM_PROMPT_FILE = path.join(repoRoot, 'systemprompt.txt');
const INITIAL_PROMPT_FILE = path.join(repoRoot, 'initial_prompt.txt');
const EXPERT_PROMPT_FILE = path.join(repoRoot, 'modeprompt_expert.txt');
const CODING_PROMPT_FILE = path.join(repoRoot, 'modeprompt_coding.txt');


function readPromptFile(filePath: string): string {
  try {
    return fs.readFileSync(filePath, "utf-8").trim();
  } catch (err) {
    console.warn(`[system-prompt] Failed to read prompt file at ${filePath}:`, err);
    return "";
  }
}


const SYSTEM_PROMPT_FILE_CONTENT = readPromptFile(SYSTEM_PROMPT_FILE);
const INITIAL_PROMPT_FILE_CONTENT = readPromptFile(INITIAL_PROMPT_FILE);
const EXPERT_PROMPT_FILE_CONTENT = readPromptFile(EXPERT_PROMPT_FILE);
const CODING_PROMPT_FILE_CONTENT = readPromptFile(CODING_PROMPT_FILE);


export function readInitialPromptFile(): string {
  return INITIAL_PROMPT_FILE_CONTENT;
}


export function readExpertPromptFile(): string {
  return EXPERT_PROMPT_FILE_CONTENT;
}


export function readCodingPromptFile(): string {
  return CODING_PROMPT_FILE_CONTENT;
}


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
    
  }
  return SYSTEM_PROMPT_FILE_CONTENT;
}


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
    
  }
  return INITIAL_PROMPT_FILE_CONTENT || "";
}


export type ModePromptKey = "expert" | "coding";


const MODE_PROMPT_FILE_DEFAULTS: Record<ModePromptKey, string> = {
  expert: EXPERT_PROMPT_FILE_CONTENT,
  coding: CODING_PROMPT_FILE_CONTENT,
};


/**
 * Returns the mode-specific prompt appended BELOW the main system prompt.
 * Empty string for modes without an override (e.g. "instant").
 */
export async function getModePrompt(
  modelKey: string
): Promise<string> {
  const normalized = String(modelKey ?? "").trim().toLowerCase();
  if (!(normalized in MODE_PROMPT_FILE_DEFAULTS)) {
    return "";
  }
  const mode = normalized as ModePromptKey;

  try {
    const settings = await readData<Record<string, unknown>>(
      STORAGE_KEYS.GLOBAL_SETTINGS,
      {}
    );
    const configured = String(
      settings?.[`${mode.toUpperCase()}_PROMPT`] ?? ""
    ).trim();
    if (configured) {
      return configured;
    }
  } catch {
    
  }
  return MODE_PROMPT_FILE_DEFAULTS[mode] || "";
}
