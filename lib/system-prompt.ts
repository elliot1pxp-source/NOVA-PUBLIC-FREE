

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

const SYSTEM_PROMPT_FILE = path.join(repoRoot, 'systemprompt.txt');
const INITIAL_PROMPT_FILE = path.join(repoRoot, 'initial_prompt.txt');


const SYSTEM_PROMPT_FILE_CONTENT = (() => {
  try {
    return fs.readFileSync(SYSTEM_PROMPT_FILE, "utf-8").trim();
  } catch {
    return "";
  }
})();


const INITIAL_PROMPT_FILE_CONTENT = (() => {
  try {
    return fs.readFileSync(INITIAL_PROMPT_FILE, "utf-8").trim();
  } catch {
    return "";
  }
})();


export function readInitialPromptFile(): string {
  return INITIAL_PROMPT_FILE_CONTENT;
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
