import {
  MarkdownIt,
  stringToTokens,
  tokensToAST,
  type ASTNode,
} from 'react-native-markdown-display';

const markdown = MarkdownIt({ typographer: true, linkify: true });

interface ProseLine {
  style: string;
  prefix: string;
  continuation: string;
  quoted: boolean;
  compact: boolean;
  inline: ASTNode[];
}

type ReplySection =
  | { type: 'prose'; lines: ProseLine[]; containsLink: boolean }
  | { type: 'block'; node: ASTNode; listDepth: number; quoted: boolean };

export function hasInlineLink(node: ASTNode): boolean {
  return node.type === 'link' || (node.type !== 'image' && node.children.some(hasInlineLink));
}

/** Keep MarkdownIt's paragraph and inline nodes, including the first paragraph of
 * each list item. The display library's default renderer unwraps that paragraph
 * and makes hard breaks and images into separate layout blocks. */
export function parseReplyMarkdown(
  source: string,
  isolateLinkedParagraphs = false,
): ReplySection[] {
  const sections: ReplySection[] = [];

  function addLine(line: ProseLine) {
    const linked = line.inline.some(hasInlineLink);
    const last = sections[sections.length - 1];
    if (last?.type === 'prose' && !(isolateLinkedParagraphs && (linked || last.containsLink))) {
      last.lines.push(line);
      last.containsLink ||= linked;
    } else {
      sections.push({ type: 'prose', lines: [line], containsLink: linked });
    }
  }

  // Only the first block in an item gets its marker. Subsequent paragraphs,
  // explicit line breaks and nested lists start at the item's content indent.
  function visit(
    nodes: ASTNode[],
    firstPrefix: string,
    continuation: string,
    listDepth: number,
    quoted: boolean,
    compactFirst: boolean,
  ) {
    nodes.forEach((node, index) => {
      const prefix = index === 0 ? firstPrefix : continuation;
      const compact = index === 0 ? compactFirst : false;
      if (node.type === 'bullet_list' || node.type === 'ordered_list') {
        const start = Number(node.attributes.start ?? 1);
        node.children.forEach((item, itemIndex) => {
          const marker =
            node.type === 'ordered_list' ? `${start + itemIndex}${item.markup} ` : '• ';
          const lead = (itemIndex === 0 ? prefix : continuation) + marker;
          const indent = continuation + ' '.repeat(marker.length);
          if (item.children.length) {
            visit(
              item.children,
              lead,
              indent,
              listDepth + 1,
              quoted,
              compact || itemIndex > 0 || listDepth > 0,
            );
          } else {
            addLine({
              style: 'paragraph',
              prefix: lead,
              continuation: indent,
              compact: true,
              quoted,
              inline: [],
            });
          }
        });
      } else if (node.type === 'blockquote') {
        visit(node.children, prefix + '│ ', continuation + '│ ', listDepth, true, compact);
      } else if (node.type === 'paragraph' || /^heading[1-6]$/.test(node.type)) {
        addLine({ style: node.type, prefix, continuation, quoted, compact, inline: node.children });
      } else {
        if (prefix !== continuation) {
          // An item can start with a fence or a table and have no prose at all.
          addLine({
            style: 'paragraph',
            prefix: prefix.trimEnd(),
            continuation,
            quoted,
            compact,
            inline: [],
          });
        }
        sections.push({ type: 'block', node, listDepth, quoted });
      }
    });
  }

  visit(tokensToAST(stringToTokens(source, markdown)), '', '', 0, false, false);
  return sections;
}
