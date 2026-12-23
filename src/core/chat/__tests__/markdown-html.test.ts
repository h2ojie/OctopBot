import { ExportContentError } from '../export-content';
import { renderReplyPdfHtml } from '../markdown-html';

describe('renderReplyPdfHtml', () => {
  it('renders self-contained A4 light HTML with CSP and stripped citations', () => {
    const html = renderReplyPdfHtml({
      markdown: [
        '# 随访总结',
        '',
        '0) Zero',
        '1) **重点**：复查肝功',
        '   - 嵌套列表',
        '',
        '> 引用内容',
        '',
        '| 项目 | 结果 | 单位 |',
        '| --- | --- | --- |',
        '| HBsAg | 阴性 | COI |',
        '',
        '```ts',
        'const ok = "<script>alert(1)</script>";',
        '```',
        '',
        '<!--octop-kb-citations:[{"kb_id":"kb1","kb_name":"SecretKB","doc_id":"doc1","filename":"internal.pdf"}]-->',
      ].join('\n'),
      title: '健康档案 <测试><!--octop-kb-citations:[{"doc_id":"secret"}]-->',
      generatedAtLabel: '2026/12/14 17:06',
      imagePlaceholder: '[图片已隐藏]',
      footerNote: '内容由 AI 生成',
      locale: 'zh-CN',
    });

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain('size: A4');
    expect(html).toContain('color-scheme: light');
    expect(html).toContain('健康档案 &lt;测试&gt;');
    expect(html).toContain('<h1>随访总结</h1>');
    expect(html).toContain('<table>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('内容由 AI 生成');
    expect(html).not.toContain('octop-kb-citations');
    expect(html).not.toContain('SecretKB');
    expect(html).not.toContain('internal.pdf');
    expect(html).not.toContain('secret');
  });

  it('preserves leading 4-space indented code blocks at the start of a reply', () => {
    const html = renderReplyPdfHtml({
      markdown: '    const indented = true;\n    return indented;',
      imagePlaceholder: '[Image]',
    });

    expect(html).toContain('<div class="code-block"><pre><code>const indented = true;');
  });

  it('escapes raw HTML, blocks images/SVG, and neutralizes dangerous links', () => {
    const html = renderReplyPdfHtml({
      markdown: [
        '<script>alert(1)</script>',
        '<svg onload="alert(1)"></svg>',
        '![chart](https://evil.test/pic.png)',
        '[click](javascript:alert(1))',
        '[file](file:///etc/passwd)',
        '[mail](mailto:test@example.com)',
        '[safe](https://example.org/docs?a=1&b=2)',
      ].join('\n\n'),
      imagePlaceholder: '[图片已隐藏]',
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('https://evil.test/pic.png');
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="file:');
    expect(html).not.toContain('href="mailto:');
    expect(html).toContain('<span class="image-placeholder">[图片已隐藏]</span>');
    expect(html).toContain('<span class="plain-link">mail</span>');
    expect(html).toContain(
      '<a href="https://example.org/docs?a=1&amp;b=2" rel="noopener noreferrer">safe</a>',
    );
  });

  it('converts wide tables (>6 columns) with rows into stacked cards and keeps header-only tables', () => {
    const withRows = renderReplyPdfHtml({
      markdown: [
        '| C1 | C2 | C3 | C4 | C5 | C6 | C7 |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        '| v1 | v2 | v3 | v4 | v5 | v6 | v7 |',
      ].join('\n'),
      imagePlaceholder: '[Image]',
    });

    expect(withRows).toContain('class="wide-table"');
    expect(withRows).toContain('class="wide-record"');
    expect(withRows).toContain('v7');
    expect(withRows).not.toContain('<table>');

    const headerOnly = renderReplyPdfHtml({
      markdown: [
        '| C1 | C2 | C3 | C4 | C5 | C6 | C7 |',
        '| --- | --- | --- | --- | --- | --- | --- |',
      ].join('\n'),
      imagePlaceholder: '[Image]',
    });

    expect(headerOnly).toContain('<table>');
    expect(headerOnly).toContain('C7');
    expect(headerOnly).not.toContain('class="wide-table"');
  });

  it('rejects empty, oversized markdown, and oversized wide-table HTML expansion', () => {
    expect(() => renderReplyPdfHtml({ markdown: '   ', imagePlaceholder: '[Image]' })).toThrow(
      new ExportContentError('empty'),
    );

    expect(() =>
      renderReplyPdfHtml({
        markdown: 'a'.repeat(201 * 1024),
        imagePlaceholder: '[Image]',
      }),
    ).toThrow(new ExportContentError('too-large'));

    // Wide table under 200 KB markdown whose repeated headers push HTML past 1 MiB.
    const longHeader = 'H'.repeat(800);
    const headerRow = `| ${Array(7).fill(longHeader).join(' | ')} |`;
    const sepRow = `| ${Array(7).fill('---').join(' | ')} |`;
    const dataRow = `| ${Array(7).fill('x').join(' | ')} |`;
    const wideMarkdown = [headerRow, sepRow, ...Array(190).fill(dataRow)].join('\n');
    expect(() =>
      renderReplyPdfHtml({ markdown: wideMarkdown, imagePlaceholder: '[Image]' }),
    ).toThrow(new ExportContentError('too-large'));

    // Ordinary markdown with repeated inline links (~7.7 KB input -> >1 MiB HTML)
    // must abort incrementally inside the token renderer.
    const linkParagraph = `${Array(260).fill('[x][r]').join(' ')}\n\n[r]: https://example.org/${'a'.repeat(4000)}`;
    expect(() =>
      renderReplyPdfHtml({ markdown: linkParagraph, imagePlaceholder: '[Image]' }),
    ).toThrow(new ExportContentError('too-large'));
  });
});
