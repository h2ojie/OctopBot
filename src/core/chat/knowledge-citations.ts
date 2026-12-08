/**
 * Knowledge-base citations under a reply.
 *
 * The server's `search_knowledge` tool appends a machine-readable marker to
 * its output — `<!--octop-kb-citations:[{kb_id,kb_name,doc_id,filename,path}]-->`
 * — listing the documents the returned passages came from, one per document.
 * The marker names documents only: no passage offsets or page numbers.
 *
 * The model sees that output too and may echo the marker into its answer,
 * where markdown would print it verbatim; `stripCitationMarkers` hides it.
 */

import type { HistoryMessage } from '../api/types';
import { toolOutputText, toolResultsFromFrame } from './tool-results';

export interface KnowledgeCitation {
  kbId: string;
  kbName: string;
  docId: string;
  filename: string;
  /** Path inside the knowledge base, when the server sent one. */
  path?: string;
}

const MARKER_PREFIX = '<!--octop-kb-citations:';

/** The marker as the server appends it: last thing in the output. */
const TRAILING_MARKER_RE = /\n*\s*<!--octop-kb-citations:(\[[\s\S]*?\])-->\s*$/;
/** Any complete marker, wherever it sits (an echo in the reply). */
const ANY_MARKER_RE = /[ \t]*\n*[ \t]*<!--octop-kb-citations:[\s\S]*?-->/g;

function field(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function asCitation(raw: unknown): KnowledgeCitation | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const docId = field(row, 'doc_id', 'docId');
  if (!docId) {
    return null;
  }
  const path = field(row, 'path');
  return {
    kbId: field(row, 'kb_id', 'kbId'),
    kbName: field(row, 'kb_name', 'kbName'),
    docId,
    filename: field(row, 'filename') || docId,
    ...(path ? { path } : {}),
  };
}

/**
 * Split tool output into its readable text and the citations its marker
 * lists. A malformed marker yields no citations; the text still loses the
 * marker so it never reaches the screen.
 */
export function parseKnowledgeCitations(output: unknown): {
  text: string;
  citations: KnowledgeCitation[];
} {
  const raw = toolOutputText(output);
  const match = TRAILING_MARKER_RE.exec(raw);
  if (!match) {
    return { text: stripCitationMarkers(raw), citations: [] };
  }
  const text = raw.slice(0, match.index).replace(/\s+$/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1]);
  } catch {
    return { text, citations: [] };
  }
  if (!Array.isArray(parsed)) {
    return { text, citations: [] };
  }
  return { text, citations: mergeCitations([], parsed.map(asCitation).filter(isCitation)) };
}

function isCitation(value: KnowledgeCitation | null): value is KnowledgeCitation {
  return value !== null;
}

/**
 * Append citations not already listed (by document id), keeping first-seen
 * order. Returns `base` itself when nothing is new, so callers can skip a
 * state update.
 */
export function mergeCitations(
  base: KnowledgeCitation[],
  incoming: KnowledgeCitation[],
): KnowledgeCitation[] {
  if (incoming.length === 0) {
    return base;
  }
  const seen = new Set(base.map(c => c.docId));
  const added: KnowledgeCitation[] = [];
  for (const citation of incoming) {
    if (seen.has(citation.docId)) {
      continue;
    }
    seen.add(citation.docId);
    added.push(citation);
  }
  return added.length === 0 ? base : [...base, ...added];
}

/** Citations carried by a live `tool_result` frame (any shape). */
export function citationsFromToolResultFrame(frame: unknown): KnowledgeCitation[] {
  let citations: KnowledgeCitation[] = [];
  for (const result of toolResultsFromFrame(frame)) {
    citations = mergeCitations(citations, parseKnowledgeCitations(result.output).citations);
  }
  return citations;
}

/**
 * Hide citation markers in text meant for reading. Complete markers go
 * wherever they sit; one that is still open (cut off, or mid-stream) hides
 * everything after its start. While `streaming`, a trailing fragment that
 * could be the start of a marker is held back until the next delta decides.
 */
export function stripCitationMarkers(text: string, streaming = false): string {
  if (!text.includes('<')) {
    return text;
  }
  let out = text.includes(MARKER_PREFIX) ? text.replace(ANY_MARKER_RE, '') : text;
  const open = out.indexOf(MARKER_PREFIX);
  if (open >= 0) {
    out = out.slice(0, open).replace(/\s+$/, '');
  }
  if (streaming) {
    const lt = out.lastIndexOf('<');
    const tail = lt >= 0 ? out.slice(lt) : '';
    if (tail.length >= 2 && MARKER_PREFIX.startsWith(tail)) {
      out = out.slice(0, lt);
    }
  }
  return out;
}

/**
 * Citations per answer for a history page, keyed by the index of the
 * assistant message that renders the answer. Tool results collected since
 * the last user message (or the last answer that took them) attach to the
 * next assistant message with visible text.
 */
export function exchangeCitationsFromHistory(
  messages: HistoryMessage[],
): Map<number, KnowledgeCitation[]> {
  const result = new Map<number, KnowledgeCitation[]>();
  let pending: KnowledgeCitation[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (message.role === 'user') {
      pending = [];
      continue;
    }
    let hasText = false;
    for (const block of message.content) {
      if (block.type === 'tool_result') {
        pending = mergeCitations(pending, parseKnowledgeCitations(block.output).citations);
      } else if (block.type === 'text' && stripCitationMarkers(block.text).trim()) {
        hasText = true;
      }
    }
    if (
      message.role === 'assistant' &&
      hasText &&
      message.status !== 'error' &&
      pending.length > 0
    ) {
      result.set(i, pending);
      pending = [];
    }
  }
  return result;
}
