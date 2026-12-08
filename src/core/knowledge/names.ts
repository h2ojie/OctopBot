/** Server limits (`CreateBaseBody.name`, `RenameDocumentBody.new_name`, `CreateTextDocumentBody.name`). */
export const KNOWLEDGE_NAME_MAX = {
  base: 200,
  document: 255,
  note: 200,
} as const;

export type KnowledgeNameKind = keyof typeof KNOWLEDGE_NAME_MAX;

export type KnowledgeNameProblem = 'empty' | 'tooLong' | 'separator';

/**
 * What is wrong with a name before it is sent, or `null` when it is fine.
 * Document and note names are single path segments: the server rejects
 * slashes, `.` and `..`.
 */
export function knowledgeNameProblem(
  raw: string,
  kind: KnowledgeNameKind,
): KnowledgeNameProblem | null {
  const name = raw.trim();
  if (!name) {
    return 'empty';
  }
  if (name.length > KNOWLEDGE_NAME_MAX[kind]) {
    return 'tooLong';
  }
  if (kind !== 'base' && (/[/\\]/.test(name) || name === '.' || name === '..')) {
    return 'separator';
  }
  return null;
}

/** `report.final.pdf` → `{ stem: 'report.final', suffix: '.pdf' }`; dotfiles keep their name. */
export function splitKnowledgeFileName(name: string): { stem: string; suffix: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return { stem: name, suffix: '' };
  }
  return { stem: name.slice(0, dot), suffix: name.slice(dot) };
}

/**
 * The full name a rename sends. Files are renamed by their stem so the
 * extension (which decides how the server parses the file) is kept; folders
 * take the input as is.
 */
export function renamedKnowledgeName(current: string, input: string, isFolder: boolean): string {
  const trimmed = input.trim();
  if (isFolder) {
    return trimmed;
  }
  return `${trimmed}${splitKnowledgeFileName(current).suffix}`;
}

/** Text a rename field starts with: the stem for files, the whole name for folders. */
export function editableKnowledgeName(current: string, isFolder: boolean): string {
  return isFolder ? current : splitKnowledgeFileName(current).stem;
}
