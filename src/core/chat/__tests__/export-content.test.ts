import {
  PDF_MAX_HTML_BYTES,
  PDF_MAX_MARKDOWN_BYTES,
  canExportReply,
  getExportableReplyText,
  sanitizeExportHeaderText,
  utf8ByteLength,
} from '../export-content';

describe('export-content', () => {
  it('strips complete and truncated knowledge citation markers', () => {
    const raw =
      'Summary paragraph.\n\n<!--octop-kb-citations:[{"kb_id":"kb1","kb_name":"Docs","doc_id":"d1","filename":"secret/path.pdf"}]-->\n\nNext line.';
    expect(getExportableReplyText(raw)).toBe('Summary paragraph.\n\nNext line.');

    const truncated = 'Answer text\n<!--octop-kb-citations:[{"doc_id":"d1"';
    expect(getExportableReplyText(truncated)).toBe('Answer text');
  });

  it('preserves leading horizontal indentation on first line while trimming leading blank lines', () => {
    expect(getExportableReplyText('\n\n    const x = 1;\n    const y = 2;\n\n')).toBe(
      '    const x = 1;\n    const y = 2;',
    );
  });

  it('strips citation markers from metadata headers', () => {
    expect(
      sanitizeExportHeaderText('健康档案<!--octop-kb-citations:[{"kb_id":"kb1","doc_id":"d1"}]-->'),
    ).toBe('健康档案');
  });

  it('requires finished stream and non-empty visible prose', () => {
    expect(canExportReply('Hello', false)).toBe(true);
    expect(canExportReply('Hello', true)).toBe(false);
    expect(canExportReply('   \n  ', false)).toBe(false);
    expect(canExportReply('<!--octop-kb-citations:[{"doc_id":"d1"}]-->', false)).toBe(false);
  });

  it('computes UTF-8 byte lengths for ASCII, CJK, and emoji', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('乙肝两对半')).toBe(15);
    expect(utf8ByteLength('📄')).toBe(4);
    expect(PDF_MAX_MARKDOWN_BYTES).toBe(200 * 1024);
    expect(PDF_MAX_HTML_BYTES).toBe(1024 * 1024);
  });
});
