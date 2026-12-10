import { Fragment, useMemo, type ReactNode } from 'react';
import { Text, View, type TextStyle } from 'react-native';
import type { ASTNode } from 'react-native-markdown-display';

import { CodeFence, InlineCode } from '@/components/MarkdownCode';
import { MarkdownTable } from '@/components/MarkdownTable';
import { ISOLATE_LINKED_PARAGRAPHS, SelectableText } from '@/platform/selectable-text';
import { useI18n } from '@/i18n/I18nProvider';
import { hasInlineLink, parseReplyMarkdown } from '@/utils/reply-markdown';
import { balanceStreamingMarkdown } from '@/utils/streaming-markdown';

export type ReplyMarkdownStyles = Record<string, TextStyle>;

export function ReplyMarkdown({
  streaming,
  text,
  mdStyles,
  onLinkPress,
}: {
  streaming: boolean;
  text: string;
  mdStyles: ReplyMarkdownStyles;
  onLinkPress: (url: string) => boolean;
}) {
  const { t: strings } = useI18n();
  const sections = useMemo(
    () =>
      parseReplyMarkdown(
        streaming ? `${balanceStreamingMarkdown(text)} ▍` : text,
        ISOLATE_LINKED_PARAGRAPHS,
      ),
    [streaming, text],
  );

  function renderInline(nodes: ASTNode[], continuation = ''): ReactNode {
    return nodes.map((node, index) => {
      switch (node.type) {
        case 'text':
          return node.content;
        case 'softbreak':
        case 'hardbreak':
          return '\n' + continuation;
        case 'code_inline':
          return (
            <InlineCode key={index} text={node.content} fontSize={mdStyles.code_inline?.fontSize} />
          );
        case 'image':
          // Remote images never load in replies.
          return (
            <Text key={index} style={mdStyles.image}>
              {strings.chat.imageBlocked}
            </Text>
          );
        case 'link':
          // Pressability also fires onPress after a long press unless a
          // long-press callback exists. Let the native view own selection.
          return (
            <Text
              key={index}
              accessibilityRole="link"
              style={mdStyles.link}
              onPress={() => onLinkPress(node.attributes.href)}
              onLongPress={() => undefined}
            >
              {renderInline(node.children, continuation)}
            </Text>
          );
        case 'inline':
          return <Fragment key={index}>{renderInline(node.children, continuation)}</Fragment>;
        default:
          return (
            <Text key={index} style={mdStyles[node.type]}>
              {renderInline(node.children, continuation)}
            </Text>
          );
      }
    });
  }

  function renderTableNode(node: ASTNode, index: number): ReactNode {
    const cell = node.type === 'th' || node.type === 'td';
    return (
      <View key={index} style={mdStyles[node.type]}>
        {cell ? (
          <SelectableText
            selectable={!streaming}
            containsLink={hasInlineLink(node)}
            style={[mdStyles.body, mdStyles[`${node.type}_text`]]}
          >
            {renderInline(node.children)}
          </SelectableText>
        ) : (
          node.children.map(renderTableNode)
        )}
      </View>
    );
  }

  function renderBlock(node: ASTNode & { sourceInfo?: string }): ReactNode {
    switch (node.type) {
      case 'fence':
      case 'code_block':
        return (
          <CodeFence
            selectable={!streaming}
            code={node.content}
            language={node.sourceInfo?.trim() || undefined}
          />
        );
      case 'table':
        return (
          <MarkdownTable style={mdStyles.table}>{node.children.map(renderTableNode)}</MarkdownTable>
        );
      case 'hr':
        return <View style={mdStyles.hr} />;
    }
  }

  return (
    <View testID="chat-reply-body">
      {sections.map((section, index) => {
        if (section.type === 'block') {
          return (
            <View
              key={index}
              style={[
                section.quoted && mdStyles.blockquote,
                { marginStart: section.listDepth * (mdStyles.body?.fontSize ?? 0) },
              ]}
            >
              {renderBlock(section.node)}
            </View>
          );
        }
        const first = section.lines[0];
        return (
          <SelectableText
            key={index}
            selectable={!streaming}
            containsLink={section.containsLink}
            style={[mdStyles.body, index > 0 && !first.compact && mdStyles.sectionGap]}
          >
            {section.lines.map((line, i) => (
              <Fragment key={i}>
                {i > 0 && '\n'}
                {i > 0 && !line.compact && <Text style={mdStyles.paragraphGap}>{'\n'}</Text>}
                <Text style={[line.quoted && mdStyles.blockquote_text, mdStyles[line.style]]}>
                  {line.prefix && <Text style={mdStyles.marker}>{line.prefix}</Text>}
                  {renderInline(line.inline, line.continuation)}
                </Text>
              </Fragment>
            ))}
          </SelectableText>
        );
      })}
    </View>
  );
}
