

export const MAX_NON_IMAGE_SIZE_MB = 5;
export const MAX_NON_IMAGE_SIZE_BYTES = MAX_NON_IMAGE_SIZE_MB * 1024 * 1024;




export const MAX_ATTACHMENTS_PER_MESSAGE = 10;
export const MAX_TOTAL_ATTACHMENT_SIZE_MB = 10;
export const MAX_TOTAL_ATTACHMENT_SIZE_BYTES = MAX_TOTAL_ATTACHMENT_SIZE_MB * 1024 * 1024;

export const SUPPORTED_ATTACHMENT_MIME_TYPES = new Set([
  "application/json",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "image/bmp",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/css",
  "text/csv",
  "text/html",
  "text/javascript",
  "text/markdown",
  "text/plain",
  "text/rtf",
  "text/xml",
]);

const EXTENSION_TO_MIME_TYPE: Record<string, string> = {
  
  bmp: "image/bmp",
  css: "text/css",
  csv: "text/csv",
  htm: "text/html",
  html: "text/html",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  js: "text/javascript",
  json: "application/json",
  md: "text/markdown",
  markdown: "text/markdown",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  png: "image/png",
  rtf: "text/rtf",
  text: "text/plain",
  txt: "text/plain",
  webp: "image/webp",
  xml: "text/xml",

  
  
  c: "text/plain",
  cpp: "text/plain",
  cxx: "text/plain",
  cc: "text/plain",
  h: "text/plain",
  hpp: "text/plain",
  hh: "text/plain",

  
  java: "text/plain",

  
  py: "text/plain",

  
  rb: "text/plain",

  
  php: "text/plain",

  
  pl: "text/plain",
  pm: "text/plain",
  perl: "text/plain",

  
  lua: "text/plain",

  
  r: "text/plain",

  
  sh: "text/plain",
  bash: "text/plain",
  zsh: "text/plain",
  fish: "text/plain",
  ps1: "text/plain", 

  
  groovy: "text/plain",
  gradle: "text/plain",

  
  scala: "text/plain",

  
  go: "text/plain",

  
  rs: "text/plain",

  
  swift: "text/plain",

  
  kt: "text/plain",
  kts: "text/plain", 

  
  dart: "text/plain",

  
  nim: "text/plain",

  
  zig: "text/plain",

  
  v: "text/plain",

  
  d: "text/plain",

  
  cr: "text/plain",

  
  ml: "text/plain",

  
  hs: "text/plain",

  
  elm: "text/plain",

  
  clj: "text/plain",
  cljs: "text/plain",
  edn: "text/plain",

  
  erl: "text/plain",
  hrl: "text/plain",

  
  ex: "text/plain",
  exs: "text/plain",

  
  fs: "text/plain",
  fsx: "text/plain",
  fsproj: "text/plain",

  
  ts: "text/plain",
  tsx: "text/plain",
  jsx: "text/plain",
  vue: "text/plain",
  svelte: "text/plain",

  
  scss: "text/plain",
  sass: "text/plain",
  less: "text/plain",

  
  yaml: "text/plain",
  yml: "text/plain",
  toml: "text/plain",
  ini: "text/plain",
  cfg: "text/plain",
  conf: "text/plain",
  properties: "text/plain",
  sql: "text/plain",
  log: "text/plain",

  
  env: "text/plain",
  dockerfile: "text/plain",
  makefile: "text/plain",
  cmake: "text/plain",
};

export const SUPPORTED_ATTACHMENT_ACCEPT = [
  ...SUPPORTED_ATTACHMENT_MIME_TYPES,
  ...Object.keys(EXTENSION_TO_MIME_TYPE).map((extension) => `.${extension}`),
].join(",");

function normalizedMimeType(mimeType: string | undefined) {
  const normalized = mimeType?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const aliases: Record<string, string> = {
    "application/javascript": "text/javascript",
    "application/rtf": "text/rtf",
    "application/x-rtf": "text/rtf",
    "image/jpg": "image/jpeg",
    "text/x-go": "text/plain",
    "text/x-python": "text/plain",
    "text/x-java": "text/plain",
    "text/x-c": "text/plain",
    "text/x-c++": "text/plain",
    "text/x-ruby": "text/plain",
    "text/x-perl": "text/plain",
    "text/x-php": "text/plain",
    "text/x-typescript": "text/plain",
    "text/x-rust": "text/plain",
    "text/x-swift": "text/plain",
    "text/x-kotlin": "text/plain",
    "text/x-scala": "text/plain",
    "text/x-dart": "text/plain",
  };
  return aliases[normalized] ?? normalized;
}

const NON_TEXT_MEDIA_EXTENSIONS = new Set([
  "aac", "aif", "aiff", "avif", "avi", "bmp", "flac", "gif", "heic", "heif",
  "jpeg", "jpg", "m4a", "m4v", "mkv", "mov", "mp3", "mp4", "mpeg", "mpg",
  "ogg", "opus", "png", "tif", "tiff", "wav", "webm", "webp", "wma", "wmv",
]);

