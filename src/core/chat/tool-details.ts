/**
 * What the tool-call details view shows: the arguments' key fields first,
 * then the whole input and output pretty-printed when they are JSON.
 */

/** Top-level argument names that usually say what a call did, best first. */
const KEY_FIELDS = [
  'query',
  'command',
  'cmd',
  'url',
  'path',
  'file_path',
  'filename',
  'pattern',
  'name',
  'title',
  'prompt',
  'question',
  'text',
];

/** Most key fields listed above the full input. */
const MAX_KEY_FIELDS = 4;
/** Longest value shown in a key-field row; the full input follows anyway. */
const KEY_VALUE_MAX = 200;

export interface ToolInputField {
  key: string;
  value: string;
}

export interface ToolInputView {
  fields: ToolInputField[];
  /** The whole input, pretty-printed when it parses as JSON. */
  pretty: string;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Parse streamed arguments. Some providers send every chunk as a whole
 * object, which concatenates to `{…}{…}`; the last complete object wins.
 */
function parseArguments(raw: string): unknown {
  const whole = parseJson(raw);
  if (whole !== undefined) {
    return whole;
  }
  let depth = 0;
  let start = -1;
  let last: string | null = null;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) {
        start = i;
      }
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        last = raw.slice(start, i + 1);
        start = -1;
      }
    }
  }
  return last === null ? undefined : parseJson(last);
}

function oneLine(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > KEY_VALUE_MAX ? `${flat.slice(0, KEY_VALUE_MAX - 1)}…` : flat;
}

/** Input as key fields plus the full text. Unparseable input is shown as is. */
export function toolInputView(raw: string | undefined): ToolInputView {
  const text = raw?.trim() ?? '';
  if (!text) {
    return { fields: [], pretty: '' };
  }
  const parsed = parseArguments(text);
  if (parsed === undefined) {
    return { fields: [], pretty: text };
  }
  const pretty = JSON.stringify(parsed, null, 2);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { fields: [], pretty };
  }
  const record = parsed as Record<string, unknown>;
  const scalar = (key: string): string | null => {
    const value = record[key];
    if (typeof value === 'string') {
      return value.trim() ? oneLine(value) : null;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    return null;
  };
  const keys = Object.keys(record);
  const ordered = [
    ...KEY_FIELDS.filter(key => keys.includes(key)),
    ...keys.filter(key => !KEY_FIELDS.includes(key)),
  ];
  const fields: ToolInputField[] = [];
  for (const key of ordered) {
    const value = scalar(key);
    if (value !== null) {
      fields.push({ key, value });
    }
    if (fields.length === MAX_KEY_FIELDS) {
      break;
    }
  }
  return { fields, pretty };
}

/** Output pretty-printed when it is a JSON object or array; text otherwise. */
export function toolOutputView(output: string | undefined): string {
  const text = output?.trim() ?? '';
  if (!text || (text[0] !== '{' && text[0] !== '[')) {
    return text;
  }
  const parsed = parseJson(text);
  return parsed === undefined ? text : JSON.stringify(parsed, null, 2);
}

/**
 * The first part of a long text for the collapsed view, cut at a line break
 * near the limit when there is one. `null` when the text fits.
 */
export function collapsedPreview(text: string, limit: number): string | null {
  if (text.length <= limit) {
    return null;
  }
  const cut = text.lastIndexOf('\n', limit);
  return text.slice(0, cut > limit * 0.6 ? cut : limit);
}
