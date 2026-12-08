import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Alert,
  AppState,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  useReducedMotion,
} from 'react-native-reanimated';
import { ArrowUp, Check, ChevronDown, Copy, RefreshCw } from 'lucide-react-native';
import Markdown, { MarkdownIt } from 'react-native-markdown-display';

import { ScreenHeader, TOP_EDGES } from '@/platform/screen-header';
import { useTabBarFootprint } from '@/platform/tab-bar';
import { ChatInput } from '@/components/ChatInput';
import { QueuedDrafts } from '@/components/QueuedDrafts';
import {
  AssistantFiles,
  FileCard,
  fileSourceFor,
  type FileAccess,
  type ViewerImage,
} from '@/components/ChatFiles';
import { ProcessCard, UserBubble, type BubbleImage } from '@/components/ChatPieces';
import { ImageViewer } from '@/components/ImageViewer';
import { CodeFence, InlineCode } from '@/components/MarkdownCode';
import { MarkdownTable } from '@/components/MarkdownTable';
import { IconButton } from '@/components/IconButton';
import { PressableScale } from '@/components/PressableScale';
import { TypingDots } from '@/components/TypingDots';
import { mediaPreviewPath } from '@/core/api/attachments';
import { ChatApi, ResumeStreamInterrupted, type HitlDecision } from '@/core/api/chat';
import { processCountsFromHistory, ThreadsApi } from '@/core/api/threads';
import type { ServerFrame, TurnAttachment } from '@/core/api/types';
import { ChatSocket, type ChatConnectionStatus } from '@/core/chat/chat-socket';
import {
  initialMessageQueueState,
  MESSAGE_QUEUE_LIMIT,
  nextQueuedMessage,
  reduceMessageQueue,
  shouldQueue,
} from '@/core/chat/message-queue';
import {
  initialSteerSession,
  reduceSteer,
  steerCanWithdraw,
  type SteerNotice,
} from '@/core/chat/steer';
import { chatSocketProbe } from '@/core/chat/handshake-probe';
import { emptyProcessCounts } from '@/core/chat/process-counts';
import {
  chatFileFromFrame,
  chatFileFromUserAttachment,
  serverUrl,
  type ChatFile,
} from '@/core/chat/chat-files';
import { turnsFromHistory } from '@/core/chat/history-turns';
import { stepsFromHistory, type ProcessStep } from '@/core/chat/process-steps';
import {
  endsStopWait,
  initialChatTurnState,
  reduceChatTurn,
  type ChatTurn,
  type HitlActionSpec,
  type HitlCardQuestion,
  type HitlDecisionType,
} from '@/core/chat/turn-reducer';
import { useAppShell } from '@/features/app-shell';
import { useAuth } from '@/features/auth';
import { useNotifications } from '@/features/notifications-context';
import { useDeviceTools } from '@/features/device-tools-context';
import { markFreshChatRise } from '@/features/chat-entry';
import { takeChatHandoff } from '@/features/chat-handoff';
import { useImageAttachments } from '@/features/useImageAttachments';
import { useTransitionGate, type TransitionAwareNavigation } from '@/features/use-transition-gate';
import { useI18n } from '@/i18n/I18nProvider';
import { copyText } from '@/platform/clipboard';
import { haptics } from '@/platform/haptics';
import { KeyboardInsetView } from '@/platform/keyboard';
import { streamingFetch } from '@/platform/streaming-fetch';
import { confirmOpenAppActionUrl, confirmOpenHttpUrl } from '@/platform/linking';
import { EASE_OUT, continuousCorners, layout, motion, radius, typeScale, useTheme } from '@/theme';
import { balanceStreamingMarkdown } from '@/utils/streaming-markdown';

/** Minimal node shape used by custom fence / inline-code rules. */
interface MdNode {
  key: string;
  content?: string;
  sourceInfo?: string;
}

type MdRule = (
  node: MdNode,
  children: ReactNode[],
  parent: MdNode[],
  styles: Record<string, object>,
  inheritedStyles?: object,
) => ReactNode;

type MdRules = Record<string, MdRule>;

/** Stop waits this long for a terminal frame before surfacing an error. */
const STOP_TIMEOUT_MS = 45_000;
/**
 * A HITL resume stream is abandoned after this long without a byte. The
 * server sends no keep-alives, so this has to outlast one long tool call;
 * a turn that keeps streaming may run as long as it needs.
 */
const HITL_IDLE_TIMEOUT_MS = 180_000;
/** The server rejects a resume message longer than this. */
const HITL_MESSAGE_MAX = 8000;
/** Tool name of the interactive-question action request. */
const ASK_USER_TOOL_NAME = 'ask_user_question';
/** Choice key for a pause that carries no action request (plain approval). */
const HITL_PLAIN_CHOICE_KEY = 'plain';

/** Approve or reject for one action request of the pause. */
type HitlChoice = 'approve' | 'reject';

/** The whole answer of a pause: the question text plus a choice per action. */
interface HitlAnswer {
  /** Free-text answer for the question set (already formatted for the wire). */
  message?: string;
  /** Keyed by `String(actionIndex)`; `HITL_PLAIN_CHOICE_KEY` for a plain approval. */
  choices: Record<string, HitlChoice>;
}

/** Join per-question answers the way the IM channel does: `Answered: a; b`. */
function formatHitlAnswers(answers: string[]): string {
  if (answers.length === 1) {
    return answers[0];
  }
  return `Answered: ${answers.join('; ')}`;
}
const TOKEN_FLUSH_MS = 120;
/** Bare URLs in replies must read as links (accent, tappable), not prose. */
const mdParser = MarkdownIt({ typographer: true, linkify: true });

const JUMP_ENTER = FadeInDown.duration(motion.state).easing(EASE_OUT);
const JUMP_EXIT = FadeOutDown.duration(motion.press).easing(EASE_OUT);
const JUMP_ENTER_REDUCED = FadeIn.duration(motion.press).easing(EASE_OUT);
const JUMP_EXIT_REDUCED = FadeOut.duration(motion.press).easing(EASE_OUT);
const NOTICE_ENTER = FadeIn.duration(motion.state).easing(EASE_OUT);
const NOTICE_EXIT = FadeOut.duration(motion.press).easing(EASE_OUT);

/**
 * 主聊天 — a real chat turn over the WebSocket contract: create thread,
 * subscribe, stream tokens/reasoning/tool frames into bubbles, send
 * follow-ups from the composer.
 */
