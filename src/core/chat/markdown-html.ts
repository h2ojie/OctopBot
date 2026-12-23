import MarkdownIt from 'markdown-it';

import {
  ExportContentError,
  PDF_MAX_HTML_BYTES,
  PDF_MAX_MARKDOWN_BYTES,
  getExportableReplyText,
  sanitizeExportHeaderText,
  utf8ByteLength,
} from './export-content';

type Token = ReturnType<MarkdownIt['parse']>[number];

const WIDE_TABLE_COLUMN_THRESHOLD = 6;

const PRINT_CSS = `
  @page {
    size: A4;
    margin: 16mm 14mm;
  }
  :root {
    color-scheme: light;
  }
  * {
    box-sizing: border-box;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
      "Noto Sans CJK SC", "Microsoft YaHei", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.65;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .doc-header {
    border-bottom: 1px solid #e5e7eb;
    padding-bottom: 10px;
    margin-bottom: 18px;
  }
  .doc-title {
    margin: 0 0 4px;
    font-size: 16pt;
    font-weight: 700;
    line-height: 1.35;
    color: #111827;
    overflow-wrap: anywhere;
  }
  .doc-meta {
    margin: 0;
    font-size: 9pt;
    color: #6b7280;
  }
  .doc-body > :first-child {
    margin-top: 0;
  }
  h1, h2, h3, h4, h5, h6 {
    color: #111827;
    font-weight: 700;
    line-height: 1.35;
    margin: 1.2em 0 0.5em;
    break-after: avoid;
    page-break-after: avoid;
  }
  h1 { font-size: 15pt; }
  h2 { font-size: 13.5pt; }
  h3 { font-size: 12pt; }
  h4, h5, h6 { font-size: 11pt; }
  p {
    margin: 0 0 0.75em;
    overflow-wrap: anywhere;
  }
  ul, ol {
    margin: 0.4em 0 0.8em;
    padding-left: 1.6em;
  }
  li {
    margin: 0.25em 0;
    overflow-wrap: anywhere;
  }
  li > p {
    margin: 0.25em 0;
  }
  blockquote {
    margin: 0.75em 0;
    padding: 4px 0 4px 12px;
    border-left: 3px solid #d1d5db;
    color: #374151;
  }
  blockquote > :last-child {
    margin-bottom: 0;
  }
  hr {
    border: 0;
    border-top: 1px solid #e5e7eb;
    margin: 1.1em 0;
  }
  a {
    color: #1d4ed8;
    text-decoration: underline;
    overflow-wrap: anywhere;
  }
  .plain-link {
    color: #374151;
    overflow-wrap: anywhere;
  }
  .image-placeholder {
    display: inline-block;
    padding: 2px 6px;
    border-radius: 4px;
    background: #f3f4f6;
    color: #6b7280;
    font-size: 9.5pt;
  }
  code {
    font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace;
    font-size: 9.5pt;
    background: #f3f4f6;
    color: #111827;
    padding: 1px 4px;
    border-radius: 3px;
    overflow-wrap: anywhere;
  }
  .code-block {
    margin: 0.75em 0;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    background: #f9fafb;
    break-inside: auto;
  }
  .code-lang {
    padding: 4px 10px;
    font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
    font-size: 8.5pt;
    color: #4b5563;
    border-bottom: 1px solid #e5e7eb;
    background: #f3f4f6;
    break-after: avoid;
  }
  .code-block pre {
    margin: 0;
    padding: 10px 12px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    word-break: break-word;
    break-inside: auto;
  }
  .code-block pre code {
    background: transparent;
    padding: 0;
    border-radius: 0;
    font-size: 9pt;
    line-height: 1.5;
  }
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    margin: 0.8em 0;
    font-size: 9.5pt;
  }
  thead {
    display: table-header-group;
  }
  tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  th, td {
    border: 1px solid #d1d5db;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  th {
    background: #f3f4f6;
    font-weight: 600;
  }
  .wide-table {
    margin: 0.8em 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .wide-record {
    border: 1px solid #d1d5db;
    border-radius: 6px;
    padding: 8px 10px;
    background: #fafafa;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .wide-field {
    margin: 2px 0;
    font-size: 9.5pt;
    overflow-wrap: anywhere;
  }
  .wide-key {
    font-weight: 600;
    color: #374151;
  }
  .doc-footer {
    margin-top: 22px;
    padding-top: 8px;
    border-top: 1px solid #e5e7eb;
    font-size: 8.5pt;
    color: #6b7280;
  }
`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeWebUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface MarkdownHtmlEnv {
  imagePlaceholder: string;
  linkStack: boolean[];
}

