import { readFile } from "node:fs/promises";

export interface ReportTemplate { title?: string; format?: "html" | "markdown"; top?: number; bundle?: boolean }

export async function loadReportTemplate(path: string): Promise<ReportTemplate> {
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid report template");
  const template = value as Record<string, unknown>;
  if ((template.title !== undefined && typeof template.title !== "string") ||
      (template.format !== undefined && template.format !== "html" && template.format !== "markdown") ||
      (template.top !== undefined && (!Number.isSafeInteger(template.top) || (template.top as number) < 0)) ||
      (template.bundle !== undefined && typeof template.bundle !== "boolean")) throw new Error("invalid report template");
  return template as ReportTemplate;
}

export function reportTitle(title: string | undefined, files: string[], now = new Date()): string {
  return title === undefined ? files.join(", ") : title.replace(/\{sources\}|\{date\}/g,
    token => token === "{sources}" ? files.join(", ") : now.toISOString().slice(0, 10));
}