export default function ThreadScreen() {
  const { tokens } = useTheme();
  const { t: strings } = useI18n();
  const reduceMotion = useReducedMotion();
  const { setActiveChat, clearActiveChatIf, markThreadRead, openDrawer } = useAppShell();
  const { clearLiveUnread, notifyReply, askPermissionInContext } = useNotifications();
  const deviceTools = useDeviceTools();
  const router = useRouter();
  const { baseUrl, token, httpClient, user, dropSession, sessionGeneration } = useAuth();
  // Route params: `threadId` is a path segment (`new` / `open` / forged deep
  // link). Internal suggestion pills pass `prompt` — never put user text in
  // the path, or an external `octopbot://chat/…` URL would auto-send.
  const params = useLocalSearchParams<{
    threadId: string;
    agent?: string;
    thread?: string;
    title?: string;
    prompt?: string;
    handoff?: string;
  }>();
  const internalPrompt =
    typeof params.prompt === 'string' && params.prompt.trim().length > 0 ? params.prompt : null;
  // Consume once so remount / StrictMode cannot re-send the home handoff.
  const [handoff] = useState(() => takeChatHandoff(params.handoff));
  // Draft handoffs (suggestion-pill templates) seed the composer instead of
  // auto-sending — the user completes the prompt before it goes out.
  const draftText = handoff?.mode === 'draft' ? handoff.text : null;
  const autoText = internalPrompt ?? (handoff?.mode === 'send' ? handoff.text : null);
  const autoAttachments = handoff?.mode === 'send' ? handoff.attachments : undefined;
  // `octop://chat/thr_…` opens a thread; only non-id segments are treated as
  // an external draft prompt (the confirm-before-send guard).
  const existingThreadId =
    params.thread ?? (params.threadId.startsWith('thr_') ? params.threadId : null);
  const externalDraft =
    !internalPrompt &&
    !params.thread &&
    params.threadId !== 'new' &&
    params.threadId !== 'open' &&
    !params.threadId.startsWith('thr_')
      ? params.threadId
      : null;
  const tabBarFootprint = useTabBarFootprint();
  const navigation = useNavigation<TransitionAwareNavigation>();
  // Defaults to the default expert on a fresh server install.
  const agentId = params.agent ?? 'main';
  const attachmentFlow = useImageAttachments(agentId);
  // Draft handoffs carry already-uploaded chips staged on the home composer.
  useEffect(() => {
    if (handoff?.mode === 'draft' && handoff.attachments.length > 0) {
      attachmentFlow.seed(handoff.attachments);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoff]);

  const [chat, dispatch] = useReducer(reduceChatTurn, undefined, initialChatTurnState);
  // Drafts typed while a reply runs. They live and die with this screen.
  const [queue, dispatchQueue] = useReducer(
    reduceMessageQueue,
    undefined,
    initialMessageQueueState,
  );
  const queueRef = useRef(queue);
  const flushingIdRef = useRef<string | null>(null);
  const [steer, setSteer] = useState(initialSteerSession);
  const steerRef = useRef(steer);
  useEffect(() => {
    queueRef.current = queue;
    steerRef.current = steer;
  }, [queue, steer]);
  const [restore, setRestore] = useState<{ token: number; text: string } | null>(null);
  const restoreSeqRef = useRef(0);
  // Filled in an effect once the steer handlers exist. Frames arrive after paint.
  const outboundRef = useRef<(frame: ServerFrame) => void>(() => undefined);
  // Files are fetched with the session token; the scope keeps each account's
  // cached copies apart on a shared device.
  const fileAccess = useMemo<FileAccess | null>(
    () =>
      baseUrl && token
        ? {
            baseUrl,
            headers: { Authorization: `Bearer ${token}` },
            scope: `${baseUrl}\n${user?.id ?? ''}`,
          }
        : null,
    [baseUrl, token, user?.id],
  );
  const [viewerImage, setViewerImage] = useState<ViewerImage | null>(null);
  const closeViewer = useCallback(() => setViewerImage(null), []);
  // Inline device-tool approval: the presence node parks the call and this
  // thread renders the approval card in its transcript (never a popup).
  useEffect(() => {
    const pending = deviceTools.pending;
    if (pending && pending.threadId === chat.threadId && !chat.hitl) {
      dispatch({
        type: 'deviceToolCall',
        callId: pending.callId,
        name: pending.name,
        input: pending.input,
        summary: pending.summary,
        detail: pending.detail,
      });
    } else if (!pending && chat.hitl?.deviceCall) {
      dispatch({ type: 'hitlDecide' });
    }
  }, [deviceTools.pending, chat.threadId, chat.hitl]);
  const [connection, setConnection] = useState<ChatConnectionStatus>('idle');
  // Drives the jump-to-latest control; `nearBottomRef` carries the same
  // fact to autoscroll, which must not read state from a stale render.
  const [atBottom, setAtBottom] = useState(true);
  const socketRef = useRef<ChatSocket | null>(null);
  const threadRef = useRef<string | null>(null);
  const scrollRef = useRef<FlatList<ChatTurn>>(null);
  const ensureThreadRef = useRef<(() => Promise<string | null>) | null>(null);
  const reloadHistoryRef = useRef<(() => void) | null>(null);
  const nearBottomRef = useRef(true);
  const contentHeightRef = useRef(0);
  const scrollEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hitlScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Stack transition tracking — the history replay defers until the opening
  // push finishes (see loadThread). The gate is shared with the other pushed
  // screens so every screen defers mount work the same way.
  const { waitSettled: waitTransitionSettled } = useTransitionGate(navigation);
  // Latest reducer state for timers / async callbacks that must not close
  // over a stale snapshot.
  const chatRef = useRef(chat);
  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hitlAbortRef = useRef<AbortController | null>(null);
  const decidingRef = useRef(false);
  // Locale copy via ref so handleFrame identity stays stable across language
  // switches (otherwise the socket effect tears down mid-conversation).
  const stringsRef = useRef(strings);
  useEffect(() => {
    stringsRef.current = strings;
  }, [strings]);

  // Markdown typography from the token system — no hardcoded colors.
  // Body text rides `reading` (looser leading for CJK paragraphs); headings
  // keep clear space above so sections separate from the prose they end.
  const mdStyles = useMemo(
    () => ({
      body: { color: tokens.textBody, ...typeScale.reading },
      paragraph: { marginTop: 0, marginBottom: 12 },
      strong: { color: tokens.textPrimary, fontWeight: '600' as const },
      em: { color: tokens.textBody },
      link: { color: tokens.accent },
      bullet_text_icon: { color: tokens.textSecondary },
      bullet_list: { marginTop: 0, marginBottom: 12 },
      ordered_list: { marginTop: 0, marginBottom: 12 },
      blockquote: {
        backgroundColor: tokens.overlaySubtle,
        borderLeftColor: tokens.borderStrong,
        borderLeftWidth: 3,
        borderRadius: radius.chip,
        paddingHorizontal: 12,
        paddingVertical: 6,
      },
      blockquote_text: { color: tokens.textSecondary },
      heading1: {
        color: tokens.textPrimary,
        ...typeScale.title2,
        marginTop: 18,
        marginBottom: 8,
      },
      heading2: {
        color: tokens.textPrimary,
        ...typeScale.title3,
        marginTop: 14,
        marginBottom: 8,
      },
      heading3: {
        color: tokens.textPrimary,
        ...typeScale.headline,
        marginTop: 12,
        marginBottom: 6,
      },
      hr: { backgroundColor: tokens.borderSubtle, height: 1 },
      // Cells must not flex:1 — that crushes wide tables into the viewport.
      // Horizontal scroll lives on MarkdownTable; the grid sizes to content.
      table: {
        borderColor: tokens.borderStrong,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: radius.pill,
        ...continuousCorners,
        alignSelf: 'flex-start',
        overflow: 'hidden',
      },
      thead: {},
      tbody: {},
      tr: {
        borderColor: tokens.borderStrong,
        borderBottomWidth: StyleSheet.hairlineWidth,
        flexDirection: 'row',
        alignItems: 'stretch',
      },
      th: {
        // flex:0 wins over the library default flex:1 so columns keep a
        // readable width and the table can overflow into sideways scroll.
        flex: 0,
        minWidth: 96,
        maxWidth: 280,
        paddingHorizontal: 10,
        paddingVertical: 8,
        backgroundColor: tokens.overlaySubtle,
      },
      td: {
        flex: 0,
        minWidth: 96,
        maxWidth: 280,
        paddingHorizontal: 10,
        paddingVertical: 8,
      },
      // Wrap inside maxWidth — ellipsis is hard to reveal on a phone.
      th_text: {
        color: tokens.textPrimary,
        ...typeScale.subheadline,
        fontWeight: '600' as const,
        flexShrink: 1,
      },
      td_text: { color: tokens.textBody, ...typeScale.subheadline, flexShrink: 1 },
    }),
    [tokens],
  );

  const mdRules = useMemo<MdRules>(
    () => ({
      fence: (node: MdNode) => {
        const language =
          typeof node.sourceInfo === 'string' && node.sourceInfo.length > 0
            ? node.sourceInfo.trim()
            : undefined;
        return <CodeFence key={node.key} code={String(node.content ?? '')} language={language} />;
      },
      code_inline: (node, _children, _parent, _styles, inheritedStyles) => (
        <InlineCode
          key={node.key}
          text={String(node.content ?? '')}
          inheritedStyle={inheritedStyles}
        />
      ),
      code_block: (node: MdNode) => <CodeFence key={node.key} code={String(node.content ?? '')} />,
      // Prose is selectable so a finished answer can be quoted piecemeal; the
      // default rule renders a plain Text, which swallows long presses.
      text: (node: MdNode, _children, _parent, styles, inheritedStyles = {}) => (
        <Text key={node.key} selectable style={[inheritedStyles, styles.text]}>
          {node.content}
        </Text>
      ),
      table: (node, children, _parent, styles) => (
        <MarkdownTable key={node.key} style={styles._VIEW_SAFE_table}>
          {children}
        </MarkdownTable>
      ),
      // Remote images contact third-party hosts — refuse by default.
      image: (node: MdNode) => (
        <Text key={node.key} style={{ color: tokens.textTertiary, ...typeScale.footnote }}>
          {strings.chat.imageBlocked}
        </Text>
      ),
    }),
    [strings.chat.imageBlocked, tokens.textTertiary],
  );

  const onMarkdownLink = useCallback(
    (url: string) => {
      // Device actions (call / SMS / email) confirm separately from web
      // links — the OS handler, not the browser, receives them. Exactly one
      // dialog runs per tap; both handlers return false (async alert).
      confirmOpenAppActionUrl(url, {
        title: strings.chat.actionLinkTitle,
        message: strings.chat.actionLinkMessage,
        cancel: strings.common.cancel,
        open: strings.chat.actionLinkConfirm,
      });
      return confirmOpenHttpUrl(
        url,
        {
          title: strings.chat.openLinkTitle,
          message: strings.chat.openLinkMessage,
          cancel: strings.common.cancel,
          open: strings.chat.openLinkConfirm,
        },
        { toolbar: tokens.bg, controls: tokens.accent },
      );
    },
    [
      strings.chat.actionLinkConfirm,
      strings.chat.actionLinkMessage,
      strings.chat.actionLinkTitle,
      strings.chat.openLinkConfirm,
      strings.chat.openLinkMessage,
      strings.chat.openLinkTitle,
      strings.common.cancel,
      tokens.accent,
      tokens.bg,
    ],
  );

  // Fresh token for the socket factory; sliding renewals land here.
  const tokenRef = useRef<string | null>(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);
  // Streamed tokens buffer in a ref and flush ~8x/s — per-token renders
  // re-render the whole screen (incl. full markdown re-parse) at model
  // speed and visibly jank scrolling/animations.
  const pendingTokensRef = useRef('');
  // Tail of the current turn's assistant text, for a system notification
  // when the turn ends while the app is in the background.
  const replyTextRef = useRef('');
  const replyTitleRef = useRef<string | null>(null);
  useEffect(() => {
    replyTitleRef.current = typeof params.title === 'string' ? params.title : null;
  }, [params.title]);
  const flushTokens = useCallback(() => {
    const delta = pendingTokensRef.current;
    if (delta) {
      pendingTokensRef.current = '';
      dispatch({ type: 'flushTokens', delta });
    }
  }, []);

  // Flush cadence while the screen is mounted.
  useEffect(() => {
    const timer = setInterval(flushTokens, TOKEN_FLUSH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [flushTokens]);

  // Unmount: drop the stop watchdog and abandon any in-flight HITL resume.
  useEffect(
    () => () => {
      if (stopTimerRef.current !== null) {
        clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      if (scrollEndTimerRef.current !== null) {
        clearTimeout(scrollEndTimerRef.current);
        scrollEndTimerRef.current = null;
      }
      if (hitlScrollTimerRef.current !== null) {
        clearTimeout(hitlScrollTimerRef.current);
        hitlScrollTimerRef.current = null;
      }
      hitlAbortRef.current?.abort();
    },
    [],
  );

  // A terminal frame (or timeout) ends the stop wait — disarm the watchdog.
  useEffect(() => {
    if (!chat.stopRequested && stopTimerRef.current !== null) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
  }, [chat.stopRequested]);

  // An expired / rejected token ends the session instead of looping.
  useEffect(() => {
    if (connection === 'unauthorized') {
      dropSession();
    }
  }, [connection, dropSession]);

  // Mirror busy/streaming for the frame path so token bursts don't re-render.
  const streamingRef = useRef(chat.streaming);
  useEffect(() => {
    streamingRef.current = chat.streaming;
  }, [chat.streaming]);

  const handleFrame = useCallback(
    (frame: ServerFrame) => {
      const frameThread = (frame as { thread_id?: unknown }).thread_id;
      const foreign =
        typeof frameThread === 'string' &&
        threadRef.current !== null &&
        frameThread !== threadRef.current;
      if (!foreign && frame.type === 'turn.started') {
        replyTextRef.current = '';
      }
      if (!foreign && frame.type === 'turn.ended') {
        // Streamed to completion while the app is backgrounded: the server
        // does not push (this socket is the subscriber), so the device
        // announces the finished answer itself.
        const finished = frame.failed !== true && frame.hitl_paused !== true;
        const text = replyTextRef.current;
        replyTextRef.current = '';
        if (finished && text.trim() && AppState.currentState !== 'active') {
          notifyReply(agentId, threadRef.current ?? '', text, replyTitleRef.current);
        }
      }
      if (frame.type === 'token') {
        if (!foreign && typeof frame.content === 'string') {
          pendingTokensRef.current += frame.content;
          replyTextRef.current = (replyTextRef.current + frame.content).slice(-4096);
          // First token still marks busy; later tokens only buffer text.
          if (!streamingRef.current) {
            dispatch({
              type: 'frame',
              frame,
              defaults: {
                hitlTitle: stringsRef.current.chat.hitlTitle,
                hitlQuestionTitle: stringsRef.current.chat.hitlQuestionTitle,
                sendFailed: stringsRef.current.chat.sendFailed,
              },
            });
            streamingRef.current = true;
          }
        }
        return;
      }
      // Buffered text lands before any terminal / structural frame.
      flushTokens();
      if (frame.type === 'attachment') {
        const file = foreign ? null : chatFileFromFrame(frame, agentId);
        if (file) {
          dispatch({ type: 'fileReceived', file, threadId: threadRef.current ?? undefined });
        }
        return;
      }
      if (!foreign && endsStopWait(frame)) {
        // Disarm the stop watchdog here, not only in the state-watching
        // effect: while a blurred screen is frozen the effect cannot run,
        // and the 45s timer would append a spurious stop-timeout error on
        // unfreeze. Socket callbacks are never frozen. Foreign frames are
        // skipped — the reducer drops them too.
        if (stopTimerRef.current !== null) {
          clearTimeout(stopTimerRef.current);
          stopTimerRef.current = null;
        }
      }
      dispatch({
        type: 'frame',
        frame,
        defaults: {
          hitlTitle: stringsRef.current.chat.hitlTitle,
          hitlQuestionTitle: stringsRef.current.chat.hitlQuestionTitle,
          sendFailed: stringsRef.current.chat.sendFailed,
        },
      });
      if (!foreign) {
        outboundRef.current(frame);
      }
    },
    [flushTokens, notifyReply, agentId],
  );

  // httpClient flows through a ref: identity changes (logout, URL switch)
  // must not rip the live socket; the effect keys on session identity.
  const httpClientRef = useRef(httpClient);
  useEffect(() => {
    httpClientRef.current = httpClient;
  }, [httpClient]);

  useEffect(() => {
    if (!baseUrl || !user) {
      return;
    }
    let disposed = false;
    const socket = new ChatSocket({
      baseUrl,
      path: `/api/agents/${agentId}/chat/ws`,
      tokenFactory: () => Promise.resolve(tokenRef.current),
      // An expired token or a missing expert closes before accept, which
      // arrives as a codeless 1006. Ask over HTTP so we sign out or stop
      // instead of retrying a handshake that cannot succeed.
      probeRejection: chatSocketProbe(() => httpClientRef.current, agentId),
      onFrame: frame => {
        if (!disposed) {
          handleFrame(frame);
        }
      },
      onStatus: status => {
        if (!disposed) {
          setConnection(status);
          dispatchQueue({ type: 'connection', status });
        }
      },
    });
    socketRef.current = socket;

    // One thread bootstrap per (agent, session) scope; concurrent callers
    // share the in-flight promise and a failure clears it for the next try.
    const scope = `${agentId}:${sessionGeneration}`;
    let inflight: { scope: string; promise: Promise<string | null> } | null = null;

    const reloadHistory = (threadId: string): Promise<boolean> =>
      new ThreadsApi(httpClientRef.current).history(agentId, threadId, { limit: 50 }).then(page => {
        if (disposed || threadRef.current !== threadId) {
          return false;
        }
        const replay = turnsFromHistory(agentId, page.messages);
        const counts = processCountsFromHistory(page.messages);
        dispatch({
          type: 'historyLoaded',
          threadId,
          turns: replay,
          // History only says "pending" without a pending_id — nothing
          // actionable to show, so fail closed (no card).
          hitl: null,
          process: { ...emptyProcessCounts(), tools: counts.tools, thinking: counts.thinking },
          trace: stepsFromHistory(page.messages),
        });
        return true;
      });
    reloadHistoryRef.current = () => {
      const threadId = threadRef.current;
      if (threadId) {
        void reloadHistory(threadId).catch(() => undefined);
      }
    };

    const loadThread = async (): Promise<string | null> => {
      // Start the handshake but do not block the history replay on it: a
      // slow WebSocket connect (proxy latency, backoff) must not leave the
      // thread blank while the HTTP history snapshot is already available.
      // Connection state still surfaces through onStatus.
      if (threadRef.current) {
        // Record the thread before connecting: subscribe() keeps the id and
        // replays it on every (re)open, so a refused first handshake that the
        // socket later recovers from still streams into this thread.
        socket.subscribe(threadRef.current);
      }
      const connecting = socket.connect().catch(() => undefined);
      if (threadRef.current) {
        // Socket was rebuilt for the same thread — re-attach.
        await connecting;
        if (disposed) {
          return null;
        }
        dispatch({ type: 'threadReady', threadId: threadRef.current });
        setActiveChat({ agentId, threadId: threadRef.current });
        return threadRef.current;
      }
      const threads = new ThreadsApi(httpClientRef.current);
      if (existingThreadId) {
        // Opening an existing conversation: replay history, then attach.
        // Rebind the dashboard session so the next launch resumes this thread.
        const threadId = existingThreadId;
        void threads.rebind(agentId, threadId).catch(() => undefined);
        dispatch({ type: 'threadReady', threadId });
        // The snapshot must be taken at (or after) settle: subscribing
        // happens right after the fetch below, so history then covers
        // everything streamed during the push. waitSettled resolves
        // immediately when no transition is armed, and is bounded so a
        // missed or interrupted transitionEnd can never strand the
        // replay (see useTransitionGate).
        await waitTransitionSettled();
        if (disposed) {
          // Quick back during the gate: skip the now-pointless request.
          return null;
        }
        const page = await threads.history(agentId, threadId, { limit: 50 });
        if (disposed) {
          return null;
        }
        const replay = turnsFromHistory(agentId, page.messages);
        const counts = processCountsFromHistory(page.messages);
        dispatch({
          type: 'historyLoaded',
          threadId,
          turns: replay,
          // History only says "pending" without a pending_id — nothing
          // actionable to show, so fail closed (no card).
          hitl: null,
          process: { ...emptyProcessCounts(), tools: counts.tools, thinking: counts.thinking },
          trace: stepsFromHistory(page.messages),
        });
        // Attach once the socket is open: the snapshot covers the stream
        // up to the fetch, and frames from here on append. The history
        // above already rendered, so a slow connect no longer blanks it.
        await connecting;
        if (disposed) {
          return null;
        }
        socket.subscribe(threadId);
        threadRef.current = threadId;
        setActiveChat({ agentId, threadId });
        // The thread is on screen now — consume the live signal, let the
        // server drop its unread counter, and clear the local drawer badge
        // once the confirm arrives (fire-and-forget).
        clearLiveUnread();
        void threads
          .markRead(agentId, threadId)
          .then(() => markThreadRead(agentId, threadId))
          .catch(() => undefined);
        return threadId;
      }
      await connecting;
      if (disposed) {
        return null;
      }
      const created = await threads.create(agentId);
      if (disposed) {
        return null;
      }
      dispatch({ type: 'threadReady', threadId: created.thread_id });
      socket.subscribe(created.thread_id);
      threadRef.current = created.thread_id;
      setActiveChat({ agentId, threadId: created.thread_id });
      return created.thread_id;
    };

    // Threads are created lazily on first send — visiting the screen never
    // leaves empty orphan threads behind on the server. Connection first,
    // then thread, then send: the socket must be open before subscribe or
    // the first turn is silently dropped.
    const ensureThread = (): Promise<string | null> => {
      if (inflight?.scope === scope) {
        return inflight.promise;
      }
      const promise: Promise<string | null> = loadThread()
        .then(threadId => {
          // A retried load must not leave the "closed" set by an earlier failure.
          if (threadId && !disposed) {
            setConnection(socket.status);
          }
          return threadId;
        })
        .catch(() => {
          if (inflight?.promise === promise) {
            inflight = null;
          }
          // An auth rejection keeps its own status so the session drops.
          if (!disposed && socket.status !== 'unauthorized') {
            setConnection('closed');
          }
          return null;
        });
      inflight = { scope, promise };
      return promise;
    };
    ensureThreadRef.current = ensureThread;

    const deliver = async (
      text: string,
      attachments: TurnAttachment[] | undefined,
    ): Promise<void> => {
      const threadId = await ensureThread();
      if (disposed) {
        return;
      }
      if (
        threadId &&
        socket.sendUserTurn({
          text,
          thread_id: threadId,
          attachments,
        })
      ) {
        return;
      }
      dispatch({
        type: 'sendFailed',
        message: stringsRef.current.chat.sendFailed,
        retryText: text,
        retryAttachments: attachments,
      });
    };

    if (autoText !== null) {
      const attachments =
        autoAttachments && autoAttachments.length > 0 ? autoAttachments : undefined;
      dispatch({ type: 'reset' });
      dispatch({ type: 'userSend', text: autoText, attachments });
      void deliver(autoText, attachments);
    } else if (externalDraft) {
      // Deep-linked path text is a draft — never auto-send without consent.
      void ensureThread();
      Alert.alert(strings.chat.externalPromptTitle, externalDraft, [
        { text: strings.chat.externalPromptDiscard, style: 'cancel' },
        {
          text: strings.chat.externalPromptSend,
          onPress: () => {
            dispatch({ type: 'userSend', text: externalDraft });
            void deliver(externalDraft, undefined);
          },
        },
      ]);
    } else if (existingThreadId) {
      // Existing conversation: attach + replay without sending.
      void ensureThread();
    } else {
      // Experts "new" / bare open: warm the socket so the first send works.
      void socket.connect().catch(() => undefined);
    }

    return () => {
      disposed = true;
      socket.close();
      socketRef.current = null;
      ensureThreadRef.current = null;
      reloadHistoryRef.current = null;
    };
    // agentId / params.thread are stable for the life of this route instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    baseUrl,
    user,
    autoText,
    autoAttachments,
    externalDraft,
    handleFrame,
    agentId,
    sessionGeneration,
    setActiveChat,
  ]);

  // The read-ack for a thread that is on screen: consume the live signal,
  // clear the local drawer badge, tell the server. Shared by the focus
  // effect and app-resume — focus alone misses pushes that arrived while
  // the app was backgrounded (the screen stays focused, no focus event).
  const ackThreadRead = useCallback(() => {
    const threadId = threadRef.current;
    if (!threadId) {
      return;
    }
    clearLiveUnread();
    markThreadRead(agentId, threadId);
    void new ThreadsApi(httpClientRef.current).markRead(agentId, threadId).catch(() => undefined);
  }, [agentId, clearLiveUnread, markThreadRead]);

  // Focus-aware registration so stacked threads do not clobber each other,
  // plus the read path when RETURNING to a thread.
  useFocusEffect(
    useCallback(() => {
      const threadId = threadRef.current;
      if (threadId) {
        setActiveChat({ agentId, threadId });
      }
      ackThreadRead();
      return () => {
        const id = threadRef.current;
        if (id) {
          clearActiveChatIf({ agentId, threadId: id });
        }
      };
    }, [agentId, setActiveChat, clearActiveChatIf, ackThreadRead]),
  );

  // App resume: the screen was focused the whole time, so no focus event
  // fires — ack any pushes that arrived while backgrounded. Frozen blurred
  // screens keep their listeners, so only ack when actually focused. The
  // socket is probed/resumed on every return to the foreground: the OS
  // kills idle sockets in the background and throttles the timers that
  // would otherwise notice.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        return;
      }
      socketRef.current?.resume();
      if (navigation.isFocused()) {
        ackThreadRead();
      }
    });
    return () => subscription.remove();
  }, [ackThreadRead, navigation]);

  const reconnect = () => {
    haptics.selection();
    socketRef.current?.reconnect();
    if (threadRef.current || existingThreadId) {
      void ensureThreadRef.current?.();
    }
  };

  const scrollToBottom = useCallback((animated = true, knownHeight?: number) => {
    nearBottomRef.current = true;
    setAtBottom(true);
    if (scrollEndTimerRef.current !== null) {
      clearTimeout(scrollEndTimerRef.current);
    }
    scrollEndTimerRef.current = setTimeout(() => {
      scrollEndTimerRef.current = null;
    }, 450);
    const target = knownHeight ?? contentHeightRef.current;
    if (target > 0) {
      scrollRef.current?.scrollToOffset({ offset: target, animated });
    } else {
      scrollRef.current?.scrollToEnd({ animated });
    }
  }, []);

  const send = (text: string, attachments?: TurnAttachment[]) => {
    nearBottomRef.current = true;
    setAtBottom(true);
    dispatch({ type: 'userSend', text, attachments });
    // The user now has a reason to want notifications (an answer is coming)
    // — the one-shot permission ask belongs here, not at launch.
    askPermissionInContext();
    // A send is a request to be connected: a socket that gave up starts over.
    if (socketRef.current?.status === 'closed') {
      socketRef.current.reconnect();
    }
    void (async () => {
      const threadId = await ensureThreadRef.current?.();
      const socket = socketRef.current;
      // Ride out a brief reconnect instead of failing the send on a blip;
      // a genuinely dead socket still lands on the retry affordance.
      if (socket && (socket.status === 'reconnecting' || socket.status === 'connecting')) {
        await socket.waitUntilOpen(5_000);
      }
      if (
        threadId &&
        socketRef.current?.sendUserTurn({
          text,
          thread_id: threadId,
          attachments,
        })
      ) {
        return;
      }
      dispatch({
        type: 'sendFailed',
        message: stringsRef.current.chat.sendFailed,
        retryText: text,
        retryAttachments: attachments,
      });
      // The rest of the queue waits until the socket is back, instead of
      // failing one draft after another into a dead link.
      dispatchQueue({ type: 'deliveryFailed' });
    })();
  };

  const stop = () => {
    if (chatRef.current.stopRequested) {
      return;
    }
    dispatch({ type: 'stopRequested' });
    const threadId = threadRef.current;
    if (threadId) {
      socketRef.current?.cancel(threadId);
      void new ThreadsApi(httpClientRef.current).cancel(agentId, threadId).catch(() => undefined);
    }
    // Stay busy until the server confirms with a terminal frame; if it never
    // does, release the composer with an error rather than hanging forever.
    if (stopTimerRef.current !== null) {
      clearTimeout(stopTimerRef.current);
    }
    stopTimerRef.current = setTimeout(() => {
      stopTimerRef.current = null;
      if (chatRef.current.stopRequested) {
        dispatch({ type: 'stopTimedOut', message: stringsRef.current.chat.stopTimedOut });
        // The reply is released locally; the server may still hold the turn.
        // Ask again so an inactive turn_status can release the queue.
        dispatchQueue({ type: 'turnAbandoned' });
        const openThread = threadRef.current;
        if (openThread) {
          socketRef.current?.subscribe(openThread);
        }
      }
    }, STOP_TIMEOUT_MS);
  };

  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });

  const submitComposer = (
    text: string,
    attachments?: TurnAttachment[],
    clearChips = true,
  ): boolean => {
    // Queueing does not call send(), but a parked draft still needs the link
    // back so it can leave once the reply ends.
    if (socketRef.current?.status === 'closed') {
      socketRef.current.reconnect();
    }
    if (shouldQueue(queueRef.current, chatRef.current.busy)) {
      if (queueRef.current.items.length >= MESSAGE_QUEUE_LIMIT) {
        haptics.notify('error');
        Alert.alert(stringsRef.current.chat.queueFull);
        return false;
      }
      dispatchQueue({ type: 'enqueue', text, attachments });
      if (clearChips) {
        attachmentFlow.clear();
      }
      return true;
    }
    send(text, attachments);
    if (clearChips) {
      attachmentFlow.clear();
    }
    return true;
  };

  const retrySend = (text: string, attachments?: TurnAttachment[]) => {
    if (
      shouldQueue(queueRef.current, chatRef.current.busy) &&
      queueRef.current.items.length >= MESSAGE_QUEUE_LIMIT
    ) {
      haptics.notify('error');
      Alert.alert(stringsRef.current.chat.queueFull);
      return;
    }
    dispatch({ type: 'clearRetry', retryText: text });
    submitComposer(text, attachments, false);
  };

  // One parked draft per idle edge, oldest first. `done` is not idle —
  // nextQueuedMessage waits for turn.ended.
  useEffect(() => {
    const next = nextQueuedMessage(queue, chat.busy);
    if (!next || flushingIdRef.current === next.id) {
      if (!next) {
        flushingIdRef.current = null;
      }
      return;
    }
    flushingIdRef.current = next.id;
    dispatchQueue({ type: 'sent', id: next.id });
    sendRef.current(next.text, next.attachments);
  }, [queue, chat.busy]);

  const applySteerNotice = (notice: SteerNotice) => {
    switch (notice.kind) {
      case 'committed':
        return;
      case 'release':
        dispatch({ type: 'steerReleased' });
        return;
      case 'drop':
        if (notice.clientPendingIds.length > 0) {
          dispatch({ type: 'steerDropped', clientPendingIds: notice.clientPendingIds });
        }
        return;
      case 'settled':
        dispatch({
          type: 'steerSettled',
          text: notice.text,
          messageId: notice.messageId,
          attachments: notice.attachments,
        });
        return;
      case 'restore':
        dispatch({ type: 'steerDropped', clientPendingIds: [notice.clientPendingId] });
        if (notice.attachments && notice.attachments.length > 0) {
          attachmentFlow.seed(notice.attachments);
        }
        restoreSeqRef.current += 1;
        setRestore({ token: restoreSeqRef.current, text: notice.text });
        return;
      case 'alreadyDrained':
        Alert.alert(stringsRef.current.chat.steerAlreadyDrained);
        return;
    }
  };

  useEffect(() => {
    // The socket calls this after paint. Refreshing it here keeps the latest
    // queue and steer handlers without putting the socket in this effect.
    outboundRef.current = (frame: ServerFrame) => {
      dispatchQueue({ type: 'frame', frame });
      const result = reduceSteer(steerRef.current, { type: 'frame', frame });
      if (result.state !== steerRef.current) {
        steerRef.current = result.state;
        setSteer(result.state);
      }
      for (const notice of result.notices) {
        applySteerNotice(notice);
      }
    };
  });

  const cancelQueued = (id: string) => {
    haptics.impact('light');
    dispatchQueue({ type: 'cancel', id });
  };

  const editQueued = (id: string) => {
    const item = queueRef.current.items.find(entry => entry.id === id);
    if (!item) {
      return;
    }
    haptics.selection();
    dispatchQueue({ type: 'cancel', id });
    if (item.attachments && item.attachments.length > 0) {
      attachmentFlow.seed(item.attachments);
    }
    restoreSeqRef.current += 1;
    setRestore({ token: restoreSeqRef.current, text: item.text });
  };

  const steerQueued = (id: string) => {
    const item = queueRef.current.items.find(entry => entry.id === id);
    const threadId = threadRef.current;
    const socket = socketRef.current;
    if (!item || !threadId || !socket) {
      return;
    }
    haptics.impact('light');
    const result = reduceSteer(steerRef.current, {
      type: 'commit',
      text: item.text,
      attachments: item.attachments,
    });
    const committed = result.notices.find(notice => notice.kind === 'committed');
    if (!committed || committed.kind !== 'committed') {
      return;
    }
    steerRef.current = result.state;
    setSteer(result.state);
    dispatchQueue({ type: 'sent', id: item.id });
    dispatch({
      type: 'steerInserted',
      clientPendingId: committed.clientPendingId,
      text: item.text,
      attachments: item.attachments,
    });
    const turnId = result.state.activeTurnId;
    const sent = socket.sendUserTurn({
      text: item.text,
      thread_id: threadId,
      attachments: item.attachments,
      delivery: 'auto',
      client_pending_id: committed.clientPendingId,
      ...(turnId ? { expected_turn_id: turnId } : {}),
    });
    if (sent) {
      return;
    }
    // The socket was down. Put the draft back; a normal send would fail the same way.
    dispatch({ type: 'steerDropped', clientPendingIds: [committed.clientPendingId] });
    const rolled = reduceSteer(steerRef.current, {
      type: 'dropPending',
      clientPendingId: committed.clientPendingId,
    });
    steerRef.current = rolled.state;
    setSteer(rolled.state);
    dispatchQueue({ type: 'prepend', text: item.text, attachments: item.attachments });
  };

  const withdrawSteer = (clientPendingId: string) => {
    const session = steerRef.current;
    const pending = session.pending.find(item => item.clientPendingId === clientPendingId);
    const threadId = threadRef.current;
    if (!pending || !threadId) {
      return;
    }
    if (!steerCanWithdraw(session, clientPendingId)) {
      Alert.alert(stringsRef.current.chat.steerPendingAck);
      return;
    }
    haptics.impact('light');
    const marked = reduceSteer(session, {
      type: 'withdrawing',
      clientPendingId,
      value: true,
    });
    steerRef.current = marked.state;
    setSteer(marked.state);
    const sent = socketRef.current?.sendFrame({
      type: 'steer_remove',
      thread_id: threadId,
      turn_id: session.activeTurnId ?? '',
      client_pending_id: pending.clientPendingId,
      pending_id: pending.pendingId,
    });
    if (sent) {
      return;
    }
    const unmarked = reduceSteer(steerRef.current, {
      type: 'withdrawing',
      clientPendingId,
      value: false,
    });
    steerRef.current = unmarked.state;
    setSteer(unmarked.state);
    Alert.alert(stringsRef.current.chat.steerPendingAck);
  };

  const decideHitl = (answer: HitlAnswer) => {
    // Device-tool approvals execute on the phone, not via server HITL resume.
    const pending = chatRef.current.hitl;
    const deviceCall = pending?.deviceCall;
    if (deviceCall) {
      dispatch({ type: 'hitlDecide' });
      if (answer.choices[HITL_PLAIN_CHOICE_KEY] === 'reject') {
        deviceTools.cancel();
      } else {
        deviceTools.approve();
      }
      return;
    }
    const pendingId = pending?.pendingId;
    const threadId = threadRef.current;
    // No real pending id → nothing actionable (fail closed).
    if (!pendingId || !threadId || decidingRef.current) {
      return;
    }
    decidingRef.current = true;
    nearBottomRef.current = true;
    setAtBottom(true);
    // One decision per action request — the server checks
    // `len(decisions) == len(action_requests)`.
    const actions = pending?.actions ?? [];
    const decisions: HitlDecision[] =
      actions.length > 0
        ? actions.map((action, index) => {
            const explicit = answer.choices[String(index)];
            if (action.name === ASK_USER_TOOL_NAME) {
              // The user may decline the question outright when the server
              // allows approve / reject for it.
              if (explicit === 'approve') {
                return { type: 'approve' };
              }
              if (explicit === 'reject') {
                return { type: 'reject' };
              }
              return { type: 'respond', message: answer.message ?? '' };
            }
            return explicit === 'approve' ? { type: 'approve' } : { type: 'reject' };
          })
        : answer.message
          ? [{ type: 'respond', message: answer.message }]
          : [
              answer.choices[HITL_PLAIN_CHOICE_KEY] === 'reject'
                ? { type: 'reject' }
                : { type: 'approve' },
            ];
    dispatch({ type: 'hitlDecide', userMessage: answer.message });
    const controller = new AbortController();
    hitlAbortRef.current = controller;
    const run = { sawTerminal: false, sawError: false };
    void (async () => {
      try {
        await new ChatApi(httpClientRef.current).resumeHitl(
          agentId,
          { thread_id: threadId, pending_id: pendingId, decisions },
          frame => {
            // Late frames after abort / unmount are ignored.
            if (controller.signal.aborted) {
              return;
            }
            if (
              frame.type === 'turn.ended' ||
              frame.type === 'done' ||
              frame.type === 'hitl_required'
            ) {
              run.sawTerminal = true;
            }
            if (frame.type === 'error') {
              run.sawError = true;
            }
            handleFrame(frame);
          },
          {
            signal: controller.signal,
            fetch: streamingFetch,
            idleTimeoutMs: HITL_IDLE_TIMEOUT_MS,
          },
        );
        if (controller.signal.aborted) {
          return;
        }
        if (!run.sawTerminal) {
          // Stream closed without a terminal frame — release the busy state.
          handleFrame({ type: 'turn_status', thread_id: threadId, active: false });
        }
        if (run.sawError) {
          // The pause expired or the resume failed: the error is on screen
          // and no card comes back. Re-read the thread so it shows what happened.
          reloadHistoryRef.current?.();
        }
      } catch (error) {
        // Unmount aborts silently.
        if (controller.signal.aborted) {
          return;
        }
        if (error instanceof ResumeStreamInterrupted) {
          if (run.sawTerminal) {
            // The turn already ended; only the connection close was messy.
            return;
          }
          // The server already resolved the pause, so the card must not come
          // back. The rest of the turn lands in the thread history.
          dispatch({
            type: 'hitlFailed',
            message: stringsRef.current.chat.hitlInterrupted,
            restore: null,
          });
          reloadHistoryRef.current?.();
          return;
        }
        // The request never reached the server's resume: restore the pending
        // so the same pause can be retried — the answer is not lost.
        dispatch({
          type: 'hitlFailed',
          message: stringsRef.current.chat.hitlFailed,
          restore: pending ?? null,
        });
      } finally {
        if (hitlAbortRef.current === controller) {
          hitlAbortRef.current = null;
        }
        decidingRef.current = false;
      }
    })();
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const near = contentOffset.y + layoutMeasurement.height >= contentSize.height - 96;
    if (!near && scrollEndTimerRef.current !== null) {
      // Mid-flight layout/animation frames while scrolling to the bottom must
      // not unpin autoscroll before the list finishes landing.
      return;
    }
    nearBottomRef.current = near;
    // Only crossing the threshold re-renders; scrolling itself does not.
    if (near !== atBottom) {
      setAtBottom(near);
    }
  };

  const onScrollBeginDrag = () => {
    if (scrollEndTimerRef.current !== null) {
      clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = null;
    }
  };

  // Expanding grows the transcript below the fold; treat it as "read to the
  // end" so the existing autoscroll brings the details into view.
  const onProcessToggle = useCallback((expanded: boolean) => {
    if (expanded) {
      nearBottomRef.current = true;
      setAtBottom(true);
    }
  }, []);

  const jumpToLatest = () => {
    haptics.impact('light');
    scrollToBottom(true);
  };

  const lastTurn = chat.turns.length > 0 ? chat.turns[chat.turns.length - 1] : null;
  const lastHitlTurnId = lastTurn?.kind === 'hitl' ? lastTurn.id : null;

  // Whenever an ask/approval card lands, scroll all the way to its bottom
  // (including Submit) after Android finishes measuring the multi-row layout.
  useEffect(() => {
    if (!lastHitlTurnId) {
      return undefined;
    }
    nearBottomRef.current = true;
    const rafId = requestAnimationFrame(() => scrollToBottom(true));
    if (hitlScrollTimerRef.current !== null) {
      clearTimeout(hitlScrollTimerRef.current);
    }
    hitlScrollTimerRef.current = setTimeout(() => {
      hitlScrollTimerRef.current = null;
      scrollToBottom(true);
    }, 150);
    return () => {
      cancelAnimationFrame(rafId);
      if (hitlScrollTimerRef.current !== null) {
        clearTimeout(hitlScrollTimerRef.current);
        hitlScrollTimerRef.current = null;
      }
    };
  }, [lastHitlTurnId, scrollToBottom]);

  const onHitlLayout = useCallback(() => {
    if (nearBottomRef.current) {
      scrollToBottom(true);
    }
  }, [scrollToBottom]);

  // The row sits above the latest answer, so its numbers must describe that
  // answer. The trace is per turn; the counters are cumulative for the thread,
  // and are the fallback when a turn left no trace.
  const traceTools = chat.trace.reduce((total, step) => total + (step.kind === 'tool' ? 1 : 0), 0);
  const traceThinking = chat.trace.reduce(
    (total, step) => total + (step.kind === 'thinking' ? 1 : 0),
    0,
  );
  const processCounts =
    chat.trace.length > 0
      ? { tools: traceTools, thinking: traceThinking }
      : { tools: chat.process.tools, thinking: chat.process.thinking };
  const processVisible = processCounts.tools + processCounts.thinking > 0;
  const showTyping =
    chat.streaming && (lastTurn === null || lastTurn.kind === 'user' || lastTurn.kind === 'hitl');
  // Once an answer or HITL card exists, the process row belongs at the start
  // of that turn; while still streaming before text arrives, the footer shows it.
  const processInFooter =
    chat.streaming && processVisible && lastTurn?.kind !== 'assistant' && lastTurn?.kind !== 'hitl';
  // Honest labeling of the answer that is currently the last row — not of
  // an error notice that happens to follow an earlier answer.
  const showAiCaption = lastTurn?.kind === 'assistant' && !chat.streaming;
  const footer =
    processInFooter || showTyping || showAiCaption ? (
      <View style={styles.footer}>
        {processInFooter ? (
          <ProcessCard
            tools={processCounts.tools}
            thinking={processCounts.thinking}
            steps={chat.trace}
            onToggle={onProcessToggle}
          />
        ) : null}
        {showTyping ? <TypingDots label={strings.chat.replying} /> : null}
        {showAiCaption ? (
          <Text style={[styles.aiCaption, { color: tokens.textTertiary }]}>
            {strings.chat.aiGenerated}
          </Text>
        ) : null}
      </View>
    ) : null;

  const renderTurn = ({ item, index }: { item: ChatTurn; index: number }) => {
    switch (item.kind) {
      case 'user':
        return (
          <UserTurnItem
            text={item.text}
            attachments={item.attachments}
            agentId={agentId}
            access={fileAccess}
            onOpenImage={setViewerImage}
            withdrawLabel={item.steerPending ? strings.chat.steerWithdraw : undefined}
            onWithdraw={
              item.steerPending ? () => withdrawSteer(item.id.slice('steer:'.length)) : undefined
            }
          />
        );
      case 'error': {
        const retryText = item.retryText;
        return (
          <ErrorTurnItem
            text={item.text}
            retryLabel={strings.chat.retrySend}
            onRetry={
              retryText !== undefined
                ? () => retrySend(retryText, item.retryAttachments)
                : undefined
            }
          />
        );
      }
      case 'hitl': {
        const card = (
          <HitlCard
            summary={item.summary}
            detail={item.detail}
            actionType={item.actionType}
            questions={item.questions}
            allowedDecisions={item.allowedDecisions}
            actions={item.actions}
            approveLabel={strings.chat.hitlApprove}
            rejectLabel={strings.chat.hitlReject}
            submitLabel={strings.chat.hitlSubmit}
            multiSelectHint={strings.chat.hitlMultiSelect}
            answerPlaceholder={strings.chat.hitlAnswerPlaceholder}
            onDecide={decideHitl}
            onCardLayout={onHitlLayout}
          />
        );
        if (!item.process) {
          return card;
        }
        return (
          <View style={styles.assistantBlock}>
            <ProcessCard
              tools={item.process.tools}
              thinking={item.process.thinking}
              steps={item.process.steps}
              onToggle={onProcessToggle}
            />
            {card}
          </View>
        );
      }
      case 'assistant': {
        const isLast = index === chat.turns.length - 1;
        // Only the newest answer can be re-asked: the server appends a turn
        // rather than replacing one, so an older swap would read as a fork.
        const prompt = isLast ? promptBefore(chat.turns, index) : null;
        return (
          <AssistantTurnItem
            text={item.text}
            streaming={chat.streaming && isLast}
            mdStyles={mdStyles}
            mdRules={mdRules}
            onLinkPress={onMarkdownLink}
            process={item.process}
            onProcessToggle={onProcessToggle}
            onRegenerate={prompt ? () => retrySend(prompt.text, prompt.attachments) : undefined}
            files={item.files}
            fileAccess={fileAccess}
            onOpenImage={setViewerImage}
          />
        );
      }
    }
  };

  // Only an abnormal connection earns a subtitle: the signed-in account is
  // not conversation context, and a healthy link needs no announcement.
  // A blip that recovers within the grace window is not an outage either —
  // flashing "reconnecting" on every one-second recovery is what makes a
  // working connection read as unstable. Auth loss shows at once: it needs
  // the user to act.
  const connectionIssue = useDelayedFlag(
    connection === 'reconnecting' || connection === 'closed',
    3_000,
  );
  const headerSubtitle = useMemo(() => {
    if (connection === 'unauthorized') {
      return strings.chat.disconnected;
    }
    if (!connectionIssue) {
      return undefined;
    }
    return connection === 'reconnecting' ? strings.chat.reconnecting : strings.chat.disconnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, connectionIssue]);

  return (
    <View style={[styles.screen, { backgroundColor: tokens.bg }]}>
      <SafeAreaView edges={TOP_EDGES} style={styles.safe}>
        {/* The composer rests above the tab bar and rides the keyboard. */}
        <KeyboardInsetView
          restingInset={tabBarFootprint}
          gap={layout.keyboardGap}
          style={styles.fill}
        >
          <ScreenHeader
            title={params.title ?? internalPrompt ?? strings.chat.agentName}
            subtitle={headerSubtitle}
            onMenu={openDrawer}
            onCompose={() => {
              haptics.selection();
              markFreshChatRise();
              navigation.setOptions?.({ animation: 'none' });
              if (router.canGoBack()) {
                router.dismissTo('/chat');
              } else {
                router.replace('/chat');
              }
            }}
          />
          <View style={styles.listWrap}>
            <FlatList
              contentInsetAdjustmentBehavior="automatic"
              ref={scrollRef}
              data={chat.turns}
              keyExtractor={turnKey}
              renderItem={renderTurn}
              ItemSeparatorComponent={TurnSeparator}
              ListFooterComponent={footer ?? undefined}
              onScroll={onScroll}
              onScrollBeginDrag={onScrollBeginDrag}
              scrollEventThrottle={16}
              onContentSizeChange={(_width, height) => {
                contentHeightRef.current = height;
                if (nearBottomRef.current) {
                  scrollToBottom(true, height);
                }
              }}
              style={styles.scroll}
              contentContainerStyle={styles.content}
              // Drag the transcript to put the keyboard away, as in Messages.
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              showsHorizontalScrollIndicator={false}
            />
            {!atBottom && chat.turns.length > 0 ? (
              <Animated.View
                entering={reduceMotion ? JUMP_ENTER_REDUCED : JUMP_ENTER}
                exiting={reduceMotion ? JUMP_EXIT_REDUCED : JUMP_EXIT}
                style={styles.jumpWrap}
              >
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={strings.chat.jumpToLatest}
                  testID="chat-jump-latest"
                  scaleTo={0.92}
                  // 36pt disc + 4pt slop on each side = the 44pt target.
                  hitSlop={4}
                  onPress={jumpToLatest}
                  style={[
                    styles.jump,
                    {
                      backgroundColor: tokens.surface,
                      borderColor: tokens.borderSubtle,
                      shadowColor: tokens.shadow,
                    },
                  ]}
                >
                  <ChevronDown size={20} color={tokens.textSecondary} />
                </PressableScale>
              </Animated.View>
            ) : null}
          </View>
          <View style={styles.inputWrap}>
            <QueuedDrafts
              items={queue.items}
              title={strings.chat.queued}
              steerLabel={strings.chat.steer}
              editLabel={strings.chat.steerEdit}
              cancelLabel={strings.chat.queuedCancel}
              onSteer={steerQueued}
              onEdit={editQueued}
              onCancel={cancelQueued}
            />
            {connection === 'closed' && connectionIssue ? (
              <Animated.View
                entering={reduceMotion ? undefined : NOTICE_ENTER}
                exiting={reduceMotion ? undefined : NOTICE_EXIT}
                style={[
                  styles.reconnectBar,
                  { backgroundColor: tokens.overlaySubtle, borderColor: tokens.borderSubtle },
                ]}
              >
                <Text style={[styles.reconnectText, { color: tokens.textSecondary }]}>
                  {strings.chat.disconnected}
                </Text>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={strings.chat.reconnect}
                  testID="chat-reconnect"
                  onPress={reconnect}
                  style={[styles.errorAction, { backgroundColor: tokens.surface }]}
                >
                  <Text style={[styles.errorActionLabel, { color: tokens.textPrimary }]}>
                    {strings.chat.reconnect}
                  </Text>
                </PressableScale>
              </Animated.View>
            ) : null}
            <ChatInput
              onSend={submitComposer}
              onPickImages={attachmentFlow.pick}
              pendingAttachments={attachmentFlow.pending}
              onRemovePending={attachmentFlow.remove}
              onStop={stop}
              streaming={chat.streaming || chat.stopRequested}
              initialText={draftText ?? undefined}
              restoreToken={restore?.token ?? 0}
              restoreText={restore?.text ?? ''}
              canSend={connection !== 'unauthorized'}
            />
          </View>
        </KeyboardInsetView>
      </SafeAreaView>
      {viewerImage ? (
        <ImageViewer key={viewerImage.uri} image={viewerImage} onClose={closeViewer} />
      ) : null}
    </View>
  );
}

