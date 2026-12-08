/**
 * Tool results as the chat UI needs them, from either source:
 *
 * - live `tool_result` frames — the server forwards the harness chunk, so the
 *   payload is `{node, messages: [ToolMessage…]}` where each message carries
 *   `content`, `tool_call_id`, `name` and `status`. One frame can hold several
 *   messages when parallel calls finish in the same step. A flat
 *   `{name, id, output}` frame is accepted as well.
 * - history `tool_result` blocks — `{id, name, output, error_code?}`.
 */

export interface ToolResult {
  /** Tool call id; empty when the payload did not carry one. */
  id: string;
  name: string;
  /** Readable output text (content blocks joined, other shapes as JSON). */
  output: string;
  failed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? '';
  } catch {
    return '';
  }
}

/**
 * Tool output as text. LangChain tool messages carry either a string or a
 * list of content blocks; text blocks are joined, anything else is shown as
 * JSON so nothing is silently dropped.
 */
export function toolOutputText(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output === null || output === undefined) {
    return '';
  }
  if (Array.isArray(output)) {
    const parts: string[] = [];
    for (const part of output) {
      if (typeof part === 'string') {
        parts.push(part);
      } else if (isRecord(part) && typeof part.text === 'string') {
        parts.push(part.text);
      }
    }
    if (parts.length > 0) {
      return parts.join('\n');
    }
    return output.length > 0 ? stringify(output) : '';
  }
  return stringify(output);
}

function fromToolMessage(message: unknown, fallbackName: string): ToolResult | null {
  if (!isRecord(message)) {
    return null;
  }
  // Node updates can mix in non-tool messages; keep only tool results.
  const kind = message.type ?? message.role;
  if (kind !== undefined && kind !== 'tool') {
    return null;
  }
  const id = typeof message.tool_call_id === 'string' ? message.tool_call_id : '';
  const name = typeof message.name === 'string' && message.name ? message.name : fallbackName;
  return {
    id,
    name,
    output: toolOutputText(message.content),
    failed: message.status === 'error',
  };
}

/** Every tool result a live `tool_result` frame carries (usually one). */
export function toolResultsFromFrame(frame: unknown): ToolResult[] {
  if (!isRecord(frame)) {
    return [];
  }
  const frameName = typeof frame.name === 'string' ? frame.name : '';
  if (Array.isArray(frame.messages)) {
    const results: ToolResult[] = [];
    for (const message of frame.messages) {
      const result = fromToolMessage(message, frameName);
      if (result) {
        results.push(result);
      }
    }
    return results;
  }
  if ('output' in frame) {
    return [
      {
        id: typeof frame.id === 'string' ? frame.id : '',
        name: frameName,
        output: toolOutputText(frame.output),
        failed: typeof frame.error_code === 'string' && frame.error_code !== '',
      },
    ];
  }
  return [];
}
