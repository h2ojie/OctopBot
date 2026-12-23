import { utf8ByteLength } from '../export-content';
import {
  buildReplyPdfFileName,
  formatExportTimestamp,
  inferReportTitleFromMarkdown,
  pickUniqueFileName,
  safeAttachmentExportName,
  sanitizeExportTitle,
  truncateFilenameUtf8,
} from '../export-filename';

describe('export-filename', () => {
  const fixedDate = new Date(2026, 11, 14, 17, 6);

  it('formats local timestamps as YYYYMMDD-HHmm', () => {
    expect(formatExportTimestamp(fixedDate)).toBe('20261214-1706');
  });

  it('keeps thread title alongside Octop-Report-YYYYMMDD-HHmm.pdf', () => {
    expect(
      buildReplyPdfFileName({
        threadTitle: '脚部肿痛与乙肝随访分析',
        markdown: '# 摘要',
        date: fixedDate,
      }),
    ).toBe('脚部肿痛与乙肝随访分析-Octop-Report-20261214-1706.pdf');
  });

  it('infers only real Markdown headings and ignores prose, code fences, lists, and tables', () => {
    expect(
      buildReplyPdfFileName({
        threadTitle: '新对话',
        markdown: '## 胆囊结石随访建议\n\n正文内容',
        date: fixedDate,
      }),
    ).toBe('胆囊结石随访建议-Octop-Report-20261214-1706.pdf');

    expect(
      inferReportTitleFromMarkdown(
        '```md\n# code heading\n```\n\n    # indented code\n\n| H1 | H2 |\n| --- | --- |\n\n### 第一部分：血常规',
      ),
    ).toBe('第一部分：血常规');

    expect(inferReportTitleFromMarkdown('普通正文第一行\n\n- 列表项')).toBe('');
    expect(inferReportTitleFromMarkdown('```ts\nconst example = 1;\n```')).toBe('');
  });

  it('falls back to Octop-Report-YYYYMMDD-HHmm.pdf when no valid heading or title exists', () => {
    expect(
      buildReplyPdfFileName({
        threadTitle: 'New chat',
        markdown: '只有普通正文没有标题。',
        date: fixedDate,
      }),
    ).toBe('Octop-Report-20261214-1706.pdf');
  });

  it('strips knowledge citations and unsafe path/BiDi characters from titles and attachment names', () => {
    expect(
      sanitizeExportTitle('随访总结<!--octop-kb-citations:[{"kb_id":"kb1","doc_id":"d1"}]-->'),
    ).toBe('随访总结');
    expect(sanitizeExportTitle('../../../etc/passwd\u0000\u202e')).toBe('etc passwd');
    expect(sanitizeExportTitle('第一部分: 血常规')).toBe('第一部分 血常规');

    const longTitle = '极长标题测试'.repeat(20);
    const fileName = buildReplyPdfFileName({ threadTitle: longTitle, date: fixedDate });
    expect(fileName.endsWith('-Octop-Report-20261214-1706.pdf')).toBe(true);
    expect(utf8ByteLength(fileName)).toBeLessThanOrEqual(180);

    const longChinesePdf = `${'体检分析报告'.repeat(18)}📄.PDF`;
    const safeAttach = safeAttachmentExportName(longChinesePdf);
    expect(safeAttach.endsWith('.PDF')).toBe(true);
    expect(utf8ByteLength(safeAttach)).toBeLessThanOrEqual(180);
    expect(truncateFilenameUtf8('exact-name', 180)).toBe('exact-name');
  });

  it('picks non-colliding file names without overwriting and respects byte budget', () => {
    const existing = new Set(['Report.pdf', 'Report (1).pdf']);
    expect(pickUniqueFileName('Report.pdf', name => existing.has(name))).toBe('Report (2).pdf');
    expect(pickUniqueFileName('Other.pdf', name => existing.has(name))).toBe('Other.pdf');

    const longName = `${'长文件名'.repeat(25)}.pdf`;
    const uniqueLong = pickUniqueFileName(
      longName,
      candidate => candidate === truncateFilenameUtf8(longName, 180),
    );
    expect(uniqueLong.endsWith(' (1).pdf')).toBe(true);
    expect(utf8ByteLength(uniqueLong)).toBeLessThanOrEqual(180);
  });
});
