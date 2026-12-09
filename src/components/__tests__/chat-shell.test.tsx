import { act, useState, type ReactElement } from 'react';
import { createRoot, type TestInstance } from 'test-renderer';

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
import { QueuedDrafts } from '@/components/QueuedDrafts';
import { StreamWait } from '@/features/StreamWait';
import { STREAM_STALL_MS } from '@/core/chat/stream-stall';

jest.mock('@/theme', () => {
  const tokens = jest.requireActual<typeof import('@/theme/tokens')>('@/theme/tokens');
  return {
    ...tokens,
    useTokens: () => tokens.lightTokens,
    useTheme: () => ({ tokens: tokens.lightTokens }),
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
jest.mock('@/platform/haptics', () => ({ haptics: { impact: jest.fn(), selection: jest.fn() } }));
jest.mock('@/components/BottomSheet', () => ({ BottomSheet: 'Sheet' }));
jest.mock('@/components/List', () => ({ ListRow: 'Row', ListGroup: 'Group' }));
jest.mock('@/components/SearchField', () => ({ SearchField: 'Search' }));
jest.mock('@/components/SegmentedControl', () => ({ SegmentedControl: 'Segments' }));
jest.mock('@/platform/attach-button', () => ({ AttachButton: 'Button' }));
jest.mock('@/components/icons', () => ({
  IconMic: 'Icon',
  LogoHeader: 'Logo',
  MenuTokens: 'Icon',
}));
jest.mock('expo-router', () => ({ usePathname: () => '/' }));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: 'GestureDetector',
  usePanGesture: jest.fn(),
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
jest.mock('@/platform/text-prompt', () => ({ TextPrompt: 'Prompt' }));
jest.mock('@/platform/clipboard', () => ({ copyText: jest.fn() }));
jest.mock('@/components/IconButton', () => ({ IconButton: 'Button' }));
jest.mock('react-native-svg', () => ({ Svg: 'Svg', Path: 'Path', Rect: 'Rect' }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  useReducedMotion: () => true,
  useAnimatedStyle: () => ({}),
  useSharedValue: () => ({ set: jest.fn() }),
  withTiming: (v: number) => v,
  FadeIn: { duration: () => ({ easing: () => undefined }) },
}));
jest.mock('@/platform/remote-image', () => ({ RemoteImage: 'Image' }));
jest.mock('@/components/PressableScale', () => ({ PressableScale: 'Pressable' }));
jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: object) => styles, hairlineWidth: 1 },
  useWindowDimensions: () => ({ height: 700, width: 360, fontScale: 1 }),
}));
jest.mock('lucide-react-native', () => ({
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
  X: 'Icon',
}));

async function render(element: ReactElement) {
  const root = createRoot();
  await act(() => root.render(element));
  return {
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

it('expands the prompt to reveal a tappable thumbnail, then folds again', async () => {
  const image = { uri: 'file:fixture.png', label: 'Attachment' };
  const open = jest.fn();
  function Prompt() {
    const [expanded, setExpanded] = useState(false);
    return (
      <UserPromptCard
        text="Prompt"
        images={[image]}
        attachmentNames={[]}
        textScale={1}
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
        onImage={open}
      />
    );
  }
  const ui = await render(<Prompt />);
  expect(ui.nodes('chat-bubble-image-0')).toHaveLength(0);
  await press(ui.nodes('chat-user-bubble')[0]);
  expect(ui.nodes('chat-user-bubble')[0].props.accessibilityState).toEqual({ expanded: true });
  await press(ui.nodes('chat-bubble-image-0')[0]);
  expect(open).toHaveBeenCalledWith(image);
  await press(ui.nodes('chat-user-bubble')[0]);
  expect(ui.nodes('chat-bubble-image-0')).toHaveLength(0);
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

it('keeps the attachment count beside the folded text and copies only the expanded prompt body', async () => {
  const text = 'A long prompt with enough words to truncate. '.repeat(16) + '\nFinal paragraph.';
  const menu = jest.fn();
  const toggle = jest.fn();
  const prompt = (expanded: boolean, body = text) => (
    <UserPromptCard
      text={body}
      textScale={1}
      images={[{ uri: 'file:photo.png', label: 'photo.png' }]}
      attachmentNames={['notes.pdf']}
      expanded={expanded}
      onToggle={toggle}
      onMenu={menu}
      onImage={jest.fn()}
    />
  );
  const ui = await render(prompt(false));
  expect(ui.nodes('chat-prompt-attachment-count')[0].props.accessibilityLabel).toBe(
    '2 attachments',
  );
  expect(ui.nodes('chat-user-bubble')[0].props.accessibilityLabel).toContain('2 attachments');
  expect(ui.nodes('chat-prompt-copy')).toHaveLength(0);
  await ui.update(prompt(true));
  expect(ui.nodes('chat-prompt-attachment-count')).toHaveLength(0);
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
  expect(toggle).not.toHaveBeenCalled();
  expect(menu).not.toHaveBeenCalled();
  expect(ui.nodes('chat-user-bubble')[0].props.onLongPress).toBe(menu);
  await ui.update(prompt(true, '   '));
  expect(ui.nodes('chat-prompt-copy')).toHaveLength(0);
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