function createMarkdownRenderer(): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    breaks: true,
    linkify: false,
    typographer: false,
  });

  md.renderer.rules.html_block = (tokens: Token[], idx: number) =>
    `<p>${escapeHtml(tokens[idx]?.content ?? '')}</p>\n`;

  md.renderer.rules.html_inline = (tokens: Token[], idx: number) =>
    escapeHtml(tokens[idx]?.content ?? '');

  md.renderer.rules.image = (_tokens: Token[], _idx: number, _options, env: MarkdownHtmlEnv) => {
    const label = env?.imagePlaceholder || '[Image]';
    return `<span class="image-placeholder">${escapeHtml(label)}</span>`;
  };

  md.renderer.rules.link_open = (tokens: Token[], idx: number, _options, env: MarkdownHtmlEnv) => {
    const token = tokens[idx];
    const href = token?.attrGet('href') ?? '';
    const allowed = isSafeWebUrl(href);
    env.linkStack.push(allowed);
    if (allowed) {
      return `<a href="${escapeHtml(href)}" rel="noopener noreferrer">`;
    }
    return '<span class="plain-link">';
  };

  md.renderer.rules.link_close = (
    _tokens: Token[],
    _idx: number,
    _options,
    env: MarkdownHtmlEnv,
  ) => {
    const allowed = env.linkStack.pop();
    return allowed ? '</a>' : '</span>';
  };

  const renderCode = (code: string, info?: string) => {
    const lang = (info ?? '').trim().split(/\s+/)[0] ?? '';
    const langBlock = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : '';
    return `<div class="code-block">${langBlock}<pre><code>${escapeHtml(code)}</code></pre></div>\n`;
  };

  md.renderer.rules.fence = (tokens: Token[], idx: number) => {
    const token = tokens[idx];
    return renderCode(token?.content ?? '', token?.info);
  };

  md.renderer.rules.code_block = (tokens: Token[], idx: number) => {
    const token = tokens[idx];
    return renderCode(token?.content ?? '');
  };

  return md;
}

const markdownRenderer = createMarkdownRenderer();

interface TableCell {
  html: string;
}

interface ParsedTable {
  headers: TableCell[];
  rows: TableCell[][];
}

function findMatchingClose(
  tokens: Token[],
  openIndex: number,
  openType: string,
  closeType: string,
): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    if (tokens[i].type === openType) depth += 1;
    else if (tokens[i].type === closeType) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return tokens.length - 1;
}

function renderTokenStreamBudgeted(
  tokens: Token[],
  startIdx: number,
  endIdx: number,
  env: MarkdownHtmlEnv,
  pushChunk: (chunk: string) => void,
): void {
  const { renderer, options } = markdownRenderer;
  const rules = renderer.rules;

  const renderInlineBudgeted = (inlineTokens: Token[]) => {
    for (let j = 0; j < inlineTokens.length; j += 1) {
      const child = inlineTokens[j];
      const rule = rules[child.type];
      const piece = rule
        ? rule(inlineTokens, j, options, env, renderer)
        : renderer.renderToken(inlineTokens, j, options);
      pushChunk(piece);
    }
  };

  for (let i = startIdx; i <= endIdx; i += 1) {
    const token = tokens[i];
    if (token.type === 'inline') {
      if (token.children) {
        renderInlineBudgeted(token.children);
      }
      continue;
    }
    const rule = rules[token.type];
    const piece = rule
      ? rule(tokens, i, options, env, renderer)
      : renderer.renderToken(tokens, i, options);
    pushChunk(piece);
  }
}

function extractWideTable(
  tokens: Token[],
  startIdx: number,
  endIdx: number,
  env: MarkdownHtmlEnv,
  consumeBytes: (bytes: number) => void,
): ParsedTable {
  const headers: TableCell[] = [];
  const rows: TableCell[][] = [];
  let inHead = false;
  let currentRow: TableCell[] = [];

  for (let i = startIdx + 1; i < endIdx; i += 1) {
    const token = tokens[i];
    if (token.type === 'thead_open') inHead = true;
    else if (token.type === 'thead_close') inHead = false;
    else if (token.type === 'tr_open') currentRow = [];
    else if (token.type === 'tr_close') {
      if (inHead) headers.push(...currentRow);
      else rows.push(currentRow);
    } else if (token.type === 'th_open' || token.type === 'td_open') {
      const closeType = token.type === 'th_open' ? 'th_close' : 'td_close';
      const cellEnd = findMatchingClose(tokens, i, token.type, closeType);
      const cellParts: string[] = [];
      if (i + 1 <= cellEnd - 1) {
        renderTokenStreamBudgeted(tokens, i + 1, cellEnd - 1, env, chunk => {
          consumeBytes(utf8ByteLength(chunk));
          cellParts.push(chunk);
        });
      }
      currentRow.push({ html: cellParts.join('') });
      i = cellEnd;
    }
  }
  return { headers, rows };
}

