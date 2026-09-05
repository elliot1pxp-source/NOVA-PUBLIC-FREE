declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";
declare module "pdfjs-dist/legacy/build/pdf.worker.min.mjs";
declare module "pdfjs-dist/legacy/build/pdf.worker.js";
declare module "pdfjs-dist/build/pdf.worker.js";

// Fallback if other paths are used by different pdfjs-dist versions
declare module "pdfjs-dist/*/pdf.worker.mjs";
declare module "pdfjs-dist/*/pdf.worker.js";
