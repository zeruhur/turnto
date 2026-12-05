export * from "./ir.js";
export * from "./diagnostics.js";
export { parseBook, type ParseResult, type ReadFile } from "./parser/parser.js";
export { analyze, type AnalysisOptions, DEFAULT_OPTIONS } from "./analysis/static.js";
export { checkBook, loadConfig, lockPath, type Config } from "./check.js";
