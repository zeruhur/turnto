export type Level = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  level: Level;
  message: string;
  file: string;
  line: number;
  col: number;
  section?: string;
  /** State element the diagnostic is about, for W105, W106, W108, W114, W115. */
  element?: string;
  /** True for warnings estimated by simulations rather than proved. */
  probable?: boolean;
}

export function levelOf(code: string): Level {
  if (code.startsWith("E")) return "error";
  if (code.startsWith("W")) return "warning";
  return "info";
}

export class Diagnostics {
  readonly items: Diagnostic[] = [];

  add(
    code: string,
    message: string,
    at: { file: string; line: number; col?: number },
    section?: string,
    extra: { element?: string; probable?: boolean } = {},
  ): void {
    const d: Diagnostic = { code, level: levelOf(code), message, file: at.file, line: at.line, col: at.col ?? 1 };
    if (section !== undefined) d.section = section;
    if (extra.element !== undefined) d.element = extra.element;
    if (extra.probable) d.probable = true;
    this.items.push(d);
  }

  get hasErrors(): boolean {
    return this.items.some((d) => d.level === "error");
  }
}

export function formatDiagnostic(d: Diagnostic): string {
  const where = `${d.file}:${d.line}:${d.col}`;
  const section = d.section ? ` [${d.section}]` : "";
  return `${d.code}  ${where}${section}  ${d.message}${d.probable ? " (probable)" : ""}`;
}
