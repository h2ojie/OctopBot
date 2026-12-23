import { act, type ReactElement } from 'react';
import { createRoot, type TestInstance, type TestNode } from 'test-renderer';
import { Alert, StyleSheet, type TextStyle } from 'react-native';
import { CODE_FONT } from '@/theme/code-font';
import { typeScale } from '@/theme/tokens';

import { ComposerOptionChip, ComposerOptionsRow } from '@/components/ComposerOptions';
import { ReplyMarkdown } from '@/components/ReplyMarkdown';
import { ChatScreenHeader } from '@/features/ChatScreenHeader';
import type { SessionGroup } from '@/core/chat/recent-sessions';
import { AppDrawer } from '@/components/AppDrawer';
import { copyText } from '@/platform/clipboard';
import { haptics } from '@/platform/haptics';
import { initialChatTurnState, reduceChatTurn } from '@/core/chat/turn-reducer';
import { ThreadOutbox } from '@/core/chat/thread-outbox';
import { ModelPickerSheet } from '@/features/ModelPickerSheet';
import type { ModelChoiceState } from '@/features/useModelChoice';
import { ChatInput } from '@/components/ChatInput';
import { composerDrafts } from '@/features/composer-drafts';
import { DrawerModules } from '@/components/DrawerModules';
import { UserPromptCard } from '@/components/UserPromptCard';
import { ThreadOutlineDrawer } from '@/components/ThreadOutlineDrawer';
import { QueuedDrafts } from '@/components/QueuedDrafts';
import { StreamWait } from '@/features/StreamWait';
import { STREAM_STALL_MS } from '@/core/chat/stream-stall';

jest.mock('@/theme', () => {
  const tokens = jest.requireActual<typeof import('@/theme/tokens')>('@/theme/tokens');
  return {
    ...tokens,
    useTokens: () => tokens.lightTokens,
    useTheme: () => ({ tokens: tokens.lightTokens, resolvedMode: 'light' }),
  };
});
jest.mock('@/i18n/I18nProvider', () => ({
  useI18n: () => ({
    t: jest.requireActual<typeof import('@/i18n/strings')>('@/i18n/strings').dictFor('en'),
  }),
}));
jest.mock('@/features/composer-drafts', () => ({
  composerDrafts: jest
    .requireActual<typeof import('@/core/drafts')>('@/core/drafts')
    .createDraftStore(),
}));
jest.mock('@/features/useVoiceInput', () => ({
  useVoiceInput: () => ({ supported: true, busy: false }),
}));
jest.mock('@/platform/font-metrics', () => ({ INPUT_TEXT_METRICS: {} }));
jest.mock('@/platform/system-chrome', () => ({ SYSTEM_CHROME: false }));
jest.mock('@/platform/haptics', () => ({
  haptics: { impact: jest.fn(), selection: jest.fn(), notify: jest.fn() },
}));
jest.mock('@/components/BottomSheet', () => ({ BottomSheet: 'Sheet' }));
jest.mock('@/components/List', () => ({ ListRow: 'Row', ListGroup: 'Group' }));
jest.mock('@/components/SearchField', () => ({ SearchField: 'Search' }));
jest.mock('@/components/SegmentedControl', () => ({ SegmentedControl: 'Segments' }));
jest.mock('@/platform/attach-button', () => ({ AttachButton: 'AttachButton' }));
jest.mock('@/platform/selectable-text', () => jest.requireActual('@/platform/selectable-text.tsx'));
jest.mock('@/platform/screen-header', () => jest.requireActual('@/platform/screen-header.tsx'));
jest.mock('@/platform/keyboard', () => ({ dismissKeyboard: jest.fn() }));
jest.mock('@/components/OverflowMenu', () => ({ OverflowMenu: 'Menu' }));
const mockReload = jest.fn();
const mockOpenConversation = jest.fn();
const mockPinThread = jest.fn();
const mockRenameThread = jest.fn();
const mockDeleteThread = jest.fn();
let mockGroups: SessionGroup[] = [];
jest.mock('@/features/app-shell', () => ({
  useAppShell: () => ({
    reload: mockReload,
    openConversation: mockOpenConversation,
    pinThread: mockPinThread,
    renameThread: mockRenameThread,
    deleteThread: mockDeleteThread,
    drawerGroups: mockGroups,
  }),
}));
jest.mock('@/components/icons', () => ({
  IconHamburger: 'Icon',
  IconMic: 'Icon',
  LogoHeader: 'Logo',
  MenuTokens: 'Icon',
}));
jest.mock('expo-router', () => ({ usePathname: () => '/' }));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: () => void) => fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: 'GestureDetector',
  usePanGesture: (config: object) => config,
  GestureHandlerRootView: 'GestureRoot',
}));
jest.mock('@/features/notifications-context', () => ({
  useNotifications: () => ({ liveUnread: false }),
}));
jest.mock('@/components/AgentAvatar', () => ({ AgentAvatar: 'Avatar' }));
jest.mock('@/components/Collapsible', () => ({ Collapsible: 'Group' }));
jest.mock('@/components/DrawerThreadRow', () => ({ DrawerThreadRow: 'Row' }));
jest.mock('@/components/ListStates', () => ({ EmptyState: 'Empty' }));
jest.mock('@/components/TypingDots', () => ({ TypingDots: 'Dots' }));
jest.mock('@/components/PressableHighlight', () => ({ PressableHighlight: 'Pressable' }));
jest.mock('@/platform/action-sheet', () => ({ ActionSheet: 'ActionSheet' }));
jest.mock('@/platform/text-prompt', () => ({ TextPrompt: 'Prompt' }));
jest.mock('@/platform/clipboard', () => ({ copyText: jest.fn() }));
jest.mock('@/components/IconButton', () => ({ IconButton: 'Button' }));
jest.mock('react-native-fit-image', () => 'Image');
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Svg: 'Svg',
  Path: 'Path',
  Rect: 'Rect',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Stop: 'Stop',
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  useReducedMotion: () => true,
  useAnimatedStyle: () => ({}),
  useSharedValue: (initial: number) => {
    let current = initial;
    return {
      get: () => current,
      set: jest.fn((next: number) => {
        current = next;
      }),
    };
  },
  withTiming: (v: number) => v,
  FadeIn: { duration: () => ({ easing: () => undefined }) },
}));
jest.mock('@/platform/remote-image', () => ({ RemoteImage: 'Image' }));
jest.mock('@/components/PressableScale', () => ({ PressableScale: 'Pressable' }));
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Platform: { select: (values: { android?: object }) => values.android },
  Modal: 'Modal',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  Pressable: 'Pressable',
  StyleSheet: {
    create: (styles: object) => styles,
    flatten: (styles: object) =>
      Array.isArray(styles) ? (Object.assign({}, ...styles) as object) : styles,
    hairlineWidth: 1,
  },
  useWindowDimensions: () => ({ height: 700, width: 360, fontScale: 1 }),
}));
jest.mock('lucide-react-native', () => ({
  Maximize2: 'Icon',
  WrapText: 'Icon',
  ListPlus: 'Icon',
  Pin: 'Icon',
  MessageSquarePlus: 'Icon',
  Paperclip: 'Icon',
  Check: 'Icon',
  Copy: 'Icon',
  Blocks: 'Icon',
  BookOpen: 'Icon',
  Settings: 'Icon',
  ChevronDown: 'Icon',
  ChevronUp: 'Icon',
  Clock: 'Icon',
  MessageSquare: 'Icon',
  Users: 'Icon',
  UserRound: 'Icon',
  CornerDownLeft: 'Icon',
  Pencil: 'Icon',
  ListTree: 'Icon',
  ArrowDown: 'Icon',
  ArrowUp: 'Icon',
  X: 'Icon',
}));