export function isNonTextMedia(mimeType: string | undefined, filename: string | undefined): boolean {
  const normalized = normalizedMimeType(mimeType);
  const extension = filename?.split(".").pop()?.toLowerCase() ?? "";
  return normalized.startsWith("image/") || normalized.startsWith("audio/") || normalized.startsWith("video/") || NON_TEXT_MEDIA_EXTENSIONS.has(extension);
}

export function decodeTextAttachment(buffer: ArrayBuffer): string | null {
  const bytes = new Uint8Array(buffer);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe
    ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff
      ? "utf-16be"
      : "utf-8";

  try {
    const content = new TextDecoder(encoding, { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(content)) return null;
    return content;
  } catch {
    return null;
  }
}

function mimeTypeFromFilename(filename: string | undefined) {
  const extension = filename?.split(".").pop()?.toLowerCase();
  return extension ? EXTENSION_TO_MIME_TYPE[extension] : undefined;
}

export function getSupportedAttachmentMimeType({
  mimeType,
  filename,
}: {
  mimeType?: string;
  filename?: string;
}) {
  const normalized = normalizedMimeType(mimeType);
  if (SUPPORTED_ATTACHMENT_MIME_TYPES.has(normalized)) return normalized;
  if (normalized.startsWith("text/")) return "text/plain";

  
  
  
  
  return mimeTypeFromFilename(filename);
}

function getAttachmentMimeType(part: { mediaType?: string; mimeType?: string }) {
  return part.mediaType ?? part.mimeType;
}

export function normalizeAttachmentForModel<
  T extends { mediaType?: string; mimeType?: string; filename?: string }
>(part: T): T {
  const mimeType = getAttachmentMimeType(part);
  const supportedMimeType = getSupportedAttachmentMimeType({
    mimeType,
    filename: part.filename,
  });

  if (!supportedMimeType || supportedMimeType === mimeType) {
    return part;
  }

  return {
    ...part,
    mediaType: supportedMimeType,
    mimeType: supportedMimeType,
  } as T;
}

export function isSupportedAttachment(file: { mimeType?: string; filename?: string }) {
  return Boolean(getSupportedAttachmentMimeType(file));
}

export function isImageMimeType(mimeType?: string): boolean {
  if (!mimeType) return false;
  const normalized = normalizedMimeType(mimeType);
  return normalized.startsWith("image/");
}

export function isTextMimeType(mimeType?: string): boolean {
  if (!mimeType) return false;
  const normalized = normalizedMimeType(mimeType);
  return (
    normalized.startsWith("text/") ||
    normalized === "application/json" ||
    normalized === "application/xml"
  );
}

export function validateFileSize(file: { size: number; type?: string; name?: string }): {
  valid: boolean;
  error?: string;
} {
  const mimeType = getSupportedAttachmentMimeType({
    mimeType: file.type,
    filename: file.name,
  });
  if (!mimeType) {
    return { valid: false, error: `Unsupported file type. ${SUPPORTED_ATTACHMENT_DESCRIPTION}` };
  }
  if (!isImageMimeType(mimeType) && file.size > MAX_NON_IMAGE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File too large. Non-image files are limited to ${MAX_NON_IMAGE_SIZE_MB}MB.`,
    };
  }
  return { valid: true };
}


export function validateAttachmentBatch(files: Array<{ size: number; type?: string; name?: string }>): {
  valid: boolean;
  error?: string;
} {
  if (files.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return {
      valid: false,
      error: `Too many files. A message can include at most ${MAX_ATTACHMENTS_PER_MESSAGE} files.`,
    };
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_TOTAL_ATTACHMENT_SIZE_BYTES) {
    return {
      valid: false,
      error: `Files are too large in total. The combined size is limited to ${MAX_TOTAL_ATTACHMENT_SIZE_MB}MB per message.`,
    };
  }

  return { valid: true };
}

export const SUPPORTED_ATTACHMENT_DESCRIPTION =
  "PDF, TXT, Markdown, HTML, CSS, XML, CSV, RTF, JavaScript, JSON, BMP, JPEG, PNG, WebP, " +
  "and source code files (Java, Python, C, C++, Ruby, Go, Rust, Swift, Kotlin, PHP, Perl, Scala, " +
  "TypeScript, Dart, and many others). Video (MP4), audio (MP3), archives (ZIP), executables (EXE, APK), " +
  "and Java bytecode (.class) are not supported.";


export function normalizeDataUrl(
  dataUrl: string,
  normalizedMimeType: string
): string {
  const match = dataUrl.match(/^data:([^;]+);/);
  if (!match) return dataUrl;

  const originalMime = match[1];
  if (originalMime === normalizedMimeType) return dataUrl;

  return dataUrl.replace(/^data:[^;]+;/, `data:${normalizedMimeType};`);
}
