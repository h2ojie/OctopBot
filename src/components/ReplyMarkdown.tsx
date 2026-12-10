import { useMemo, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import Markdown, { MarkdownIt, type ASTNode } from 'react-native-markdown-display';
import { CodeFence, InlineCode } from '@/components/MarkdownCode';
import { MarkdownTable } from '@/components/MarkdownTable';
import { SelectableText } from '@/platform/selectable-text';
import { useI18n } from '@/i18n/I18nProvider';
import { useTokens, typeScale } from '@/theme';
import { balanceStreamingMarkdown } from '@/utils/streaming-markdown';

const mdParser = MarkdownIt({ typographer: true, linkify: true });
type MdNode = ASTNode & { sourceInfo?: string };
type MdRules = Record<
  string,
  (
    node: MdNode,
    children: ReactNode[],
    parents: MdNode[],
    styles: Record<string, object>,
    inheritedStyles?: object,
  ) => ReactNode
>;

function containsLink(node: ASTNode): boolean {
  return node.type === 'link' || node.children.some(containsLink);
}

export function ReplyMarkdown({
  streaming,
  text,
  mdStyles,
  onLinkPress,
}: {
  streaming: boolean;
  text: string;
  mdStyles: Record<string, object>;
  onLinkPress: (url: string) => boolean;
}) {
  const tokens = useTokens();
  const { t: strings } = useI18n();
  const mdRules = useMemo<MdRules>(
    () => ({
      fence: node => {
        const language =
          typeof node.sourceInfo === 'string' && node.sourceInfo.length > 0
            ? node.sourceInfo.trim()
            : undefined;
        return (
          <CodeFence
            key={node.key}
            selectable={!streaming}
            code={node.content}
            language={language}
          />
        );
      },
      code_inline: (node, _children, _parent, _styles, inheritedStyles) => (
        <InlineCode key={node.key} text={node.content} inheritedStyle={inheritedStyles} />
      ),
      code_block: node => <CodeFence key={node.key} selectable={!streaming} code={node.content} />,
      textgroup: (node, children, _parent, styles) => (
        <SelectableText
          key={node.key}
          selectable={!streaming}
          containsLink={containsLink(node)}
          style={styles.textgroup}
        >
          {children}
        </SelectableText>
      ),
      table: (node, children, _parent, styles) => (
        <MarkdownTable key={node.key} style={styles._VIEW_SAFE_table}>
          {children}
        </MarkdownTable>
      ),
      // Remote images contact third-party hosts — refuse by default.
      image: node => (
        <Text key={node.key} style={{ color: tokens.textTertiary, ...typeScale.footnote }}>
          {strings.chat.imageBlocked}
        </Text>
      ),
    }),
    [streaming, strings.chat.imageBlocked, tokens.textTertiary],
  );

  return (
    <View testID="chat-reply-body">
      <Markdown style={mdStyles} rules={mdRules} onLinkPress={onLinkPress} markdownit={mdParser}>
        {streaming ? `${balanceStreamingMarkdown(text)} ▍` : text}
      </Markdown>
    </View>
  );
}