async function render(element: ReactElement) {
  const root = createRoot();
  await act(() => root.render(element));
  return {
    container: root.container,
    nodes: (id: string) => root.container.queryAll(node => node.props.testID === id),
    update: (next: ReactElement) => act(() => root.render(next)),
    close: () => act(() => root.unmount()),
  };
}
async function press(node: TestInstance) {
  const callback: unknown = node.props.onPress;
  if (typeof callback !== 'function') throw new Error('Missing press handler');
  await act(async () => {
    callback();
    await Promise.resolve();
  });
}

it('gives each drawer control its own destination, selection and unread label', async () => {
  const navigate = jest.fn();
  const ui = await render(<DrawerModules active="experts" unread onNavigate={navigate} />);
  for (const name of ['chat', 'experts', 'automation', 'me']) {
    const button = ui.nodes(`tab-${name}`)[0];
    expect(button.props.accessibilityState).toEqual({ selected: name === 'experts' });
    await press(button);
    expect(navigate).toHaveBeenLastCalledWith(name);
  }
  expect(ui.nodes('tab-chat')[0].props.accessibilityLabel).toMatch(/unread/i);
  await ui.close();
});

it('renders user prompt text and tappable thumbnails directly in a right-aligned bubble', async () => {
  const image = { uri: 'file:fixture.png', label: 'Attachment' };
  const open = jest.fn();
  const ui = await render(
    <UserPromptCard
      text="Prompt"
      images={[image]}
      attachmentNames={[]}
      textScale={1}
      onEdit={jest.fn()}
      onImage={open}
    />,
  );
  const bubble = ui.nodes('chat-user-bubble')[0];
  expect(StyleSheet.flatten(bubble.props.style)).toMatchObject({ alignSelf: 'flex-end' });
  expect(visibleText(bubble)).toBe('Prompt');
  expect(ui.nodes('chat-bubble-image-0')).toHaveLength(1);
  await press(ui.nodes('chat-bubble-image-0')[0]);
  expect(open).toHaveBeenCalledWith(image);
  await ui.close();
});

