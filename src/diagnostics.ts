export type Level = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  level: Level;
  message: string;
  file: string;
  line: number;
  col: number;
  section?: string;
}

export function levelOf(code: string): Level {
  if (code.startsWith("E")) return "error";
  if (code.startsWith("W")) return "warning";
  return "info";
}

export class Diagnostics {
  readonly items: Diagnostic[] = [];

  add(code: string, message: string, at: { file: string; line: number; col?: number }, section?: string): void {
    const d: Diagnostic = { code, level: levelOf(code), message, file: at.file, line: at.line, col: at.col ?? 1 };
    if (section !== undefined) d.section = section;
    this.items.push(d);
  }

  get hasErrors(): boolean {
    return this.items.some((d) => d.level === "error");
  }
}

export function formatDiagnostic(d: Diagnostic): string {
  const where = `${d.file}:${d.line}:${d.col}`;
  const section = d.section ? ` [${d.section}]` : "";
  return `${d.code}  ${where}${section}  ${d.message}`;
}