/** True once `active` has held for `delayMs`; resets the moment it clears. */
function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const timer = setTimeout(() => setHeld(true), delayMs);
    return () => {
      clearTimeout(timer);
      setHeld(false);
    };
  }, [active, delayMs]);
  return active && held;
}

/** The user turn an answer replies to; null when the history starts mid-way. */
function promptBefore(
  turns: ChatTurn[],
  index: number,
): Extract<ChatTurn, { kind: 'user' }> | null {
  const previous = turns[index - 1];
  return previous?.kind === 'user' ? previous : null;
}

// Completed turns keep their object identity across flushes, so these
// memoized items skip re-rendering while the streaming tail updates.
const UserTurnItem = memo(function UserTurnItem({
  text,
  attachments,
  agentId,
  access,
  onOpenImage,
  withdrawLabel,
  onWithdraw,
}: {
  text: string;
  attachments?: TurnAttachment[];
  agentId: string;
  access: FileAccess | null;
  onOpenImage: (image: ViewerImage) => void;
  withdrawLabel?: string;
  onWithdraw?: () => void;
}) {
  const { tokens: t } = useTheme();
  const images: BubbleImage[] = [];
  const names: string[] = [];
  const files: ChatFile[] = [];
  for (const attachment of attachments ?? []) {
    const label = attachment.filename ?? attachment.workspace_path;
    if (attachment.type === 'image') {
      const local = attachment.local_uri;
      if (local) {
        images.push({ uri: local, label });
        continue;
      }
      if (access) {
        const relative =
          attachment.url ??
          mediaPreviewPath(agentId, attachment.workspace_path, attachment.media_type);
        const path = relative.startsWith('/') ? relative : `/${relative}`;
        const file: ChatFile = {
          key: `path:${attachment.workspace_path}`,
          name: attachment.filename ?? '',
          kind: 'image',
          url: path,
          ...(attachment.media_type ? { mime: attachment.media_type } : {}),
        };
        images.push({
          uri: serverUrl(access.baseUrl, path),
          headers: access.headers,
          label,
          source: fileSourceFor(file, access),
        });
        continue;
      }
    }
    const file = access ? chatFileFromUserAttachment(agentId, attachment) : null;
    if (file) {
      files.push(file);
    } else {
      names.push(label);
    }
  }
  const showBubble = text.length > 0 || images.length > 0 || names.length > 0;
  return (
    <View style={styles.userTurn}>
      {showBubble ? (
        <UserBubble
          text={text}
          images={images.length > 0 ? images : undefined}
          attachmentNames={names.length > 0 ? names : undefined}
          onPressImage={onOpenImage}
        />
      ) : null}
      {access && files.length > 0 ? (
        <View style={styles.userFiles}>
          {files.map(file => (
            <FileCard key={file.key} file={file} access={access} />
          ))}
        </View>
      ) : null}
      {onWithdraw && withdrawLabel ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={withdrawLabel}
          testID="chat-steer-withdraw"
          onPress={onWithdraw}
          style={styles.withdraw}
        >
          <Text style={[styles.withdrawLabel, { color: t.accent }]}>{withdrawLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
});

const AssistantTurnItem = memo(function AssistantTurnItem({
  text,
  streaming,
  mdStyles,
  mdRules,
  onLinkPress,
  process,
  onProcessToggle,
  onRegenerate,
  files,
  fileAccess,
  onOpenImage,
}: {
  text: string;
  streaming: boolean;
  mdStyles: Record<string, object>;
  mdRules: MdRules;
  onLinkPress: (url: string) => boolean;
  /** How this answer was produced — shown above it, not after it. */
  process?: { tools: number; thinking: number; steps: ProcessStep[] };
  onProcessToggle?: (expanded: boolean) => void;
  /** Re-asks the same prompt; only the newest answer offers it. */
  onRegenerate?: () => void;
  /** Files the assistant sent with this answer. */
  files?: ChatFile[];
  fileAccess: FileAccess | null;
  onOpenImage: (image: ViewerImage) => void;
}) {
  const { tokens: t } = useTheme();
  const { t: strings } = useI18n();
  const [copied, setCopied] = useState(false);

  // Copy the source, not the rendering: pasting it back keeps the markdown.
  const copy = useCallback(() => {
    void copyText(text).then(done => {
      if (!done) {
        return;
      }
      haptics.selection();
      setCopied(true);
    });
  }, [text]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);

  const showActions = !streaming && text.trim().length > 0;

  return (
    <View style={styles.assistantBlock}>
      {process ? (
        <ProcessCard
          tools={process.tools}
          thinking={process.thinking}
          steps={process.steps}
          onToggle={onProcessToggle}
        />
      ) : null}
      {text || streaming ? (
        <Markdown style={mdStyles} rules={mdRules} onLinkPress={onLinkPress} markdownit={mdParser}>
          {streaming ? `${balanceStreamingMarkdown(text)} ▍` : text}
        </Markdown>
      ) : null}
      {files && files.length > 0 && fileAccess ? (
        <AssistantFiles files={files} access={fileAccess} onOpenImage={onOpenImage} />
      ) : null}
      {showActions ? (
        <View style={styles.replyActions}>
          <IconButton
            label={copied ? strings.chat.copied : strings.chat.copyReply}
            testID="reply-copy"
            size={36}
            onPress={copy}
          >
            {copied ? (
              <Check size={19} color={t.textTertiary} />
            ) : (
              <Copy size={19} color={t.textTertiary} />
            )}
          </IconButton>
          {onRegenerate ? (
            <IconButton
              label={strings.chat.regenerate}
              testID="reply-regenerate"
              size={36}
              onPress={() => {
                haptics.impact('light');
                onRegenerate();
              }}
            >
              <RefreshCw size={19} color={t.textTertiary} />
            </IconButton>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const ErrorTurnItem = memo(function ErrorTurnItem({
  text,
  retryLabel,
  onRetry,
}: {
  text: string;
  retryLabel: string;
  onRetry?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.errorCard,
        { backgroundColor: tokens.overlaySubtle, borderColor: tokens.borderSubtle },
      ]}
    >
      <Text style={[styles.errorText, { color: tokens.textSecondary }]}>{text}</Text>
      {onRetry ? (
        <PressableScale
          accessibilityRole="button"
          testID="chat-retry-send"
          onPress={onRetry}
          style={[styles.errorAction, { backgroundColor: tokens.surface }]}
        >
          <Text style={[styles.errorActionLabel, { color: tokens.textPrimary }]}>{retryLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
});

const HitlCard = memo(function HitlCard({
  summary,
  detail,
  actionType,
  questions,
  allowedDecisions,
  actions,
  approveLabel,
  rejectLabel,
  submitLabel,
  multiSelectHint,
  answerPlaceholder,
  onDecide,
  onCardLayout,
}: {
  summary: string;
  detail?: string;
  actionType?: 'question' | 'approval';
  questions?: HitlCardQuestion[];
  allowedDecisions?: HitlDecisionType[];
  actions?: HitlActionSpec[];
  approveLabel: string;
  rejectLabel: string;
  submitLabel: string;
  multiSelectHint: string;
  answerPlaceholder: string;
  onDecide: (answer: HitlAnswer) => void;
  onCardLayout?: () => void;
}) {
  const { tokens } = useTheme();
  const list = questions ?? [];
  const [picks, setPicks] = useState<(string[] | null)[]>(() => list.map(() => null));
  const [texts, setTexts] = useState<string[]>(() => list.map(() => ''));
  const [customText, setCustomText] = useState('');
  const [choices, setChoices] = useState<Record<string, HitlChoice>>({});

  const showQuestionFlow = actionType === 'question' && list.length > 0;
  const singleQuestion = list.length === 1;
  const firstHasOptions = (list[0]?.options?.length ?? 0) > 0;

  // Every action request needs a decision of its own — the server checks
  // `len(decisions) == len(action_requests)`. Keep each action's original
  // index so duplicate tool names never share a choice slot.
  const indexedActions = (actions ?? []).map((action, index) => ({ action, index }));
  const decisionRows = indexedActions.filter(
    ({ action }) =>
      action.name !== ASK_USER_TOOL_NAME ||
      action.allowedDecisions.includes('approve') ||
      action.allowedDecisions.includes('reject'),
  );
  const nameCounts = new Map<string, number>();
  for (const { action } of decisionRows) {
    nameCounts.set(action.name, (nameCounts.get(action.name) ?? 0) + 1);
  }
  const requiredDecisionRows = decisionRows.filter(
    ({ action }) => action.name !== ASK_USER_TOOL_NAME,
  );
  const askRows = decisionRows.filter(({ action }) => action.name === ASK_USER_TOOL_NAME);
  const askOverridden = askRows.some(({ index }) => choices[String(index)] !== undefined);
  const questionsRequired = !askOverridden;

  // One single-select question with no sibling decision rows → tapping an option
  // submits immediately; typing a custom answer reveals an inline send button.
  const fastPath =
    showQuestionFlow &&
    singleQuestion &&
    firstHasOptions &&
    !list[0]?.multiSelect &&
    decisionRows.length === 0;

  // A pause with one plain action request is decided in a single tap, as
  // before. Several action requests need one choice each, then a send.
  const immediateDecision = !showQuestionFlow && decisionRows.length === 1;
  const needsSubmitButton =
    (showQuestionFlow && !fastPath) || (!showQuestionFlow && decisionRows.length > 1);

  const answers: string[] = [];
  let questionsComplete = true;
  list.forEach((question, index) => {
    const hasOptions = (question.options?.length ?? 0) > 0;
    if (hasOptions) {
      const chosen = picks[index] ?? [];
      const customTrimmed = singleQuestion ? customText.trim() : '';
      if (question.multiSelect) {
        const combined = customTrimmed.length > 0 ? [...chosen, customTrimmed] : chosen;
        if (combined.length === 0) {
          questionsComplete = false;
          answers.push('');
          return;
        }
        answers.push(combined.join(', '));
        return;
      }
      if (customTrimmed.length > 0) {
        answers.push(customTrimmed);
        return;
      }
      if (chosen.length === 0) {
        questionsComplete = false;
        answers.push('');
        return;
      }
      answers.push(chosen[0]);
      return;
    }
    const text = (texts[index] ?? '').trim();
    if (text.length === 0) {
      questionsComplete = false;
      answers.push('');
      return;
    }
    answers.push(text);
  });

  const rowsComplete = requiredDecisionRows.every(
    ({ index }) => choices[String(index)] !== undefined,
  );
  const canSubmit = rowsComplete && (!questionsRequired || questionsComplete);

  const clearAskChoices = () => {
    if (askRows.length === 0) {
      return;
    }
    setChoices(prev => {
      let changed = false;
      const next = { ...prev };
      for (const { index } of askRows) {
        const key = String(index);
        if (key in next) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const submit = () => {
    if (!canSubmit) {
      return;
    }
    haptics.impact('light');
    onDecide({
      message: !askOverridden && answers.length > 0 ? formatHitlAnswers(answers) : undefined,
      choices,
    });
  };

  const pickOption = (questionIndex: number, label: string, multi: boolean) => {
    haptics.impact('light');
    clearAskChoices();
    if (multi) {
      setPicks(prev => {
        const next = [...prev];
        const current = next[questionIndex] ?? [];
        next[questionIndex] = current.includes(label)
          ? current.filter(item => item !== label)
          : [...current, label];
        return next;
      });
      return;
    }
    if (singleQuestion) {
      setCustomText('');
    }
    if (fastPath) {
      // One question, one choice — the tap is the answer.
      onDecide({ message: label, choices: {} });
      return;
    }
    setPicks(prev => {
      const next = [...prev];
      next[questionIndex] = [label];
      return next;
    });
  };

  const setChoice = (index: number, isAskAction: boolean, choice: HitlChoice) => {
    haptics.impact('light');
    if (immediateDecision) {
      // One action request — the tap is the decision.
      onDecide({ choices: { [String(index)]: choice } });
      return;
    }
    setChoices(prev => {
      const key = String(index);
      const next = { ...prev };
      if (isAskAction && next[key] === choice) {
        delete next[key];
      } else {
        next[key] = choice;
      }
      return next;
    });
  };

  const showApprove = !allowedDecisions || allowedDecisions.includes('approve');
  const showReject = !allowedDecisions || allowedDecisions.includes('reject');
  const plainApproval = !showQuestionFlow && decisionRows.length === 0;

  return (
    <View
      onLayout={onCardLayout}
      style={[
        styles.hitlCard,
        { backgroundColor: tokens.surface, borderColor: tokens.borderSubtle },
      ]}
    >
      {!showQuestionFlow ? (
        <>
          <Text style={[styles.hitlSummary, { color: tokens.textPrimary }]}>{summary}</Text>
          {detail ? (
            <Text style={[styles.hitlDetail, { color: tokens.textSecondary }]}>{detail}</Text>
          ) : null}
        </>
      ) : null}

      {showQuestionFlow ? (
        <View style={styles.hitlQuestionSection}>
          {list.map((question, questionIndex) => {
            const hasOptions = (question.options?.length ?? 0) > 0;
            const chosen = picks[questionIndex] ?? [];
            return (
              <View key={`q-${questionIndex}`} style={styles.hitlQuestionItem}>
                {question.header ? (
                  <Text
                    style={[styles.hitlQuestionHeader, { color: tokens.textTertiary }]}
                    numberOfLines={1}
                  >
                    {question.header}
                  </Text>
                ) : null}
                <Text style={[styles.hitlQuestionText, { color: tokens.textPrimary }]}>
                  {question.question}
                </Text>
                {question.multiSelect ? (
                  <Text style={[styles.hitlQuestionHint, { color: tokens.textTertiary }]}>
                    {multiSelectHint}
                  </Text>
                ) : null}
                {hasOptions ? (
                  <View style={styles.hitlOptionsList}>
                    {question.options?.map((option, optionIndex) => {
                      const active = chosen.includes(option.label);
                      return (
                        <PressableScale
                          key={`opt-${questionIndex}-${optionIndex}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          testID={`hitl-option-${questionIndex}-${optionIndex}`}
                          scaleTo={0.98}
                          onPress={() =>
                            pickOption(questionIndex, option.label, !!question.multiSelect)
                          }
                          style={[
                            styles.hitlOptionButton,
                            {
                              backgroundColor: active ? tokens.accent : tokens.overlaySubtle,
                              borderColor: active ? tokens.accent : tokens.borderSubtle,
                            },
                          ]}
                        >
                          <View style={styles.hitlOptionRow}>
                            <View style={styles.hitlOptionCopy}>
                              <Text
                                style={[
                                  styles.hitlOptionLabel,
                                  { color: active ? tokens.textInverse : tokens.textPrimary },
                                ]}
                              >
                                {option.label}
                              </Text>
                              {option.description ? (
                                <Text
                                  style={[
                                    styles.hitlOptionDesc,
                                    { color: active ? tokens.textInverse : tokens.textSecondary },
                                  ]}
                                >
                                  {option.description}
                                </Text>
                              ) : null}
                            </View>
                            {active ? <Check size={16} color={tokens.textInverse} /> : null}
                          </View>
                        </PressableScale>
                      );
                    })}
                  </View>
                ) : (
                  <View
                    style={[
                      styles.hitlInputRow,
                      {
                        backgroundColor: tokens.overlaySubtle,
                        borderColor: tokens.borderSubtle,
                      },
                    ]}
                  >
                    <TextInput
                      style={[styles.hitlTextInput, { color: tokens.textPrimary }]}
                      value={texts[questionIndex] ?? ''}
                      onChangeText={value => {
                        clearAskChoices();
                        setTexts(prev => {
                          const next = [...prev];
                          next[questionIndex] = value.slice(0, HITL_MESSAGE_MAX);
                          return next;
                        });
                      }}
                      placeholder={answerPlaceholder}
                      placeholderTextColor={tokens.textTertiary}
                      selectionColor={tokens.accent}
                      returnKeyType={singleQuestion && decisionRows.length === 0 ? 'send' : 'done'}
                      maxLength={HITL_MESSAGE_MAX}
                      onSubmitEditing={
                        singleQuestion && decisionRows.length === 0 ? submit : undefined
                      }
                    />
                  </View>
                )}
              </View>
            );
          })}

          {/* A single question with options also accepts a typed answer. */}
          {singleQuestion && firstHasOptions ? (
            <View
              style={[
                styles.hitlInputRow,
                {
                  backgroundColor: tokens.overlaySubtle,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <TextInput
                style={[styles.hitlTextInput, { color: tokens.textPrimary }]}
                value={customText}
                onChangeText={value => {
                  const clipped = value.slice(0, HITL_MESSAGE_MAX);
                  clearAskChoices();
                  setCustomText(clipped);
                  if (!list[0]?.multiSelect && clipped.trim().length > 0) {
                    setPicks(prev => {
                      if (!prev[0]) {
                        return prev;
                      }
                      const next = [...prev];
                      next[0] = null;
                      return next;
                    });
                  }
                }}
                placeholder={answerPlaceholder}
                placeholderTextColor={tokens.textTertiary}
                selectionColor={tokens.accent}
                returnKeyType={decisionRows.length === 0 ? 'send' : 'done'}
                maxLength={HITL_MESSAGE_MAX}
                onSubmitEditing={decisionRows.length === 0 ? submit : undefined}
              />
              {fastPath && customText.trim().length > 0 && canSubmit ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={submitLabel}
                  testID="hitl-custom-send"
                  hitSlop={6}
                  onPress={submit}
                  style={[styles.hitlSendButton, { backgroundColor: tokens.accent }]}
                >
                  <ArrowUp size={16} color={tokens.textInverse} />
                </PressableScale>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {decisionRows.length > 0 ? (
        <View style={styles.hitlDecisionRows}>
          {decisionRows.map(({ action, index }) => {
            const selected = choices[String(index)];
            const isAskAction = action.name === ASK_USER_TOOL_NAME;
            const duplicateName = (nameCounts.get(action.name) ?? 0) > 1;
            const idPrefix = duplicateName
              ? `hitl-action-${action.name}-${index}`
              : `hitl-action-${action.name}`;
            const rejectSelected = !immediateDecision && selected === 'reject';
            const approveSelected = immediateDecision || selected === 'approve';
            return (
              <View key={`action-${index}`} style={styles.hitlDecisionRow}>
                <Text style={[styles.hitlDecisionName, { color: tokens.textSecondary }]}>
                  {action.name}
                </Text>
                <View style={styles.hitlActions}>
                  {action.allowedDecisions.includes('reject') ? (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityState={
                        immediateDecision ? undefined : { selected: rejectSelected }
                      }
                      testID={`${idPrefix}-reject`}
                      onPress={() => setChoice(index, isAskAction, 'reject')}
                      style={[
                        styles.hitlButton,
                        {
                          backgroundColor: rejectSelected ? tokens.danger : tokens.overlaySubtle,
                          borderColor: rejectSelected ? tokens.danger : tokens.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.hitlButtonLabel,
                          { color: rejectSelected ? tokens.textInverse : tokens.textPrimary },
                        ]}
                      >
                        {rejectLabel}
                      </Text>
                    </PressableScale>
                  ) : null}
                  {action.allowedDecisions.includes('approve') ? (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityState={
                        immediateDecision ? undefined : { selected: approveSelected }
                      }
                      testID={`${idPrefix}-approve`}
                      onPress={() => setChoice(index, isAskAction, 'approve')}
                      style={[
                        styles.hitlButton,
                        {
                          backgroundColor: approveSelected ? tokens.accent : tokens.overlaySubtle,
                          borderColor: approveSelected ? tokens.accent : tokens.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.hitlButtonLabel,
                          { color: approveSelected ? tokens.textInverse : tokens.textPrimary },
                        ]}
                      >
                        {approveLabel}
                      </Text>
                    </PressableScale>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {needsSubmitButton ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSubmit }}
          testID="hitl-submit"
          disabled={!canSubmit}
          onPress={submit}
          style={[
            styles.hitlSubmitButton,
            { backgroundColor: canSubmit ? tokens.accent : tokens.overlaySubtle },
          ]}
        >
          <Text
            style={[
              styles.hitlSubmitLabel,
              { color: canSubmit ? tokens.textInverse : tokens.textTertiary },
            ]}
          >
            {submitLabel}
          </Text>
        </PressableScale>
      ) : null}

      {plainApproval ? (
        <View style={styles.hitlActions}>
          {showReject ? (
            <PressableScale
              accessibilityRole="button"
              testID="hitl-reject"
              onPress={() => {
                haptics.impact('light');
                onDecide({ choices: { [HITL_PLAIN_CHOICE_KEY]: 'reject' } });
              }}
              style={[
                styles.hitlButton,
                { backgroundColor: tokens.overlaySubtle, borderColor: tokens.borderSubtle },
              ]}
            >
              <Text style={[styles.hitlButtonLabel, { color: tokens.textPrimary }]}>
                {rejectLabel}
              </Text>
            </PressableScale>
          ) : null}
          {showApprove ? (
            <PressableScale
              accessibilityRole="button"
              testID="hitl-approve"
              onPress={() => {
                haptics.impact('light');
                onDecide({ choices: { [HITL_PLAIN_CHOICE_KEY]: 'approve' } });
              }}
              style={[
                styles.hitlButton,
                { backgroundColor: tokens.accent, borderColor: tokens.accent },
              ]}
            >
              <Text style={[styles.hitlButtonLabel, { color: tokens.textInverse }]}>
                {approveLabel}
              </Text>
            </PressableScale>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

function turnKey(turn: ChatTurn): string {
  return turn.id;
}

function TurnSeparator() {
  return <View style={styles.turnSeparator} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  safe: { flex: 1, paddingTop: 0 },
  fill: { flex: 1 },
  scroll: { flex: 1 },
  listWrap: {
    flex: 1,
  },
  jumpWrap: {
    position: 'absolute',
    right: layout.screenMargin,
    // Just clear of the composer below it.
    bottom: 12,
  },
  jump: {
    width: 36,
    height: 36,
    borderRadius: 18,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 8,
    elevation: 3,
  },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: 24,
    paddingBottom: 24,
  },
  turnSeparator: { height: 20 },
  footer: { gap: 20, marginTop: 20 },
  aiCaption: { ...typeScale.caption1, textAlign: 'center', paddingTop: 4 },
  assistantBlock: {
    alignSelf: 'stretch',
  },
  userTurn: {
    alignSelf: 'stretch',
    gap: 8,
  },
  userFiles: {
    alignSelf: 'flex-end',
    width: '82%',
    maxWidth: 320,
    gap: 8,
  },
  withdraw: {
    alignSelf: 'flex-end',
    minHeight: layout.hitTarget,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  withdrawLabel: {
    ...typeScale.footnote,
  },
  // The copy glyph sits on the message's leading edge, pulled left by half its
  // padding so the icon — not the 44pt target — lines up with the prose.
  replyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    marginLeft: -8,
  },
  inputWrap: { paddingHorizontal: layout.screenMargin },
  errorCard: {
    alignSelf: 'stretch',
    gap: 10,
    padding: 14,
    borderRadius: radius.pill,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
  },
  errorText: { ...typeScale.subheadline },
  reconnectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: radius.pill,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
  },
  reconnectText: { ...typeScale.subheadline, flex: 1 },
  errorAction: {
    alignSelf: 'flex-start',
    minHeight: layout.hitTarget,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorActionLabel: { ...typeScale.headline },
  hitlCard: {
    alignSelf: 'stretch',
    gap: 12,
    padding: 14,
    borderRadius: radius.card,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hitlSummary: { ...typeScale.reading },
  hitlDetail: { ...typeScale.footnote },
  hitlQuestionSection: { gap: 14 },
  hitlQuestionItem: { gap: 8 },
  hitlQuestionHeader: { ...typeScale.caption1 },
  hitlQuestionText: { ...typeScale.reading },
  hitlQuestionHint: { ...typeScale.caption2 },
  hitlOptionsList: { gap: 8 },
  hitlOptionButton: {
    minHeight: layout.hitTarget,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.input,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  hitlOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hitlOptionCopy: {
    flex: 1,
  },
  hitlOptionLabel: { ...typeScale.headline },
  hitlOptionDesc: { ...typeScale.caption1, marginTop: 2 },
  hitlInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: layout.hitTarget,
    borderRadius: radius.input,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 6,
  },
  hitlTextInput: {
    flex: 1,
    minHeight: layout.hitTarget,
    ...typeScale.body,
    paddingVertical: 0,
  },
  hitlSendButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    ...continuousCorners,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hitlSubmitButton: {
    alignSelf: 'flex-end',
    minHeight: layout.hitTarget,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    ...continuousCorners,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hitlSubmitLabel: { ...typeScale.headline },
  hitlDecisionRows: { gap: 10 },
  hitlDecisionRow: { gap: 8 },
  hitlDecisionName: { ...typeScale.footnote },
  hitlActions: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  hitlButton: {
    minHeight: layout.hitTarget,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hitlButtonLabel: { ...typeScale.headline },
});
