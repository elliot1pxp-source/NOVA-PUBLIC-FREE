import type { AppFontChoice } from "@/lib/storage";

export type AppFontOption = {
  value: AppFontChoice;
  label: string;
  description: string;
  family: string;
};

export const APP_FONT_OPTIONS: readonly AppFontOption[] = [
  {
    value: "system",
    label: "System",
    description: "Clean sans",
    family: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  {
    value: "serif",
    label: "Serif",
    description: "Classic reading",
    family: 'ui-serif, Georgia, Cambria, "Times New Roman", serif',
  },
  {
    value: "rounded",
    label: "Rounded",
    description: "Nunito",
    family: '"NOVA Rounded", ui-rounded, system-ui, sans-serif',
  },
  {
    value: "mono",
    label: "Monospace",
    description: "Technical",
    family: 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace',
  },
];

export function applyAppFontChoice(choice: AppFontChoice) {
  if (typeof document === "undefined") return;
  const option = APP_FONT_OPTIONS.find((item) => item.value === choice) ?? APP_FONT_OPTIONS[0];
  document.documentElement.style.setProperty("--app-font-family", option.family);
}

export function applyAppContentWidth(width: number) {
  if (typeof document === "undefined") return;
  const safeWidth = Math.min(60, Math.max(36, width));
  document.documentElement.style.setProperty("--app-content-width", `${safeWidth}rem`);
}