function renderTokensWithBudget(
  tokens: Token[],
  env: MarkdownHtmlEnv,
  maxBodyBytes: number,
): string {
  const out: string[] = [];
  let accumulatedBytes = 0;
  let wideCellProbeBytes = 0;

  const pushChunk = (chunk: string) => {
    if (!chunk) return;
    accumulatedBytes += utf8ByteLength(chunk);
    if (accumulatedBytes > maxBodyBytes) {
      throw new ExportContentError('too-large');
    }
    out.push(chunk);
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type !== 'table_open') {
      renderTokenStreamBudgeted(tokens, i, i, env, pushChunk);
      continue;
    }

    const tableEnd = findMatchingClose(tokens, i, 'table_open', 'table_close');
    const parsed = extractWideTable(tokens, i, tableEnd, env, delta => {
      wideCellProbeBytes += delta;
      if (accumulatedBytes + wideCellProbeBytes > maxBodyBytes * 2) {
        throw new ExportContentError('too-large');
      }
    });
    wideCellProbeBytes = 0;

    const colCount = Math.max(parsed.headers.length, ...parsed.rows.map(row => row.length), 0);

    // Keep standard table layout when columns fit comfortably OR when a wide table
    // has only header cells and no body rows.
    if (colCount <= WIDE_TABLE_COLUMN_THRESHOLD || parsed.rows.length === 0) {
      renderTokenStreamBudgeted(tokens, i, tableEnd, env, pushChunk);
      i = tableEnd;
      continue;
    }

    pushChunk('<div class="wide-table">');
    for (const row of parsed.rows) {
      pushChunk('<div class="wide-record">');
      for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
        const cell = row[colIndex];
        const label = parsed.headers[colIndex]?.html || `#${colIndex + 1}`;
        pushChunk(
          `<div class="wide-field"><span class="wide-key">${label}: </span><span>${cell.html}</span></div>`,
        );
      }
      pushChunk('</div>');
    }
    pushChunk('</div>\n');
    i = tableEnd;
  }

  return out.join('');
}

export interface RenderReplyPdfHtmlOptions {
  markdown: string;
  title?: string;
  generatedAtLabel?: string;
  imagePlaceholder: string;
  footerNote?: string;
  locale?: string;
}

/**
 * Renders cleaned reply markdown into a self-contained, offline, light-mode
 * print HTML document with zero remote resource fetches and strict byte budgets.
 */
export function renderReplyPdfHtml(options: RenderReplyPdfHtmlOptions): string {
  const cleanMarkdown = getExportableReplyText(options.markdown);
  if (!cleanMarkdown.trim()) {
    throw new ExportContentError('empty');
  }
  if (utf8ByteLength(cleanMarkdown) > PDF_MAX_MARKDOWN_BYTES) {
    throw new ExportContentError('too-large');
  }

  const cleanTitle = options.title ? sanitizeExportHeaderText(options.title) : '';
  const safeTitle = cleanTitle ? escapeHtml(cleanTitle) : '';
  const safeMeta = options.generatedAtLabel?.trim()
    ? escapeHtml(sanitizeExportHeaderText(options.generatedAtLabel))
    : '';
  const safeFooter = options.footerNote?.trim()
    ? escapeHtml(sanitizeExportHeaderText(options.footerNote))
    : '';
  const lang = options.locale?.startsWith('zh') ? 'zh-CN' : 'en';

  const headerHtml =
    safeTitle || safeMeta
      ? `<header class="doc-header">${safeTitle ? `<h1 class="doc-title">${safeTitle}</h1>` : ''}${safeMeta ? `<p class="doc-meta">${safeMeta}</p>` : ''}</header>`
      : '';
  const footerHtml = safeFooter ? `<footer class="doc-footer">${safeFooter}</footer>` : '';

  const shellPrefix = [
    '<!DOCTYPE html>',
    `<html lang="${lang}">`,
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; script-src 'none'; font-src 'none'; frame-src 'none'; object-src 'none';" />`,
    safeTitle ? `<title>${safeTitle}</title>` : '<title>Octop Report</title>',
    `<style>${PRINT_CSS}</style>`,
    '</head>',
    '<body>',
    headerHtml,
    '<main class="doc-body">',
  ].join('');
  const shellSuffix = `</main>${footerHtml}</body></html>`;

  const remainingBudget =
    PDF_MAX_HTML_BYTES - utf8ByteLength(shellPrefix) - utf8ByteLength(shellSuffix);
  if (remainingBudget <= 0) {
    throw new ExportContentError('too-large');
  }

  const env: MarkdownHtmlEnv = {
    imagePlaceholder: options.imagePlaceholder,
    linkStack: [],
  };
  const tokens = markdownRenderer.parse(cleanMarkdown, env);
  const bodyHtml = renderTokensWithBudget(tokens, env, remainingBudget);

  return `${shellPrefix}${bodyHtml}${shellSuffix}`;
}
