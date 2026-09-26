// pdfjs-dist ships its worker entry points as plain .mjs/.js files with no
// accompanying type declarations, so TypeScript cannot resolve them. The
// worker is only ever loaded for its side effect (registering itself with
// pdf-parse), so a bare `any` module declaration is accurate here.
//
// NOTE: this file previously lived at types/pdfjs-worker.d.ts. The `types/`
// directory is a stale mirror of the source tree and is now excluded from the
// TypeScript project, so the declarations were moved to the repo root.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";
declare module "pdfjs-dist/legacy/build/pdf.worker.min.mjs";
declare module "pdfjs-dist/legacy/build/pdf.worker.js";
declare module "pdfjs-dist/build/pdf.worker.js";
declare module "pdfjs-dist/*/pdf.worker.mjs";
declare module "pdfjs-dist/*/pdf.worker.js";