it('highlights chat at the root and rejects drawer swipes while keeping taps and accessibility activation', async () => {
  const navigate = jest.fn();
  const noop = () => undefined;
  const ui = await render(
    <AppDrawer
      visible
      onClose={noop}
      onDismissed={noop}
      activeChat={null}
      groups={[]}
      onNavigate={navigate}
      onGroupPress={noop}
      onThreadPress={noop}
      onThreadPin={noop}
      onThreadRename={noop}
      onThreadDelete={noop}
    />,
  );
  for (const name of ['chat', 'experts', 'automation', 'me']) {
    const node = ui.nodes(`tab-${name}`)[0];
    expect(node.props.accessibilityState).toEqual({ selected: name === 'chat' });
    const begin: unknown = node.props.onPressIn;
    const end: unknown = node.props.onPress;
    if (typeof begin !== 'function' || typeof end !== 'function')
      throw new Error('Missing touch handlers');
    const event = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
    navigate.mockClear();
    await act(() => {
      begin(event(40, 40));
      end(event(31, 32));
    });
    expect(navigate).not.toHaveBeenCalled();
    await act(() => {
      begin(event(40, 40));
      end(event(34, 32));
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(name);
    await press(node);
    expect(navigate).toHaveBeenCalledTimes(2);
  }
  await ui.close();
});

it('shows attachments, date+time, copy and edit below the full selectable user bubble', async () => {
  const text = 'A long prompt with enough words to truncate. '.repeat(16) + '\nFinal paragraph.';
  const sentAt = new Date(2026, 4, 14, 11, 27).getTime();
  const now = new Date(2026, 11, 23, 16, 55).getTime();
  const edit = jest.fn();
  const prompt = (body = text) => (
    <UserPromptCard
      text={body}
      textScale={1}
      at={sentAt}
      now={now}
      images={[{ uri: 'file:photo.png', label: 'photo.png' }]}
      attachmentNames={['notes.pdf']}
      onEdit={edit}
      onImage={jest.fn()}
    />
  );
  const ui = await render(prompt());
  expect(visibleText(ui.nodes('chat-bubble-attachments')[0])).toContain('notes.pdf');
  expect(visibleText(ui.nodes('chat-user-time')[0])).toBe('05-14 11:27');
  expect(
    ui.nodes('chat-user-bubble')[0].queryAll(node => node.props.selectable === true),
  ).toHaveLength(1);
  const copied = jest.mocked(copyText);
  const feedback = jest.mocked(haptics.selection);
  feedback.mockClear();
  copied.mockResolvedValueOnce(false);
  await press(ui.nodes('chat-prompt-copy')[0]);
  expect(feedback).not.toHaveBeenCalled();
  copied.mockResolvedValueOnce(true);
  await press(ui.nodes('chat-prompt-copy')[0]);
  expect(copied).toHaveBeenLastCalledWith(text);
  expect(feedback).toHaveBeenCalledTimes(1);
  expect(ui.nodes('chat-prompt-copy')[0].props.label).toBe('Copied');
  await press(ui.nodes('chat-prompt-edit')[0]);
  expect(edit).toHaveBeenCalledWith(text);
  await ui.update(prompt('   '));
  expect(ui.nodes('chat-prompt-copy')).toHaveLength(0);
  expect(ui.nodes('chat-prompt-edit')).toHaveLength(0);
  expect(visibleText(ui.nodes('chat-user-time')[0])).toBe('05-14 11:27');
  await ui.close();
});

it('opens each local prompt only when it leaves the outbox and stays folded after a drag during streaming', () => {
  let state = reduceChatTurn(initialChatTurnState(), {
    type: 'historyLoaded',
    threadId: 't',
    turns: [{ kind: 'user', id: 'history', text: 'older' }],
  });
  const box = new ThreadOutbox(action => {
    state = reduceChatTurn(state, action);
  });
  box.bind('t');
  box.enqueue('from home');
  box.drain(false, () => true);
  expect(state.expandedPrompt).toBeNull();
  const idle = { type: 'turn_status', active: false, thread_id: 't' } as const;
  box.connection('open');
  box.frame(idle);
  box.drain(false, () => true);
  const first = state.turns.at(-1)?.id;
  expect(state.expandedPrompt).toBe(first);
  box.enqueue('from thread', [{ type: 'image', workspace_path: 'photo.png' }]);
  box.drain(false, () => true);
  expect(state.expandedPrompt).toBe(first);
  state = reduceChatTurn(state, { type: 'collapsePrompt' });
  state = reduceChatTurn(state, { type: 'flushTokens', delta: 'answer' });
  expect(state.expandedPrompt).toBeNull();
  box.frame({ type: 'turn.ended', thread_id: 't', turn_id: 'one', failed: null });
  box.drain(false, () => false);
  expect(state.expandedPrompt).toBeNull();
  box.retry();
  box.drain(false, () => true);
  expect(state.expandedPrompt).toBe(state.turns.at(-1)?.id);
  expect(state.expandedPrompt).not.toBe(first);
});

it('folds the queue and targets steer, edit and delete by stable draft id', async () => {
  const action = jest.fn();
  const ui = await render(
    <QueuedDrafts
      items={[{ id: 'q-4', text: 'next' }]}
      title="Queued"
      steerLabel="Steer"
      editLabel="Edit"
      cancelLabel="Delete"
      canSteer
      onSteer={action}
      onEdit={action}
      onCancel={action}
    />,
  );
  for (const verb of ['steer', 'edit', 'cancel']) await press(ui.nodes(`chat-queued-0-${verb}`)[0]);
  expect(action.mock.calls).toEqual([['q-4'], ['q-4'], ['q-4']]);
  await press(ui.nodes('queue-toggle')[0]);
  expect(ui.nodes('chat-queued-0')).toHaveLength(0);
  await ui.close();
});

it('shows the waiting hint after a quiet interval and clears it on the next token', async () => {
  jest.useFakeTimers();
  try {
    const lastActivity = { current: Date.now() };
    const ui = await render(<StreamWait lastActivity={lastActivity} />);
    expect(ui.nodes('chat-stream-wait')).toHaveLength(0);
    await act(() => {
      jest.advanceTimersByTime(STREAM_STALL_MS);
    });
    expect(ui.nodes('chat-stream-wait')).toHaveLength(1);
    lastActivity.current = Date.now();
    await act(() => {
      jest.advanceTimersByTime(STREAM_STALL_MS / 3);
    });
    expect(ui.nodes('chat-stream-wait')).toHaveLength(0);
    await ui.update(<StreamWait lastActivity={lastActivity} status="Running execute…" />);
    await act(() => {
      jest.advanceTimersByTime(STREAM_STALL_MS);
    });
    expect(ui.nodes('chat-stream-wait')[0].props.children).toBe('Running execute…');
    await ui.close();
  } finally {
    jest.useRealTimers();
  }
});

it('lets a streaming composer stop and queue independently, retaining the draft when the queue is full', async () => {
  const send = jest.fn(() => false);
  const stop = jest.fn();
  const composer = (draftKey?: string) => (
    <ChatInput draftKey={draftKey} onSend={send} onStop={stop} streaming />
  );
  const ui = await render(composer());
  const change: unknown = ui.nodes('composer-input')[0].props.onChangeText;
  if (typeof change !== 'function') throw new Error('Missing text handler');
  await act(() => {
    change('next message');
  });
  await ui.update(composer('this-thread'));
  expect(composerDrafts.get('this-thread')).toBe('next message');
  composerDrafts.set('other-thread', 'separate draft');
  await press(ui.nodes('composer-stop')[0]);
  expect(stop).toHaveBeenCalledTimes(1);
  await press(ui.nodes('composer-send')[0]);
  expect(ui.nodes('composer-input')[0].props.value).toBe('next message');
  send.mockReturnValue(true);
  await press(ui.nodes('composer-send')[0]);
  expect(send).toHaveBeenLastCalledWith('next message', undefined);
  expect(ui.nodes('composer-input')[0].props.value).toBe('');
  expect(composerDrafts.get('this-thread')).toBe('');
  expect(composerDrafts.get('other-thread')).toBe('separate draft');
  await ui.close();
});

it('highlights the selected model and effort and searches across provider groups', async () => {
  const state: ModelChoiceState = {
    available: true,
    catalog: [
      {
        provider_name: 'First',
        model: 'a',
        reasoning_config: {
          supported: true,
          toggle: true,
          default_mode: 'auto',
          efforts: ['low', 'high'],
          adapter: 'level',
        },
      },
      { provider_name: 'Second', model: 'b' },
    ],
    choice: { model: 'First/a', reasoningMode: 'enabled', reasoningEffort: 'high' },
    turnFields: {},
    selectModel: jest.fn(),
    selectEffort: jest.fn(),
    selectMode: jest.fn(),
  };
  const close = jest.fn();
  const ui = await render(<ModelPickerSheet visible state={state} onClose={close} />);
  expect(ui.nodes('model-option-First/a')[0].props.selected).toBe(true);
  expect(ui.nodes('reasoning-effort-high')[0].props.selected).toBe(true);
  await press(ui.nodes('reasoning-effort-low')[0]);
  expect(state.selectEffort).toHaveBeenCalledWith('low');
  const query: unknown = ui.nodes('model-search')[0].props.onChangeText;
  if (typeof query !== 'function') throw new Error('Missing model search handler');
  await act(() => {
    query('second');
  });
  expect(ui.nodes('model-option-First/a')).toHaveLength(0);
  await press(ui.nodes('model-option-Second/b')[0]);
  expect(state.selectModel).toHaveBeenCalledWith('Second/b');
  expect(close).toHaveBeenCalledTimes(1);
  await ui.close();
});

it('keeps fixed actions outside the horizontal chip strip and the field above them', async () => {
  const name = 'Long model name '.repeat(12) + '· high';
  const ui = await render(
    <ChatInput
      initialText="next"
      streaming
      onPickImages={jest.fn()}
      options={
        <ComposerOptionsRow>
          {[name, 'Plan', 'Knowledge'].map(label => (
            <ComposerOptionChip
              key={label}
              icon={null}
              label={label}
              accessibilityLabel={label}
              onPress={jest.fn()}
            />
          ))}
        </ComposerOptionsRow>
      }
    />,
  );
  const bar = ui.nodes('composer-toolbar')[0];
  expect(bar.queryAll(node => node.type === 'TextInput')).toHaveLength(0);
  expect(
    bar
      .queryAll(
        node =>
          node.type === 'AttachButton' ||
          ['composer-options', 'composer-stop', 'composer-send'].includes(
            String(node.props.testID),
          ),
      )
      .map(node => node.props.testID ?? node.type),
  ).toEqual(['AttachButton', 'composer-options', 'composer-stop', 'composer-send']);
  const strip = ui.nodes('composer-options')[0];
  expect(strip.props).toMatchObject({ horizontal: true, keyboardShouldPersistTaps: 'handled' });
  expect(strip.queryAll(node => node.type === 'Text').map(node => node.children[0])).toEqual([
    name,
    'Plan',
    'Knowledge',
  ]);
  expect(ui.nodes('composer-send')[0].props.label).toBe('Add to send queue');
  await ui.close();
});

function visibleText(node: TestNode): string {
  return typeof node === 'string' ? node : node.children.map(visibleText).join('');
}

it('renders the first and last paragraphs when history replaces a partial streamed answer', async () => {
  const renderReply = (text: string, streaming: boolean) => (
    <ReplyMarkdown mdStyles={{}} streaming={streaming} text={text} onLinkPress={() => false} />
  );
  const middle = '正文段落。\n\n**2. 第二节**\n\n下文。';
  const full = '开头一。\n\n开头二。\n\n**1. 第一节**\n\n' + middle + '\n\n结尾一。\n\n结尾二。';
  const ui = await render(renderReply(middle, true));
  await ui.update(renderReply(middle, false));
  await ui.update(renderReply(full, false));
  expect(visibleText(ui.nodes('chat-reply-body')[0])).toBe(full.replaceAll('**', ''));
  await ui.close();
});

it('keeps headings, formatted paragraphs, mixed nested lists and quotes in one Android text host', async () => {
  const link = jest.fn(() => false);
  const styles = {
    heading1: typeScale.title2,
    strong: { fontWeight: '600' },
    em: { fontStyle: 'italic' },
    s: { textDecorationLine: 'line-through' },
    link: { textDecorationLine: 'underline' },
    code_inline: typeScale.title3,
  } satisfies Record<string, TextStyle>;
  const text = [
    '# 标题',
    '',
    '第一段 **粗体**、*斜体*、~~删除~~、`code` 和 [链接](https://example.org)。',
    '',
    '第二段',
    '',
    '3. 有序',
    '   - 嵌套',
    '     续行  ',
    '     硬换行',
    '4. 下一项',
    '',
    '> 引用',
    '',
    '###### 末尾',
  ].join('\n');
  const reply = (streaming: boolean) => (
    <ReplyMarkdown mdStyles={styles} streaming={streaming} text={text} onLinkPress={link} />
  );
  const ui = await render(reply(true));
  const body = () => ui.nodes('chat-reply-body')[0];
  expect(body().queryAll(node => node.props.selectable === true)).toHaveLength(0);
  expect(body().queryAll(node => node.props.selectable === false)).toHaveLength(1);
  expect(visibleText(body())).toMatch(/▍$/);

  await ui.update(reply(false));
  const roots = body().queryAll(node => node.props.selectable === true);
  expect(roots).toHaveLength(1);
  const [root] = roots;
  expect(root.type).toBe('Text');
  expect(root.queryAll(node => node.type !== 'Text')).toHaveLength(0);
  expect(visibleText(root)).toBe(
    [
      '标题',
      '',
      '第一段 粗体、斜体、删除、code 和 链接。',
      '',
      '第二段',
      '',
      '3. 有序',
      '   • 嵌套',
      '     续行',
      '     硬换行',
      '4. 下一项',
      '',
      '│ 引用',
      '',
      '末尾',
    ].join('\n'),
  );
  const span = (label: string) => root.queryAll(node => node.children[0] === label)[0];
  expect(StyleSheet.flatten(span('标题').props.style)).toMatchObject(styles.heading1);
  expect(span('粗体').props.style).toMatchObject(styles.strong);
  expect(span('斜体').props.style).toMatchObject(styles.em);
  expect(span('删除').props.style).toMatchObject(styles.s);
  expect(StyleSheet.flatten(span('code').props.style)).toMatchObject({
    fontFamily: CODE_FONT,
    fontSize: styles.code_inline.fontSize,
  });
  expect(span('链接').props.style).toMatchObject(styles.link);
  expect(span('链接').props.onLongPress).toEqual(expect.any(Function));
  await act(() => span('链接').props.onLongPress());
  expect(link).not.toHaveBeenCalled();
  await press(span('链接'));
  expect(link).toHaveBeenCalledTimes(1);
  expect(link).toHaveBeenCalledWith('https://example.org');
  await ui.close();
});

it('splits native selection at a fence, a scrollable table and a rule, keeping cell links actionable', async () => {
  const link = jest.fn(() => false);
  const text = [
    'Above',
    '',
    '~~~ts',
    'const x = 1;',
    '~~~',
    '',
    'Between',
    '',
    '| Header |',
    '| --- |',
    '| [Cell](https://example.org) |',
    '',
    'Below',
    '',
    '---',
    '',
    'End',
  ].join('\n');
  const reply = (streaming: boolean) => (
    <ReplyMarkdown
      mdStyles={{ tr: { flexDirection: 'row' } }}
      streaming={streaming}
      text={text}
      onLinkPress={link}
    />
  );
  const ui = await render(reply(true));
  const body = () => ui.nodes('chat-reply-body')[0];
  expect(body().queryAll(node => node.props.selectable === true)).toHaveLength(0);
  await ui.update(reply(false));
  expect(
    body().queryAll(node => node.props.onLongPress && node.props.accessibilityRole !== 'link'),
  ).toHaveLength(0);
  const topLevel = body().children.filter(
    (child): child is TestInstance => typeof child !== 'string',
  );
  expect(topLevel.map(node => (node.type === 'Text' ? visibleText(node) : node.type))).toEqual([
    'Above',
    'View',
    'Between',
    'View',
    'Below',
    'View',
    'End',
  ]);
  const fence = topLevel[1];
  expect(visibleText(fence)).toContain('const x = 1;');
  expect(fence.queryAll(node => node.props.testID === 'code-expand')).toHaveLength(1);
  jest.mocked(copyText).mockResolvedValue(true);
  await press(fence.queryAll(node => node.props.testID === 'code-copy')[0]);
  expect(copyText).toHaveBeenLastCalledWith('const x = 1;');
  const table = topLevel[3];
  const scroll = table.queryAll(node => node.type === 'ScrollView' && node.props.horizontal)[0];
  expect(scroll.props.scrollEnabled).toBe(false);
  await act(() => {
    scroll.props.onLayout({ nativeEvent: { layout: { width: 200 } } });
    scroll.props.onContentSizeChange(350);
  });
  expect(scroll.props.scrollEnabled).toBe(true);
  expect(scroll.props.showsHorizontalScrollIndicator).toBe(true);
  expect(table.queryAll(node => node.props.selectable === true).map(visibleText)).toEqual([
    'Header',
    'Cell',
  ]);
  await press(table.queryAll(node => node.props.accessibilityRole === 'link')[0]);
  expect(link).toHaveBeenCalledWith('https://example.org');
  await ui.close();
});

it('uses one iOS read-only input for consecutive prose and isolates only the tappable paragraph', async () => {
  const ios = jest.requireActual<typeof import('@/platform/selectable-text.ios')>(
    '@/platform/selectable-text.ios',
  );
  const ui = await render(<ios.SelectableText testID="prompt" text="Prompt" />);
  expect(ui.nodes('prompt')[0].props).toMatchObject({ value: 'Prompt', editable: false });
  const host = jest.requireMock<{
    ISOLATE_LINKED_PARAGRAPHS: boolean;
    SelectableText: typeof ios.SelectableText;
  }>('@/platform/selectable-text');
  const policy = jest.replaceProperty(
    host,
    'ISOLATE_LINKED_PARAGRAPHS',
    ios.ISOLATE_LINKED_PARAGRAPHS,
  );
  const component = jest.spyOn(host, 'SelectableText').mockImplementation(ios.SelectableText);
  const link = jest.fn(() => false);
  const reply = (streaming: boolean) => (
    <ReplyMarkdown
      streaming={streaming}
      mdStyles={{}}
      onLinkPress={link}
      text={'# Title\n\nParagraph\n\n[Link](https://example.org)\n\n> Quote\n\n- Item'}
    />
  );
  try {
    await ui.update(reply(true));
    const body = () => ui.nodes('chat-reply-body')[0];
    expect(
      body().queryAll(node => node.type === 'TextInput' || node.props.selectable === true),
    ).toHaveLength(0);
    await ui.update(reply(false));
    const inputs = body().queryAll(node => node.type === 'TextInput');
    expect(inputs.map(visibleText)).toEqual(['Title\n\nParagraph', '│ Quote\n\n• Item']);
    for (const input of inputs) {
      expect(input.props).toMatchObject({
        editable: false,
        multiline: true,
        scrollEnabled: false,
        dataDetectorTypes: 'none',
      });
    }
    const linked = body().queryAll(node => node.props.selectable === true);
    expect(linked.map(visibleText)).toEqual(['Link']);
    await press(linked[0].queryAll(node => node.props.accessibilityRole === 'link')[0]);
    expect(link).toHaveBeenCalledWith('https://example.org');
  } finally {
    await ui.close();
    component.mockRestore();
    policy.restore();
  }
});

it('opens cached sessions from the title, stays in the current thread and switches across experts', async () => {
  mockReload.mockClear();
  mockOpenConversation.mockClear();
  const row = {
    threadId: 'one',
    title: '',
    pinned: true,
    lastActive: null,
    unreadCount: 2,
    activity: 'needsAnswer' as const,
  };
  mockGroups = [
    { agentId: 'a', name: 'First', items: [row] },
    {
      agentId: 'b',
      name: 'Second',
      items: [{ ...row, title: 'Second thread', activity: 'replying' }],
    },
  ];
  const ui = await render(
    <ChatScreenHeader title="First" subtitle="Online" status="open" agentId="a" threadId="one" />,
  );
  const title = () => ui.nodes('header-recent-sessions')[0];
  await press(title());
  expect(mockReload).toHaveBeenCalledTimes(1);
  expect(ui.nodes('recent-load-more')).toHaveLength(0);
  expect(visibleText(ui.nodes('recent-count')[0])).toBe('2');
  const current = ui.nodes('recent-session-a-one')[0];
  expect(current.props.accessibilityState).toEqual({ selected: true });
  expect(current.props.accessibilityLabel).toMatch(
    /New chat.*First.*Pinned.*Needs your answer.*2 unread/,
  );
  expect(ui.nodes('recent-session-b-one')[0].props.accessibilityState).toEqual({ selected: false });
  await press(current);
  expect(ui.nodes('recent-sessions-sheet')).toHaveLength(0);
  expect(mockOpenConversation).not.toHaveBeenCalled();
  await press(title());
  await press(ui.nodes('recent-session-b-one')[0]);
  expect(mockOpenConversation).toHaveBeenCalledWith('b', 'one', 'Second thread');
  expect(ui.nodes('recent-sessions-sheet')).toHaveLength(0);
  await ui.close();
});

it('appends twenty recent sessions per tap and resets the window on reopen', async () => {
  const total = 63;
  mockGroups = [
    {
      agentId: 'a',
      name: 'First',
      items: Array.from({ length: total }, (_, i) => ({
        threadId: String(i),
        title: String(i),
        pinned: false,
        lastActive: i,
        unreadCount: 0,
        activity: 'idle',
      })),
    },
  ];
  const ui = await render(<ChatScreenHeader title="First" />);
  const checkPage = (shown: number) => {
    const rows = ui.container.queryAll(node =>
      String(node.props.testID).startsWith('recent-session-'),
    );
    expect(rows.map(row => row.props.testID)).toEqual(
      Array.from({ length: shown }, (_, i) => `recent-session-a-${total - 1 - i}`),
    );
    expect(visibleText(ui.nodes('recent-count')[0])).toBe(
      shown < total ? `${shown} / ${total}` : String(total),
    );
    expect(ui.nodes('recent-load-more')).toHaveLength(shown < total ? 1 : 0);
  };
  await press(ui.nodes('header-recent-sessions')[0]);
  checkPage(20);
  expect(ui.nodes('recent-load-more')[0].props).toMatchObject({
    accessibilityRole: 'button',
    accessibilityLabel: 'Load more',
  });
  for (const shown of [40, 60, total]) {
    await press(ui.nodes('recent-load-more')[0]);
    checkPage(shown);
  }
  await press(ui.nodes('recent-close')[0]);
  await press(ui.nodes('header-recent-sessions')[0]);
  checkPage(20);
  await ui.close();
});

it('recognizes a downward title pull and dismisses an empty panel by scrim, close, upward flick or back', async () => {
  mockGroups = [];
  const ui = await render(<ChatScreenHeader title="Expert" />);
  const gestureNodes = () => ui.container.queryAll(node => node.type === 'GestureDetector');
  const titleGesture = gestureNodes()[0].props.gesture as {
    activeOffsetY: number;
    failOffsetX: [number, number];
    onActivate: () => void;
  };
  expect(titleGesture.activeOffsetY).toBe(24);
  expect(titleGesture.failOffsetX).toEqual([-20, 20]);
  expect(ui.nodes('recent-sessions-sheet')).toHaveLength(0);
  for (const action of ['recent-scrim', 'recent-close', 'swipe', 'back']) {
    await act(() => titleGesture.onActivate());
    const panel = ui.nodes('recent-sessions-sheet')[0];
    expect(ui.nodes('recent-load-more')).toHaveLength(0);
    expect(
      panel.queryAll(node =>
        node.children.includes('Start a conversation and it will appear here.'),
      ),
    ).toHaveLength(1);
    if (action === 'back') {
      const back: unknown = ui.container.queryAll(node => node.type === 'Modal')[0].props
        .onRequestClose;
      if (typeof back !== 'function') throw new Error('Missing back handler');
      await act(() => {
        back();
      });
    } else if (action === 'swipe') {
      const drag = gestureNodes()[1].props.gesture as {
        onDeactivate: (event: {
          translationY: number;
          velocityY: number;
          canceled: boolean;
        }) => void;
      };
      await act(() => drag.onDeactivate({ translationY: -20, velocityY: -800, canceled: false }));
    } else await press(ui.nodes(action)[0]);
    expect(ui.nodes('recent-sessions-sheet')).toHaveLength(0);
  }
  await ui.close();
});

it('supports long-press pin, rename and delete from the recent sessions sheet', async () => {
  mockPinThread.mockClear();
  mockRenameThread.mockClear();
  mockDeleteThread.mockClear();
  const alertMock = jest.mocked(Alert.alert);
  alertMock.mockClear();
  const thread = {
    threadId: 'one',
    title: 'Sync X Likes',
    pinned: false,
    lastActive: 1000,
    unreadCount: 0,
    activity: 'idle' as const,
  };
  const group = { agentId: 'a', name: 'Helper', items: [thread] };
  mockGroups = [group];

  const ui = await render(<ChatScreenHeader title="Helper" agentId="a" threadId="one" />);
  await press(ui.nodes('header-recent-sessions')[0]);
  const row = ui.nodes('recent-session-a-one')[0];
  expect(row.props.delayLongPress).toBe(350);

  const openActions = async () => {
    const onLongPress: unknown = row.props.onLongPress;
    if (typeof onLongPress !== 'function') throw new Error('Missing long press handler');
    await act(() => {
      onLongPress();
    });
    return ui.nodes('recent-actions')[0];
  };

  type SheetItem = { label: string; destructive?: boolean; testID?: string; onPress: () => void };

  // Pin
  let sheet = await openActions();
  expect(sheet.props.visible).toBe(true);
  expect(sheet.props.title).toBe('Sync X Likes');
  let items = sheet.props.items as SheetItem[];
  expect(items.map(i => i.testID)).toEqual([
    'recent-action-pin',
    'recent-action-rename',
    'recent-action-delete',
  ]);
  expect(items[2].destructive).toBe(true);
  await act(() => {
    items[0].onPress();
    (sheet.props.onClose as () => void)();
    (sheet.props.onDismissed as () => void)();
  });
  expect(mockPinThread).toHaveBeenCalledWith(group, thread);

  // Rename
  sheet = await openActions();
  items = sheet.props.items as SheetItem[];
  await act(() => {
    items[1].onPress();
    (sheet.props.onClose as () => void)();
    (sheet.props.onDismissed as () => void)();
  });
  const renamePrompt = ui.nodes('recent-rename')[0];
  expect(renamePrompt.props.visible).toBe(true);
  expect(renamePrompt.props.defaultValue).toBe('Sync X Likes');
  await act(() => {
    (renamePrompt.props.onSubmit as (next: string) => void)('Renamed Session');
    (renamePrompt.props.onClose as () => void)();
  });
  expect(mockRenameThread).toHaveBeenCalledWith(group, thread, 'Renamed Session');

  // Delete with confirmation
  sheet = await openActions();
  items = sheet.props.items as SheetItem[];
  await act(() => {
    items[2].onPress();
    (sheet.props.onClose as () => void)();
    (sheet.props.onDismissed as () => void)();
  });
  expect(alertMock).toHaveBeenCalledTimes(1);
  const buttons = alertMock.mock.calls[0][2] as { style?: string; onPress?: () => void }[];
  const destructive = buttons.find(b => b.style === 'destructive');
  expect(destructive).toBeDefined();
  await act(() => {
    destructive?.onPress?.();
  });
  expect(mockDeleteThread).toHaveBeenCalledWith(group, thread);
  await ui.close();
});

it('renders the session outline timeline, jumps to selected prompts, and dismisses on scrim or rightward swipe', async () => {
  const onClose = jest.fn();
  const onDismissed = jest.fn();
  const onSelect = jest.fn();
  const onJumpToLatest = jest.fn();
  const onLoadOlder = jest.fn();
  const now = new Date(2026, 11, 23, 16, 55).getTime();
  const entries = [
    {
      id: 'u1',
      turnIndex: 0,
      order: 1,
      orderLabel: '01',
      preview: 'First user prompt',
      at: new Date(2025, 11, 20, 11, 25).getTime(),
    },
    {
      id: 'u2',
      turnIndex: 2,
      order: 2,
      orderLabel: '02',
      preview: 'Second user prompt',
      at: new Date(2026, 11, 20, 11, 27).getTime(),
    },
  ];
  const ui = await render(
    <ThreadOutlineDrawer
      visible
      onClose={onClose}
      onDismissed={onDismissed}
      entries={entries}
      activeId="u2"
      now={now}
      olderState="more"
      onLoadOlder={onLoadOlder}
      onSelect={onSelect}
      onJumpToLatest={onJumpToLatest}
    />,
  );
  expect(visibleText(ui.nodes('outline-count')[0])).toBe('2 turns');
  expect(ui.nodes('outline-item-u1')[0].props.accessibilityState).toEqual({ selected: false });
  expect(ui.nodes('outline-item-u2')[0].props.accessibilityState).toEqual({ selected: true });
  expect(visibleText(ui.nodes('outline-item-u1')[0])).toContain('01 · 2025-12-20 11:25');
  expect(visibleText(ui.nodes('outline-item-u2')[0])).toContain('02 · 12-20 11:27');

  await press(ui.nodes('outline-item-u1')[0]);
  expect(onSelect).toHaveBeenCalledWith(entries[0]);

  await press(ui.nodes('outline-jump-latest')[0]);
  expect(onJumpToLatest).toHaveBeenCalledTimes(1);

  await press(ui.nodes('outline-load-older')[0]);
  expect(onLoadOlder).toHaveBeenCalledTimes(1);

  await press(ui.nodes('outline-scrim')[0]);
  expect(onClose).toHaveBeenCalledTimes(1);

  const gesture = ui.container.queryAll(node => node.type === 'GestureDetector')[0].props
    .gesture as {
    onDeactivate: (event: { translationX: number; velocityX: number }) => void;
  };
  await act(() => {
    gesture.onDeactivate({ translationX: 120, velocityX: 900 });
  });
  expect(onClose).toHaveBeenCalledTimes(2);

  await ui.update(
    <ThreadOutlineDrawer
      visible
      onClose={onClose}
      onDismissed={onDismissed}
      entries={[]}
      activeId={null}
      onSelect={onSelect}
      onJumpToLatest={onJumpToLatest}
    />,
  );
  expect(ui.nodes('outline-empty')).toHaveLength(1);
  expect(ui.nodes('outline-jump-latest')).toHaveLength(0);
  await ui.close();
});
