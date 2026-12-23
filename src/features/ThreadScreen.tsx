import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
} from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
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
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  useReducedMotion,
} from 'react-native-reanimated';
import {
  Check,
  ChevronDown,
  Copy,
  GitFork,
  RefreshCw,
  Share,
  Square,
  Volume2,
} from 'lucide-react-native';
import { ReplyMarkdown, type ReplyMarkdownStyles } from '@/components/ReplyMarkdown';

import { ChatScreenHeader } from '@/features/ChatScreenHeader';
import { TOP_EDGES } from '@/platform/screen-header';
import { useContentBottomInset } from '@/platform/content-inset';
import { ChatInput, type ChatInputHandle } from '@/components/ChatInput';
import { AgentRuntimeBanner } from '@/components/AgentRuntimeBanner';
import { ChatSkeleton, EmptyState } from '@/components/ListStates';
import {
  CitationChips,
  ProcessCard,
  SpeakerLabel,
  type BubbleImage,
} from '@/components/ChatPieces';
import { IconButton } from '@/components/IconButton';
import { PlanReadyCard } from '@/components/PlanReadyCard';
import { PressableScale } from '@/components/PressableScale';
import { TypingDots } from '@/components/TypingDots';
import { mediaPreviewPath } from '@/core/api/attachments';
import { ChatApi, ResumeStreamInterrupted, type HitlDecision } from '@/core/api/chat';
import { OctopApiError } from '@/core/api/errors';
import { processCountsFromHistory, ThreadsApi, type ForkRequest } from '@/core/api/threads';
import type {
  ConversationMode,
  HistoryMessage,
  HitlRequest,
  ServerFrame,
  TurnAttachment,
} from '@/core/api/types';
import { isAgentUnavailableCode } from '@/core/agent-runtime';
import {
  createThreadSocket,
  type ChatSocket,
  type ChatConnectionStatus,
} from '@/core/chat/chat-socket';
import { ThreadOutbox } from '@/core/chat/thread-outbox';
import { readSettledPage, settledHistory } from '@/core/chat/settled-history';
import { QueuedDrafts } from '@/components/QueuedDrafts';
import { streamingFetch } from '@/platform/streaming-fetch';
import { chatFileFromFrame } from '@/core/chat/chat-files';
import { UserPromptCard } from '@/components/UserPromptCard';
import { ThreadOutlineDrawer } from '@/components/ThreadOutlineDrawer';
import { ImageViewer } from '@/components/ImageViewer';
import { AgentAvatar } from '@/components/AgentAvatar';
import { AssistantFiles } from '@/components/ChatFiles';
import { StreamWait } from '@/features/StreamWait';
import { forkRequest } from '@/core/chat/fork';
import {
  historyRetryDelay,
  hitlFromHistory,
  normalizeHistoryPage,
  reconciledHistoryPage,
  type HistorySnapshot,
} from '@/core/chat/history-load';
import { canExportReply } from '@/core/chat/export-content';
import {
  activeOutlineTurnId,
  buildOutlineEntries,
  type OutlineEntry,
} from '@/core/chat/outline-turns';
import { stripCitationMarkers, type KnowledgeCitation } from '@/core/chat/knowledge-citations';
import {
  isBypassPolicy,
  nextSessionPolicy,
  parseHitlSessionPolicy,
  sessionApprovalTools,
  ASK_POLICY,
  type HitlSessionChoice,
  type HitlSessionPolicy,
} from '@/core/chat/hitl-policy';
import { emptyProcessCounts } from '@/core/chat/process-counts';
import { createReplyHapticTracker, type ReplyHaptic } from '@/core/chat/reply-haptics';
import { chatTextScale } from '@/core/chat-preferences';
import { approvalForThread } from '@/core/device-approval-queue';
import { draftKey, editReplacesDraft } from '@/core/drafts';
import {
  HISTORY_PAGE_SIZE,
  joinHistoryRows,
  nextHistoryOffset,
  OLDER_PAGE_HOPS,
  olderHistoryRows,
  replayTurnsFromHistory,
} from '@/core/chat/history-paging';
import { stepsFromHistory, type ProcessStep } from '@/core/chat/process-steps';
import {
  endsStopWait,
  initialChatTurnState,
  reduceChatTurn,
  type ChatTurn,
  type HitlActionSpec,
  type HitlCallView,
  type HitlCardQuestion,
  type HitlDecisionType,
} from '@/core/chat/turn-reducer';
import { liveThreadActivity, type ThreadActivity } from '@/core/chat/thread-activity';
import { speakableText } from '@/core/speech/speakable-text';
import {
  parseConversationMode,
  pendingPlanFromDone,
  showPlanReady,
} from '@/core/composer/conversation-mode';
import { useAppShell } from '@/features/app-shell';
import { useAuth } from '@/features/auth';
import { useChatPreferences } from '@/features/chat-preferences-context';
import { useAgentRuntime } from '@/features/useAgentRuntime';
import { HitlCallSummary, HitlPolicyNotice, HitlSessionChoices } from '@/features/chat-hitl';
import { HitlQuestionStepper } from '@/features/chat-question-card';
import { useNotifications } from '@/features/notifications-context';
import { useDeviceTools } from '@/features/device-tools-context';
import { markFreshChatRise } from '@/features/chat-entry';
import { takeChatHandoff } from '@/features/chat-handoff';
import { useImageAttachments } from '@/features/useImageAttachments';
import { useThreadShare } from '@/features/useThreadShare';
import { useReplyExport } from '@/features/useReplyExport';
import { useToolLabel } from '@/features/tool-labels';
import { stopReadAloud, useReadAloud, type ReadAloudPhase } from '@/features/read-aloud';
import { VoiceModeScreen } from '@/features/VoiceModeScreen';
import { useTransitionGate, type TransitionAwareNavigation } from '@/features/use-transition-gate';
import { ComposerOptionsBar } from '@/features/ComposerOptionsBar';
import { useComposerContext } from '@/features/useComposerContext';
import { useConversationMode } from '@/features/useConversationMode';
import { useKnowledgeChoice } from '@/features/useKnowledgeChoice';
import { useModelChoice } from '@/features/useModelChoice';
import { useI18n } from '@/i18n/I18nProvider';
import { ActionSheet, type ActionSheetItem } from '@/platform/action-sheet';
import { copyText } from '@/platform/clipboard';
import { announce } from '@/platform/announce';
import { haptics } from '@/platform/haptics';
import {
  KeyboardInsetView,
  dismissKeyboard,
  transcriptKeyboardDismissMode,
} from '@/platform/keyboard';
import { confirmOpenAppActionUrl, confirmOpenHttpUrl } from '@/platform/linking';
import { shareUrl } from '@/platform/share';
import {
  EASE_OUT,
  continuousCorners,
  layout,
  motion,
  radius,
  scaleType,
  typeScale,
  useReadableGutters,
  useTheme,
} from '@/theme';
import { conversationShareActions } from '@/utils/share-actions';
import { timeSeparators } from '@/utils/time-separators';

/** Stop waits this long for a terminal frame before surfacing an error. */
const STOP_TIMEOUT_MS = 45_000;
/** A HITL resume request is abandoned after this long. */
const HITL_TIMEOUT_MS = 120_000;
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
  /** Approve every action and stop asking for these (or all) tools in this chat. */
  session?: HitlSessionChoice;
  /** What the transcript shows for the reply, when not `message` itself. */
  display?: string;
}

const TOKEN_FLUSH_MS = 120;

/** Thrown when a reopened thread's history cannot be shown; the screen offers Retry. */
class HistoryLoadError extends Error {}

const JUMP_ENTER = FadeInDown.duration(motion.state).easing(EASE_OUT);
const JUMP_EXIT = FadeOutDown.duration(motion.press).easing(EASE_OUT);
const JUMP_ENTER_REDUCED = FadeIn.duration(motion.press).easing(EASE_OUT);
const JUMP_EXIT_REDUCED = FadeOut.duration(motion.press).easing(EASE_OUT);
const TRANSCRIPT_VIEWABILITY = { itemVisiblePercentThreshold: 10 } as const;

/**
 * 主聊天 — a real chat turn over the WebSocket contract: create thread,
 * subscribe, stream tokens/reasoning/tool frames into bubbles, send
 * follow-ups from the composer.
 */
export function ThreadScreen() {
  const { tokens } = useTheme();
  const { t: strings } = useI18n();
  const chatPreferences = useChatPreferences();
  // Message text follows the reader's size choice; Dynamic Type stacks on top.
  const textScale = chatTextScale(chatPreferences.textSize);
  const reduceMotion = useReducedMotion();
  const {
    setActiveChat,
    clearActiveChatIf,
    markThreadRead,
    openDrawer,
    drawerOpen,
    drawerGroups,
    reportThreadActivity,
  } = useAppShell();
  const { clearLiveUnread, notifyReply, askPermissionInContext } = useNotifications();
  const deviceTools = useDeviceTools();
  const readAloud = useReadAloud();
  const [viewerImage, setViewerImage] = useState<BubbleImage | null>(null);
  const [voiceMode, setVoiceMode] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlinePresented, setOutlinePresented] = useState(false);
  // Top visible turn index when the outline opened; null means highlight latest.
  const [outlineAnchorIndex, setOutlineAnchorIndex] = useState<number | null>(null);
  const topVisibleIndexRef = useRef<number | null>(null);
  const pendingJumpRef = useRef<{ index: number; attempts: number } | null>(null);
  const jumpRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const linkedPrompt =
    typeof params.prompt === 'string' && params.prompt.trim().length > 0 ? params.prompt : null;
  // Consume once so remount / StrictMode cannot re-send the home handoff.
  const [handoff] = useState(() => takeChatHandoff(params.handoff));
  // Draft handoffs (suggestion-pill templates) seed the composer instead of
  // auto-sending — the user completes the prompt before it goes out.
  const draftText = handoff?.mode === 'draft' ? handoff.text : null;
  const autoText = handoff?.mode === 'send' ? handoff.text : null;
  const autoAttachments = handoff?.mode === 'send' ? handoff.attachments : undefined;
  // `octop://chat/thr_…` opens a thread; only non-id segments are treated as
  // an external draft prompt (the confirm-before-send guard).
  const existingThreadId =
    params.thread ?? (params.threadId.startsWith('thr_') ? params.threadId : null);
  const externalDraft =
    linkedPrompt ??
    (!params.thread &&
    params.threadId !== 'new' &&
    params.threadId !== 'open' &&
    !params.threadId.startsWith('thr_')
      ? params.threadId
      : null);
  const bottomInset = useContentBottomInset();
  // Transcript and composer share one centred reading column on wide windows.
  const gutters = useReadableGutters();
  const navigation = useNavigation<TransitionAwareNavigation>();
  // Defaults to the default expert on a fresh server install.
  const agentId = params.agent ?? 'main';
  // A stopped or failed expert rejects turns; the banner over the composer
  // says so and offers Start / Retry to its owner.
  const runtime = useAgentRuntime(agentId);
  const refreshRuntime = runtime.refresh;
  const attachmentFlow = useImageAttachments(agentId);
  // Draft handoffs carry already-uploaded chips staged on the home composer.
  useEffect(() => {
    if (handoff?.mode === 'draft' && handoff.attachments.length > 0) {
      attachmentFlow.seed(handoff.attachments);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoff]);

  const [chat, dispatch] = useReducer(reduceChatTurn, undefined, initialChatTurnState);
  // Unsent composer text is kept per conversation once the thread has an id.
  const lastActivity = useRef(0);
  const acceptedPause = useRef<string | null>(null);
  const lifecycleVersion = useRef(0);
  const [reconciling, setReconciling] = useState(false);
  const draftThreadId = existingThreadId ?? chat.threadId;
  const composerDraftKey =
    baseUrl && user && draftThreadId
      ? draftKey({ server: baseUrl, userId: user.id, agentId, threadId: draftThreadId })
      : undefined;
  const instantScrollRef = useRef(false);
  // Screen-reader announcements only speak for the thread on screen.
  const focusedRef = useRef(navigation.isFocused());
  useEffect(() => {
    focusedRef.current = navigation.isFocused();
  }, [navigation]);
  // Reply haptics: a tick as output starts, success at the end, a cue when
  // the reply stops to ask. Only for the reader looking at this thread — not
  // in the background, not while another screen covers this one.
  const replyHapticsRef = useRef(createReplyHapticTracker());
  const replyHapticsOnRef = useRef(chatPreferences.replyHaptics);
  useEffect(() => {
    replyHapticsOnRef.current = chatPreferences.replyHaptics;
  }, [chatPreferences.replyHaptics]);
  const playReplyHaptic = useCallback(
    (cue: ReplyHaptic) => {
      if (
        !replyHapticsOnRef.current ||
        AppState.currentState !== 'active' ||
        !navigation.isFocused()
      ) {
        return;
      }
      if (cue === 'start') {
        haptics.impact('light');
      } else if (cue === 'finish') {
        haptics.notify('success');
      } else {
        haptics.notify('warning');
      }
    },
    [navigation],
  );
  // Inline device-tool approval: the presence node queues the call and this
  // thread renders its oldest one in the transcript (never a popup). A card
  // whose call left the queue (answered elsewhere, timed out) is cleared.
  const deviceQueue = deviceTools.queue;
  useEffect(() => {
    const shown = chat.hitl?.deviceCall;
    if (shown) {
      if (!deviceQueue.some(request => request.callId === shown.callId)) {
        dispatch({ type: 'hitlDecide' });
      }
      return;
    }
    const pending = approvalForThread(deviceQueue, chat.threadId);
    if (pending && !chat.hitl) {
      dispatch({
        type: 'deviceToolCall',
        callId: pending.callId,
        name: pending.name,
        input: pending.input,
        summary: pending.summary,
        detail: pending.detail,
      });
      playReplyHaptic('attention');
    }
  }, [deviceQueue, chat.threadId, chat.hitl, playReplyHaptic]);
  // While focused, this thread's calls wait for its inline card, so the app
  // banner stays hidden for all of them — the route's id counts before the
  // history load confirms it, so the banner does not flash on open.
  const presentedThreadId = chat.threadId ?? existingThreadId;
  const presentThread = deviceTools.present;
  useFocusEffect(
    useCallback(
      () => (presentedThreadId ? presentThread(presentedThreadId) : undefined),
      [presentedThreadId, presentThread],
    ),
  );
  const toolLabel = useToolLabel();
  // Chat-wide tool-approval policy of the open thread: undefined until known,
  // null when the server keeps no such policy (cards then offer approve /
  // reject only).
  const [policyState, setPolicyState] = useState<{
    threadId: string;
    policy: HitlSessionPolicy | null;
  } | null>(null);
  const hitlPolicy =
    policyState !== null && policyState.threadId === chat.threadId ? policyState.policy : undefined;
  const [policyResetting, setPolicyResetting] = useState(false);
  const [connection, setConnection] = useState<ChatConnectionStatus>('idle');
  // Reopening a thread: skeleton while the history loads, inline Retry when
  // it cannot be read (the header only reports the socket).
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'failed'>(() =>
    existingThreadId ? 'loading' : 'idle',
  );
  // Older history: the rows read so far (oldest-first) and where the next
  // older page starts (null when there is none). The header shows "Show
  // earlier" or a spinner; scrolling to the top loads the page as well.
  const olderOffsetRef = useRef<number | null>(null);
  const loadingOlderRef = useRef(false);
  // A failed page is retried by tapping, never by the empty-list auto-load.
  const olderFailedRef = useRef(false);
  const userDraggedRef = useRef(false);
  const mountedRef = useRef(true);
  const [historyRetry, retrySettledRead] = useReducer((n: number) => n + 1, 0);
  const [olderState, setOlderState] = useState<'none' | 'more' | 'loading'>('none');
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingJumpRef.current = null;
      if (jumpRetryTimerRef.current !== null) {
        clearTimeout(jumpRetryTimerRef.current);
        jumpRetryTimerRef.current = null;
      }
    };
  }, []);
  // Drives the jump-to-latest control; `nearBottomRef` carries the same
  // fact to autoscroll, which must not read state from a stale render.
  const [atBottom, setAtBottom] = useState(true);
  // "Today" for the time captions; refreshed on send and on return to the
  // app, so a screen left open overnight relabels yesterday's messages.
  const [now, setNow] = useState(Date.now);
  const socketRef = useRef<ChatSocket | null>(null);
  const threadRef = useRef<string | null>(null);
  // Model + thinking for this conversation: the chat home's pick for a new
  // one, the thread's sticky choice for an existing one.
  const composerContext = useComposerContext({
    agentId,
    stickyThreadId: existingThreadId,
    getThreadId: () => threadRef.current,
  });
  const modelChoice = useModelChoice(composerContext, { seed: handoff?.composer?.model ?? null });
  // Ask / Plan / Craft as the opened thread's history reports it: undefined
  // until read, null when the server has no conversation modes.
  const [historyMode, setHistoryMode] = useState<ConversationMode | null | undefined>(undefined);
  // A plan written in Plan mode and waiting to be run.
  const [pendingPlanPath, setPendingPlanPath] = useState<string | null>(null);
  const conversationMode = useConversationMode(composerContext, {
    seed: handoff?.composer?.conversationMode ?? null,
    existing: existingThreadId !== null,
    sticky: historyMode,
  });
  const knowledgeChoice = useKnowledgeChoice(composerContext, {
    seed: handoff?.composer?.knowledgeBaseIds ?? null,
    existing: existingThreadId !== null,
  });
  // Read at send time by the socket effect's closures, which outlive renders.
  const turnOptionsRef = useRef({
    ...modelChoice.turnFields,
    ...conversationMode.turnFields,
    ...knowledgeChoice.turnFields,
  });
  useEffect(() => {
    turnOptionsRef.current = {
      ...modelChoice.turnFields,
      ...conversationMode.turnFields,
      ...knowledgeChoice.turnFields,
    };
  }, [modelChoice.turnFields, conversationMode.turnFields, knowledgeChoice.turnFields]);
  const [outbox] = useState(() => {
    const box = new ThreadOutbox(dispatch);
    if (autoText !== null)
      box.enqueue(autoText, autoAttachments, {
        ...modelChoice.turnFields,
        ...conversationMode.turnFields,
        ...knowledgeChoice.turnFields,
      });
    return box;
  });
  const queue = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot);
  const composerInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const scrollRef = useRef<FlatList<ChatTurn>>(null);
  const composerRef = useRef<ChatInputHandle>(null);
  // Cleared for the screen's life once the server answers that it has no
  // fork route (an older release).
  const [forkSupported, setForkSupported] = useState(true);
  const forkingRef = useRef(false);
  const afterShareMenuRef = useRef<(() => void) | null>(null);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  // A short confirmation shown as the header subtitle ("Link copied").
  const [notice, setNotice] = useState<string | null>(null);
  const ensureThreadRef = useRef<(() => Promise<string | null>) | null>(null);
  const reloadHistoryRef = useRef<(() => Promise<boolean>) | null>(null);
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
  const decidingRef = useRef<string | null>(null);
  // Locale copy via ref so handleFrame identity stays stable across language
  // switches (otherwise the socket effect tears down mid-conversation).
  const stringsRef = useRef(strings);
  useEffect(() => {
    stringsRef.current = strings;
  }, [strings]);

  // Markdown typography from the token system — no hardcoded colors.
  // Body text rides `reading` (looser leading for CJK paragraphs); headings
  // keep clear space above so sections separate from the prose they end.
  const mdStyles = useMemo<ReplyMarkdownStyles>(
    () => ({
      body: { color: tokens.textBody, ...scaleType(typeScale.reading, textScale) },
      // A short blank line separates blocks within the same native selection.
      paragraphGap: scaleType(typeScale.caption2, textScale),
      sectionGap: { marginTop: 12 },
      strong: { color: tokens.textPrimary, fontWeight: '600' as const },
      em: { fontStyle: 'italic' },
      s: { textDecorationLine: 'line-through' },
      link: { color: tokens.accent, textDecorationLine: 'underline' },
      marker: { color: tokens.textSecondary },
      code_inline: scaleType(typeScale.callout, textScale),
      image: { color: tokens.textTertiary, ...scaleType(typeScale.footnote, textScale) },
      blockquote: {
        backgroundColor: tokens.overlaySubtle,
        borderLeftColor: tokens.borderStrong,
        borderLeftWidth: 3,
        borderRadius: radius.chip,
        paddingHorizontal: 12,
        paddingVertical: 6,
      },
      blockquote_text: { color: tokens.textSecondary, backgroundColor: tokens.overlaySubtle },
      heading1: {
        color: tokens.textPrimary,
        ...scaleType(typeScale.title2, textScale),
      },
      heading2: {
        color: tokens.textPrimary,
        ...scaleType(typeScale.title3, textScale),
      },
      heading3: {
        color: tokens.textPrimary,
        ...scaleType(typeScale.headline, textScale),
      },
      heading4: {
        ...scaleType(typeScale.subheadline, textScale),
        fontWeight: '600',
        color: tokens.textPrimary,
      },
      heading5: {
        ...scaleType(typeScale.footnote, textScale),
        fontWeight: '600',
        color: tokens.textPrimary,
      },
      heading6: {
        ...scaleType(typeScale.caption2, textScale),
        fontWeight: '600',
        color: tokens.textPrimary,
      },
      hr: { backgroundColor: tokens.borderSubtle, height: 1, marginTop: 12 },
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
        ...scaleType(typeScale.subheadline, textScale),
        fontWeight: '600' as const,
        flexShrink: 1,
      },
      td_text: {
        color: tokens.textBody,
        ...scaleType(typeScale.subheadline, textScale),
        flexShrink: 1,
      },
    }),
    [tokens, textScale],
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
      dispatch({ type: 'flushTokens', delta, at: Date.now() });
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
      if (outbox.ignoresFrame(frame)) return;
      if (frame.type === 'hitl_required') {
        const id = (frame as { request?: HitlRequest }).request?.pending_id;
        if (id && (id === acceptedPause.current || id === decidingRef.current)) return;
      }
      if (
        frame.type === 'turn.started' ||
        frame.type === 'turn.ended' ||
        frame.type === 'turn.resumed' ||
        frame.type === 'hitl_required' ||
        (frame.type === 'turn_status' &&
          typeof frame.active === 'boolean' &&
          frame.active !== outbox.confirmedActivity())
      )
        lifecycleVersion.current++;
      if (frame.type === 'token' || frame.type === 'turn.started' || frame.type === 'turn.resumed')
        lastActivity.current = Date.now();
      const cue = replyHapticsRef.current.onFrame(frame);
      if (cue) playReplyHaptic(cue);
      if (frame.type === 'turn.started') {
        replyTextRef.current = '';
      }
      if (frame.type === 'done') {
        const pending = pendingPlanFromDone(
          frame as { pending_plan_path?: unknown; team_wrapup?: unknown },
        );
        if (pending !== undefined) {
          setPendingPlanPath(pending);
        }
      }
      if (frame.type === 'turn.ended') {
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
        if (typeof frame.content === 'string') {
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
      if (outbox.frame(frame)) {
        const message = stringsRef.current.chat.steerAlreadyDrained;
        setNotice(message);
        if (focusedRef.current) announce(message);
      }
      const orphanHitlPause =
        frame.type === 'turn.resumed' &&
        (frame as { phase?: unknown }).phase === 'hitl_paused' &&
        chatRef.current.hitl === null;
      if (
        !acceptedPause.current &&
        ((frame.type === 'turn_status' && frame.active === false && outbox.isPaused()) ||
          orphanHitlPause)
      ) {
        setReconciling(true);
        void reloadHistoryRef.current?.();
      }
      if (frame.type === 'attachment') {
        const file = chatFileFromFrame(frame, agentId);
        if (file)
          dispatch({
            type: 'fileReceived',
            file,
            threadId: typeof frameThread === 'string' ? frameThread : undefined,
          });
      }
      if (frame.type === 'error' && threadRef.current)
        socketRef.current?.subscribe(threadRef.current);
      if (frame.type === 'error' && isAgentUnavailableCode(frame.error_code)) {
        // The expert went down since the screen opened: show the banner.
        void refreshRuntime();
      }
      if (endsStopWait(frame)) {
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
        at: Date.now(),
        receivedAt: Date.now(),
      });
    },
    [flushTokens, notifyReply, agentId, playReplyHaptic, refreshRuntime, outbox],
  );

  const frameHandlerRef = useRef(handleFrame);
  useEffect(() => {
    frameHandlerRef.current = handleFrame;
  }, [handleFrame]);

  // httpClient flows through a ref: identity changes (logout, URL switch)
  // must not rip the live socket; the effect keys on session identity.
  const httpClientRef = useRef(httpClient);
  useEffect(() => {
    httpClientRef.current = httpClient;
  }, [httpClient]);

  // A thread started here has no history response to read the policy from:
  // look it up once an approval card needs to know whether to offer the
  // chat-wide choices.
  const policyProbeThread =
    chat.hitl !== null && !chat.hitl.deviceCall && hitlPolicy === undefined ? chat.threadId : null;
  useEffect(() => {
    if (!policyProbeThread) {
      return undefined;
    }
    let alive = true;
    new ThreadsApi(httpClientRef.current)
      .history(agentId, policyProbeThread, { limit: 1 })
      .then(page => {
        if (alive) {
          setPolicyState({
            threadId: policyProbeThread,
            policy: parseHitlSessionPolicy(page.hitl_policy),
          });
        }
      })
      // Unknown stays unknown: the card keeps approve / reject only.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [agentId, policyProbeThread]);

  useEffect(() => {
    if (!baseUrl || !user) {
      return;
    }
    let disposed = false;
    let historyRetryTimer: ReturnType<typeof setTimeout> | null = null;
    const waitHistoryRetry = (ms: number) =>
      new Promise<void>(resolve => {
        historyRetryTimer = setTimeout(() => {
          historyRetryTimer = null;
          resolve();
        }, ms);
      });
    const socket = createThreadSocket(agentId, () => httpClientRef.current, {
      baseUrl,
      tokenFactory: () => Promise.resolve(tokenRef.current),
      onFrame: frame => {
        if (!disposed) {
          frameHandlerRef.current(frame);
        }
      },
      onStatus: status => {
        if (!disposed) {
          outbox.connection(status);
          setConnection(status);
        }
      },
    });
    socketRef.current = socket;

    // `rows` are every history row read so far (oldest-first); `page` is the
    // newest page, which carries the server state and the latest trace.
    const applyHistory = (
      threadId: string,
      page: HistorySnapshot,
      rows: HistoryMessage[],
      reconciled = false,
    ) => {
      outbox.setPaused(page.hitlPending !== null);
      const replay = replayTurnsFromHistory(agentId, rows);
      const counts = processCountsFromHistory(page.messages);
      dispatch({
        type: 'historyLoaded',
        rows,
        threadId,
        turns: replay,
        // A paused turn comes back as an answerable card (same resume path
        // as a live `hitl_required`); no pending id means no card.
        hitl: hitlFromHistory(page.hitlPending, {
          hitlTitle: stringsRef.current.chat.hitlTitle,
          hitlQuestionTitle: stringsRef.current.chat.hitlQuestionTitle,
        }),
        process: { ...emptyProcessCounts(), tools: counts.tools, thinking: counts.thinking },
        trace: stepsFromHistory(page.messages),
        turnActive: page.turnActive,
        reconciled,
      });
    };

    // Recover the server's pause / activity state after a HITL interruption.
    let reloadVersion = 0;
    let reconcileTimer: ReturnType<typeof setTimeout> | undefined;
    const reloadHistory = async (attempt = 0): Promise<boolean> => {
      clearTimeout(reconcileTimer);
      const request = ++reloadVersion;
      const lifecycle = lifecycleVersion.current;
      const accepted = acceptedPause.current;
      const threadId = threadRef.current;
      if (!threadId) {
        return false;
      }
      try {
        const raw = await new ThreadsApi(httpClientRef.current).history(agentId, threadId, {
          limit: HISTORY_PAGE_SIZE,
        });
        const page = reconciledHistoryPage(raw, accepted, outbox.confirmedActivity());
        if (disposed || request !== reloadVersion || accepted !== acceptedPause.current)
          return false;
        const newerFrame = lifecycle !== lifecycleVersion.current;
        if (page.loading || newerFrame) {
          const delay = historyRetryDelay({ ...page, loading: true }, attempt);
          if (delay !== null)
            reconcileTimer = setTimeout(() => {
              void reloadHistory(attempt + 1);
            }, delay);
        } else {
          if (!page.turnActive && !page.hitlPending) {
            outbox.setPaused(false);
            if (typeof raw.turn_active === 'boolean')
              outbox.frame({ type: 'turn_status', thread_id: threadId, active: raw.turn_active });
            dispatch({ type: 'reconciledIdle', agentId, threadId, messages: page.messages });
          } else {
            applyHistory(
              threadId,
              page,
              joinHistoryRows(chatRef.current.historyRows, page.messages),
              true,
            );
            if (!page.hitlPending && typeof raw.turn_active === 'boolean')
              outbox.frame({ type: 'turn_status', thread_id: threadId, active: raw.turn_active });
          }
          if (accepted) {
            acceptedPause.current = null;
          }
          setPolicyState({ threadId, policy: parseHitlSessionPolicy(page.hitl_policy) });
          setReconciling(false);
          return true;
        }
      } catch {
        // The streamed reply stays on screen; reopening the thread shows its prompt.
      }
      return false;
    };
    reloadHistoryRef.current = reloadHistory;

    // One thread bootstrap per (agent, session) scope; concurrent callers
    // share the in-flight promise and a failure clears it for the next try.
    const scope = `${agentId}:${sessionGeneration}`;
    let inflight: { scope: string; promise: Promise<string | null> } | null = null;

    const loadThread = async (): Promise<string | null> => {
      // Start the handshake but do not block the history replay on it: a
      // slow WebSocket connect (proxy latency, backoff) must not leave the
      // thread blank while the HTTP history snapshot is already available.
      // Connection state still surfaces through onStatus.
      if (threadRef.current) {
        // Record the thread before connecting: subscribe() keeps the id and
        // replays it on every (re)open, so a refused first handshake that the
        // socket later recovers from still streams into this thread.
        outbox.bind(threadRef.current);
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
        const threadId = existingThreadId;
        dispatch({ type: 'threadReady', threadId });
        setHistoryStatus('loading');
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
        setHistoryStatus('loading');
        let page: HistorySnapshot;
        try {
          page = normalizeHistoryPage(
            await threads.history(agentId, threadId, { limit: HISTORY_PAGE_SIZE }),
          );
          // A thread whose history is still being projected answers with an
          // empty page and a retry hint: ask again (bounded) rather than
          // presenting the conversation as empty.
          for (let attempt = 0; ; attempt += 1) {
            const delay = historyRetryDelay(page, attempt);
            if (delay === null || disposed) {
              break;
            }
            await waitHistoryRetry(delay);
            if (disposed) {
              return null;
            }
            page = normalizeHistoryPage(
              await threads.history(agentId, threadId, { limit: HISTORY_PAGE_SIZE }),
            );
          }
        } catch {
          if (disposed) {
            return null;
          }
          throw new HistoryLoadError();
        }
        if (disposed) {
          return null;
        }
        if (page.loading) {
          throw new HistoryLoadError();
        }
        olderOffsetRef.current = nextHistoryOffset(
          0,
          page.limit ?? HISTORY_PAGE_SIZE,
          page.hasMore,
        );
        setOlderState(olderOffsetRef.current === null ? 'none' : 'more');
        setPolicyState({ threadId, policy: parseHitlSessionPolicy(page.hitl_policy) });
        setHistoryMode(
          page.conversation_mode ? parseConversationMode(page.conversation_mode) : null,
        );
        setPendingPlanPath(page.pending_plan_path?.trim() || null);
        applyHistory(threadId, page, page.messages);
        setHistoryStatus('idle');
        instantScrollRef.current = true;
        // Attach once the socket is open: the snapshot covers the stream
        // up to the fetch, and frames from here on append. The history
        // above already rendered, so a slow connect no longer blanks it.
        await connecting;
        if (disposed) {
          return null;
        }
        threadRef.current = threadId;
        outbox.bind(threadId);
        socket.subscribe(threadId);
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
      outbox.bind(created.thread_id);
      threadRef.current = created.thread_id;
      socket.subscribe(created.thread_id);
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
      const promise: Promise<string | null> = loadThread().catch((error: unknown) => {
        if (inflight?.promise === promise) {
          inflight = null;
        }
        if (error instanceof HistoryLoadError) {
          // Shown inline with Retry; the socket reports its own state.
          if (!disposed) {
            setHistoryStatus('failed');
          }
          return null;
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

    if (existingThreadId) {
      void ensureThread();
    } else {
      void socket.connect().catch(() => undefined);
    }
    if (autoText === null && externalDraft) {
      // Deep-linked text needs consent even when opening an existing thread.
      Alert.alert(strings.chat.externalPromptTitle, externalDraft, [
        { text: strings.chat.externalPromptDiscard, style: 'cancel' },
        {
          text: strings.chat.externalPromptSend,
          onPress: () => {
            if (!disposed) outbox.enqueue(externalDraft, undefined, turnOptionsRef.current);
          },
        },
      ]);
    }

    return () => {
      disposed = true;
      clearTimeout(reconcileTimer);
      if (historyRetryTimer !== null) {
        clearTimeout(historyRetryTimer);
        historyRetryTimer = null;
      }
      socket.close();
      socketRef.current = null;
      ensureThreadRef.current = null;
      reloadHistoryRef.current = null;
    };
    // agentId / params.thread are stable for the life of this route instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    baseUrl,
    user?.id,
    autoText,
    autoAttachments,
    externalDraft,
    agentId,
    sessionGeneration,
    outbox,
    setActiveChat,
  ]);

  // Re-read after terminal frames and inactive subscription baselines. The
  // effect cancels an obsolete read when the next turn or an older page lands.
  useEffect(() => {
    const threadId = chat.threadId;
    if (!threadId || chat.busy || reconciling || !chat.needsSettledHistory) return;
    const controller = new AbortController();
    const api = new ThreadsApi(httpClientRef.current);
    let timer: ReturnType<typeof setTimeout>;
    const read = async (attempt: number) => {
      let page = normalizeHistoryPage({});
      try {
        const raw = await readSettledPage(
          offset =>
            api.history(agentId, threadId, {
              offset,
              limit: HISTORY_PAGE_SIZE,
              signal: controller.signal,
            }),
          chat.historyRows,
          controller.signal,
        );
        if (!raw || controller.signal.aborted) return;
        page = normalizeHistoryPage(raw);
        if (!page.loading && !page.turnActive && !page.hitlPending) {
          const stored = settledHistory(agentId, page.messages, chat);
          if (stored) {
            setHistoryStatus('idle');
            dispatch({ type: 'settledHistoryLoaded', threadId, previous: chat, ...stored });
            return;
          }
        }
      } catch {
        // The stream stays visible while HTTP or the projection catches up.
      }
      const delay = historyRetryDelay({ ...page, loading: true }, attempt);
      if (controller.signal.aborted) return;
      if (delay === null) setHistoryStatus('failed');
      else timer = setTimeout(() => void read(attempt + 1), delay);
    };
    // Coalesce done, turn.ended and the confirming idle frame.
    timer = setTimeout(() => void read(0), TOKEN_FLUSH_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [agentId, chat, reconciling, historyRetry]);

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
      focusedRef.current = true;
      const threadId = threadRef.current;
      if (threadId) {
        setActiveChat({ agentId, threadId });
      }
      ackThreadRead();
      return () => {
        focusedRef.current = false;
        // Leaving the thread ends any reply being read aloud.
        stopReadAloud();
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
      const socket = socketRef.current;
      socket?.resume();
      if (socket?.status === 'open' && threadRef.current) socket.subscribe(threadRef.current);
      setNow(Date.now());
      if (navigation.isFocused()) {
        ackThreadRead();
      }
    });
    return () => subscription.remove();
  }, [ackThreadRead, navigation]);

  // The drawer row follows this conversation's reply / approval state as the
  // socket sees it change. The first value after a thread attaches is only a
  // baseline: a screen that has not heard from a running turn yet must not
  // overwrite the server's snapshot with "idle".
  const liveActivity = liveThreadActivity(chat);
  const reportedActivityRef = useRef<{ threadId: string; activity: ThreadActivity } | null>(null);
  useEffect(() => {
    const threadId = chat.threadId;
    if (!threadId) {
      return;
    }
    const previous = reportedActivityRef.current;
    reportedActivityRef.current = { threadId, activity: liveActivity };
    if (previous?.threadId === threadId && previous.activity !== liveActivity) {
      reportThreadActivity(agentId, threadId, liveActivity);
    }
  }, [agentId, chat.threadId, liveActivity, reportThreadActivity]);

  const scrollToBottom = useCallback(
    (animated = true, knownHeight?: number) => {
      pendingJumpRef.current = null;
      if (jumpRetryTimerRef.current !== null) {
        clearTimeout(jumpRetryTimerRef.current);
        jumpRetryTimerRef.current = null;
      }
      nearBottomRef.current = true;
      setAtBottom(true);
      if (scrollEndTimerRef.current !== null) {
        clearTimeout(scrollEndTimerRef.current);
      }
      scrollEndTimerRef.current = setTimeout(() => {
        scrollEndTimerRef.current = null;
      }, 450);
      const target = knownHeight ?? contentHeightRef.current;
      const move = animated && !reduceMotion;
      if (target > 0) {
        scrollRef.current?.scrollToOffset({ offset: target, animated: move });
      } else {
        scrollRef.current?.scrollToEnd({ animated: move });
      }
    },
    [reduceMotion],
  );

  const reconnect = () => {
    haptics.selection();
    socketRef.current?.reconnect();
    if (threadRef.current || existingThreadId) {
      void ensureThreadRef.current?.();
    }
  };

  // Resume a parked first send when the link opens. Existing threads must
  // finish history bootstrap and receive their subscription's turn_status.
  const hasQueued = queue.items.length > 0;
  useEffect(() => {
    if (!hasQueued || queue.link !== 'open' || queue.held || threadRef.current) return;
    let alive = true;
    void ensureThreadRef.current?.().then(id => {
      if (alive && !id) outbox.hold();
    });
    return () => {
      alive = false;
    };
  }, [hasQueued, queue.link, queue.held, outbox]);

  useEffect(() => {
    outbox.drain(
      chat.busy || reconciling || runtime.blocked,
      frame => socketRef.current?.sendUserTurn(frame) ?? false,
    );
  }, [queue, outbox, chat.busy, reconciling, runtime.blocked]);

  const send = (text: string, attachments?: TurnAttachment[]) => {
    if (!outbox.enqueue(text, attachments, turnOptionsRef.current)) {
      Alert.alert(strings.chat.queueFull);
      return false;
    }
    if (!chat.busy && queue.link === 'open' && !queue.turnOpen) {
      nearBottomRef.current = true;
      setAtBottom(true);
    }
    setNow(Date.now);
    askPermissionInContext();
    if (queue.link === 'closed') socketRef.current?.reconnect();
    return true;
  };

  const stop = () => {
    if (chatRef.current.stopRequested) {
      return;
    }
    dispatch({ type: 'stopRequested' });
    // A stopped reply did not succeed; its terminal frame stays silent.
    replyHapticsRef.current.cancel();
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
        outbox.awaitStatus();
        if (threadId) socketRef.current?.subscribe(threadId);
        dispatch({ type: 'stopTimedOut', message: stringsRef.current.chat.stopTimedOut });
        if (focusedRef.current) {
          announce(stringsRef.current.chat.stopTimedOut);
        }
      }
    }, STOP_TIMEOUT_MS);
  };

  const sendWithAttachments = (text: string, attachments?: TurnAttachment[]) => {
    if (!send(text, attachments)) return false;
    // Chips were uploaded for this turn; the composer starts fresh.
    attachmentFlow.clear();
    return true;
  };

  // "Run the plan": as in the web dashboard, the conversation moves to Craft
  // for this turn (the server saves the switch when it recognises the
  // execute request) and the card goes away.
  const executePlan = (path: string) => {
    haptics.selection();
    setPendingPlanPath(null);
    conversationMode.select('craft', { persist: false });
    turnOptionsRef.current = { ...turnOptionsRef.current, conversation_mode: 'craft' };
    send(strings.composer.planExecuteUtterance(path));
  };

  const retrySend = (text: string, attachments?: TurnAttachment[]) => {
    if (send(text, attachments)) dispatch({ type: 'clearRetry', retryText: text });
  };

  const decideHitl = (answer: HitlAnswer) => {
    // Device-tool approvals execute on the phone, not via server HITL resume.
    const pending = chatRef.current.hitl;
    const deviceCall = pending?.deviceCall;
    if (deviceCall) {
      dispatch({ type: 'hitlDecide' });
      if (answer.choices[HITL_PLAIN_CHOICE_KEY] === 'reject') {
        deviceTools.cancel(deviceCall.callId);
      } else {
        deviceTools.approve(deviceCall.callId);
      }
      return;
    }
    const pendingId = pending?.pendingId;
    const threadId = threadRef.current;
    // No real pending id → nothing actionable (fail closed).
    if (!pendingId || !threadId || decidingRef.current) {
      return;
    }
    decidingRef.current = pendingId;
    nearBottomRef.current = true;
    setAtBottom(true);
    // One decision per action request — the server checks
    // `len(decisions) == len(action_requests)`.
    const actions = pending?.actions ?? [];
    // A chat-wide choice approves every action and stores the policy on the
    // thread before the run continues.
    const sessionTools = answer.session ? sessionApprovalTools(actions) : null;
    const nextPolicy =
      answer.session && sessionTools
        ? nextSessionPolicy(hitlPolicy, answer.session, sessionTools)
        : undefined;
    const decisions: HitlDecision[] = nextPolicy
      ? actions.map(() => ({ type: 'approve' }))
      : actions.length > 0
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
    dispatch({
      type: 'hitlDecide',
      userMessage: answer.display ?? answer.message,
      at: Date.now(),
    });
    if (nextPolicy) {
      setPolicyState({ threadId, policy: nextPolicy });
    }
    const controller = new AbortController();
    hitlAbortRef.current = controller;
    let released = false;
    let firstFrame = true;
    void (async () => {
      try {
        await new ChatApi(httpClientRef.current).resumeHitl(
          agentId,
          { thread_id: threadId, pending_id: pendingId, decisions, hitl_policy: nextPolicy },
          frame => {
            // Late frames after abort / unmount are ignored.
            if (controller.signal.aborted) {
              return;
            }
            if (firstFrame) {
              outbox.setPaused(false);
              firstFrame = false;
            }
            released ||= frame.type === 'turn.ended' || frame.type === 'hitl_required';
            handleFrame(frame);
          },
          { signal: controller.signal, idleTimeoutMs: HITL_TIMEOUT_MS, fetch: streamingFetch },
        );
        // A buffered SSE endpoint may end at done. Subscribe for the actual
        // server lock state before releasing any queued follow-up.
        if (!controller.signal.aborted && !released) socketRef.current?.subscribe(threadId);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ResumeStreamInterrupted) {
          acceptedPause.current = pendingId;
          setReconciling(true);
          outbox.awaitStatus();
          socketRef.current?.subscribe(threadId);
          await reloadHistoryRef.current?.();
        } else {
          dispatch({
            type: 'hitlFailed',
            message: stringsRef.current.chat.hitlFailed,
            restore: pending,
          });
          if (nextPolicy) setPolicyState(null);
        }
      } finally {
        if (hitlAbortRef.current === controller) {
          hitlAbortRef.current = null;
        }
        decidingRef.current = null;
      }
    })();
  };

  // Back to asking before every tool in this chat (the composer notice).
  const resetHitlPolicy = () => {
    const threadId = threadRef.current;
    if (!threadId || policyResetting) {
      return;
    }
    haptics.selection();
    setPolicyResetting(true);
    new ThreadsApi(httpClientRef.current)
      .update(agentId, threadId, { hitl_policy: ASK_POLICY })
      .then(row => {
        const echoed = parseHitlSessionPolicy((row as { hitl_policy?: unknown }).hitl_policy);
        setPolicyState({ threadId, policy: echoed ?? ASK_POLICY });
      })
      .catch(() => {
        haptics.notify('error');
        Alert.alert(stringsRef.current.chat.hitlPolicyResetFailed);
      })
      .finally(() => {
        setPolicyResetting(false);
      });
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
    // Reaching the top only pages history once the user scrolls: the list
    // starts at the top for a frame before it lands on the newest message.
    userDraggedRef.current = true;
    pendingJumpRef.current = null;
    if (jumpRetryTimerRef.current !== null) {
      clearTimeout(jumpRetryTimerRef.current);
      jumpRetryTimerRef.current = null;
    }
    if (scrollEndTimerRef.current !== null) {
      clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = null;
    }
  };

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
      let minIndex: number | null = null;
      for (const entry of viewableItems) {
        if (typeof entry.index === 'number' && (minIndex === null || entry.index < minIndex)) {
          minIndex = entry.index;
        }
      }
      topVisibleIndexRef.current = minIndex;
    },
    [],
  );

  const onScrollToIndexFailed = useCallback(
    (info: { index: number; highestMeasuredFrameIndex: number; averageItemLength: number }) => {
      const pending = pendingJumpRef.current;
      if (!pending || pending.index !== info.index || pending.attempts >= 6) {
        pendingJumpRef.current = null;
        return;
      }
      pending.attempts += 1;
      const estimatedOffset = Math.max(0, info.averageItemLength * info.index);
      scrollRef.current?.scrollToOffset({ offset: estimatedOffset, animated: false });
      if (jumpRetryTimerRef.current !== null) {
        clearTimeout(jumpRetryTimerRef.current);
      }
      jumpRetryTimerRef.current = setTimeout(() => {
        jumpRetryTimerRef.current = null;
        const current = pendingJumpRef.current;
        if (!current || current.index !== info.index) {
          return;
        }
        scrollRef.current?.scrollToIndex({
          index: info.index,
          animated: !reduceMotion,
          viewPosition: 0,
          viewOffset: 12,
        });
      }, 80);
    },
    [reduceMotion],
  );

  const openOutline = useCallback(() => {
    haptics.selection();
    dismissKeyboard();
    setOutlineAnchorIndex(nearBottomRef.current ? null : topVisibleIndexRef.current);
    setOutlinePresented(true);
    setOutlineOpen(true);
  }, []);

  const closeOutline = useCallback(() => {
    setOutlineOpen(false);
  }, []);

  const finishOutlineClose = useCallback(() => {
    setOutlinePresented(false);
  }, []);

  const jumpToOutlineEntry = useCallback(
    (entry: OutlineEntry) => {
      setOutlineOpen(false);
      if (scrollEndTimerRef.current !== null) {
        clearTimeout(scrollEndTimerRef.current);
        scrollEndTimerRef.current = null;
      }
      if (jumpRetryTimerRef.current !== null) {
        clearTimeout(jumpRetryTimerRef.current);
        jumpRetryTimerRef.current = null;
      }
      nearBottomRef.current = false;
      setAtBottom(false);
      topVisibleIndexRef.current = entry.turnIndex;
      setOutlineAnchorIndex(entry.turnIndex);
      pendingJumpRef.current = { index: entry.turnIndex, attempts: 0 };
      scrollRef.current?.scrollToIndex({
        index: entry.turnIndex,
        animated: !reduceMotion,
        viewPosition: 0,
        viewOffset: 12,
      });
    },
    [reduceMotion],
  );

  const jumpToLatestFromOutline = useCallback(() => {
    setOutlineOpen(false);
    setOutlineAnchorIndex(null);
    scrollToBottom(true);
  }, [scrollToBottom]);

  // Right-to-left horizontal swipe across the conversation opens the outline.
  const openOutlineGesture = usePanGesture({
    activeOffsetX: -32,
    failOffsetY: [-14, 14],
    enabled: !outlineOpen && !drawerOpen && !voiceMode && viewerImage === null,
    onActivate: () => {
      'worklet';
      scheduleOnRN(openOutline);
    },
  });

  const retryHistory = () => {
    setHistoryStatus('loading');
    if (chat.needsSettledHistory && threadRef.current) {
      haptics.selection();
      retrySettledRead();
    } else {
      reconnect();
    }
  };

  // One older page onto the rows already read; the transcript is rebuilt
  // from all of them so an exchange cut by the page edge comes out whole.
  const loadOlder = async () => {
    const offset = olderOffsetRef.current;
    const threadId = existingThreadId;
    if (offset === null || threadId === null || loadingOlderRef.current) {
      return;
    }
    loadingOlderRef.current = true;
    setOlderState('loading');
    // Reading back through the thread: the rows land above the viewport
    // (maintainVisibleContentPosition holds it), so do not pull the list
    // down to the newest message when they arrive.
    if (chatRef.current.turns.length > 0) {
      nearBottomRef.current = false;
    }
    const threads = new ThreadsApi(httpClientRef.current);
    let older: HistoryMessage[] = [];
    let next: number | null = offset;
    try {
      // Rows stored since the first read shift the offsets toward the
      // present, so a page can be all overlap or all newer rows (this
      // session's turns); step past a few of those instead of stalling.
      for (let hop = 0; hop < OLDER_PAGE_HOPS && next !== null; hop += 1) {
        const page = normalizeHistoryPage(
          await threads.history(agentId, threadId, { limit: HISTORY_PAGE_SIZE, offset: next }),
        );
        if (!mountedRef.current) {
          return;
        }
        if (page.loading) {
          throw new HistoryLoadError();
        }
        older = olderHistoryRows(page.messages, chatRef.current.historyRows);
        next = nextHistoryOffset(next, page.limit ?? HISTORY_PAGE_SIZE, page.hasMore);
        if (older.length > 0) {
          break;
        }
      }
    } catch {
      // Keep the offset: "Show earlier" stays and tries the same page again.
      olderFailedRef.current = true;
      if (mountedRef.current) {
        loadingOlderRef.current = false;
        setOlderState('more');
      }
      return;
    }
    olderFailedRef.current = false;
    olderOffsetRef.current = next;
    dispatch({ type: 'olderHistoryLoaded', agentId, threadId, older });
    loadingOlderRef.current = false;
    setOlderState(next === null ? 'none' : 'more');
  };

  // A newest page made only of tool rows leaves nothing to show; read back
  // until there is a message (or the thread runs out) instead of a blank list.
  useEffect(() => {
    if (
      historyStatus === 'idle' &&
      olderState === 'more' &&
      chat.turns.length === 0 &&
      !olderFailedRef.current
    ) {
      void loadOlder();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyStatus, olderState, chat.turns.length]);

  const showEarlier = () => {
    haptics.selection();
    void loadOlder();
  };
  // Only the composer is refilled: the server keeps the thread as it is, and
  // the edited text goes out as a new turn. Attachments of the original
  // message are not put back — the text is what gets edited, and files are
  // added again with "+".
  const editInComposer = useCallback(
    (text: string) => {
      const composer = composerRef.current;
      if (!composer) {
        return;
      }
      if (!editReplacesDraft(composer.draft(), text)) {
        composer.fill(text);
        return;
      }
      Alert.alert(strings.chat.replaceDraftTitle, strings.chat.replaceDraftMessage, [
        { text: strings.common.cancel, style: 'cancel' },
        {
          text: strings.chat.replaceDraft,
          style: 'destructive',
          onPress: () => composerRef.current?.fill(text),
        },
      ]);
    },
    [strings],
  );

  // The source thread stays as it is; the branch opens on top of it, so Back
  // returns here. Opening it registers the new thread, which refreshes the
  // drawer.
  const forkFrom = useCallback(
    async (request: ForkRequest) => {
      const threadId = chatRef.current.threadId;
      if (!threadId || forkingRef.current) {
        return;
      }
      forkingRef.current = true;
      try {
        const created = await new ThreadsApi(httpClientRef.current).fork(
          agentId,
          threadId,
          request,
        );
        haptics.notify('success');
        router.push({
          pathname: '/chat/[threadId]',
          params: {
            threadId: 'open',
            agent: agentId,
            thread: created.thread_id,
            ...(created.title ? { title: created.title } : {}),
          },
        });
      } catch (error) {
        haptics.notify('error');
        const unsupported = error instanceof OctopApiError && error.isMissingEndpoint;
        if (unsupported) {
          setForkSupported(false);
        }
        Alert.alert(
          strings.chat.forkReply,
          unsupported ? strings.chat.forkUnsupported : strings.chat.forkFailed,
        );
      } finally {
        forkingRef.current = false;
      }
    },
    [agentId, router, strings],
  );

  const {
    available: shareAvailable,
    active: shareActive,
    ensureUrl: ensureShareUrl,
    revoke: revokeShare,
  } = useThreadShare(agentId, chat.threadId, connection === 'open');

  useEffect(() => {
    if (notice === null) {
      return undefined;
    }
    const timer = setTimeout(() => setNotice(null), 2400);
    return () => clearTimeout(timer);
  }, [notice]);

  const flashNotice = useCallback((text: string) => {
    setNotice(text);
    AccessibilityInfo.announceForAccessibility(text);
  }, []);

  const currentExpert = drawerGroups.find(group => group.agentId === agentId);
  const currentSpeakerName =
    currentExpert?.name ?? (agentId === 'main' ? strings.chat.agentName : agentId);
  const realThreadTitle = chat.threadId
    ? (currentExpert?.items.find(thread => thread.threadId === chat.threadId)?.title ??
      (params.title &&
      params.title !== currentSpeakerName &&
      params.title !== currentExpert?.name &&
      params.title !== agentId
        ? params.title
        : undefined))
    : undefined;

  const replyExport = useReplyExport({
    threadTitle: realThreadTitle,
    sessionGeneration,
    flashNotice,
  });

  // Share and Copy mint the link on first use; the More menu already told
  // what the page shows.
  const shareLinkUrl = useCallback(async (): Promise<string | null> => {
    try {
      return await ensureShareUrl();
    } catch {
      haptics.notify('error');
      Alert.alert(strings.chat.shareConversation, strings.chat.shareFailed);
      return null;
    }
  }, [ensureShareUrl, strings]);

  const shareConversation = useCallback(async () => {
    const url = await shareLinkUrl();
    if (url) {
      await shareUrl(url);
    }
  }, [shareLinkUrl]);

  const copyConversationLink = useCallback(async () => {
    const url = await shareLinkUrl();
    if (url && (await copyText(url))) {
      flashNotice(strings.chat.linkCopied);
    }
  }, [flashNotice, shareLinkUrl, strings]);

  const confirmStopSharing = useCallback(() => {
    Alert.alert(strings.chat.stopSharingTitle, strings.chat.stopSharingMessage, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: strings.chat.stopSharing,
        style: 'destructive',
        onPress: () => {
          revokeShare().then(
            () => {
              haptics.notify('success');
              flashNotice(strings.chat.sharingStopped);
            },
            () => {
              haptics.notify('error');
              Alert.alert(strings.chat.stopSharing, strings.chat.stopSharingFailed);
            },
          );
        },
      },
    ]);
  }, [flashNotice, revokeShare, strings]);

  // Holds a choice until the menu has left the screen; see `onDismissed`.
  const afterShareMenu = useCallback((run: () => void) => {
    afterShareMenuRef.current = run;
  }, []);

  const onShareMenuDismissed = useCallback(() => {
    const next = afterShareMenuRef.current;
    afterShareMenuRef.current = null;
    next?.();
  }, []);

  const forkReply = useCallback(
    (turnId: string) => {
      const state = chatRef.current;
      if (state.busy || !state.threadId) return;
      const request = forkRequest(state.turns, turnId);
      if (request) {
        haptics.selection();
        void forkFrom(request);
      }
    },
    [forkFrom],
  );

  const shareMenuItems: ActionSheetItem[] = conversationShareActions(shareActive).map(action => {
    switch (action) {
      case 'share':
        return {
          label: strings.chat.shareLink,
          // The system share sheet needs the action sheet gone first.
          onPress: () => afterShareMenu(() => void shareConversation()),
        };
      case 'copy':
        return {
          label: strings.chat.copyLink,
          onPress: () => {
            void copyConversationLink();
          },
        };
      case 'stop':
        return {
          label: strings.chat.stopSharing,
          destructive: true,
          onPress: () => afterShareMenu(confirmStopSharing),
        };
    }
  });

  const openCitation = useCallback(
    (citation: KnowledgeCitation) => {
      haptics.selection();
      router.push({
        pathname: '/knowledge/[kbId]/[docId]',
        params: { kbId: citation.kbId, docId: citation.docId, title: citation.filename },
      });
    },
    [router],
  );

  const jumpToLatest = () => {
    haptics.impact('light');
    scrollToBottom(true);
  };

  const lastTurn = chat.turns.length > 0 ? chat.turns[chat.turns.length - 1] : null;
  const lastHitlTurnId = lastTurn?.kind === 'hitl' ? lastTurn.id : null;

  // Whenever an ask/approval card lands, scroll all the way to its bottom
  // (including Submit) after Android finishes measuring the multi-row layout.
  useEffect(() => {
    if (!lastHitlTurnId || !nearBottomRef.current) {
      return undefined;
    }
    nearBottomRef.current = true;
    const rafId = requestAnimationFrame(() => scrollToBottom(true));
    if (hitlScrollTimerRef.current !== null) {
      clearTimeout(hitlScrollTimerRef.current);
    }
    hitlScrollTimerRef.current = setTimeout(() => {
      hitlScrollTimerRef.current = null;
      if (nearBottomRef.current) scrollToBottom(true);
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
  // A reply resumed on reopen starts as an empty answer until its first token.
  const showTyping =
    chat.streaming &&
    (lastTurn === null ||
      lastTurn.kind === 'user' ||
      lastTurn.kind === 'hitl' ||
      (lastTurn.kind === 'assistant' && !lastTurn.text));
  // Once an answer or HITL card exists, the process row belongs at the start
  // of that turn; while still streaming before text arrives, the footer shows it.
  const processInFooter =
    chat.streaming && processVisible && lastTurn?.kind !== 'assistant' && lastTurn?.kind !== 'hitl';
  // Honest labeling of the answer that is currently the last row — not of
  // an error notice that happens to follow an earlier answer.
  const showAiCaption = lastTurn?.kind === 'assistant' && !chat.streaming;
  const liveStep = chat.trace.at(-1);
  const runningTool = [...chat.trace]
    .reverse()
    .find(step => step.kind === 'tool' && step.status === 'running');
  const streamStatus =
    runningTool?.kind === 'tool'
      ? strings.chat.streamRunningTool(toolLabel(runningTool.name))
      : liveStep?.kind === 'thinking'
        ? strings.chat.streamThinking
        : undefined;
  const footer =
    processInFooter || chat.streaming || showAiCaption ? (
      <View style={styles.footer}>
        {processInFooter ? (
          <ProcessCard
            tools={processCounts.tools}
            thinking={processCounts.thinking}
            steps={chat.trace}
            defaultExpanded={chatPreferences.expandThinking}
            labelTool={toolLabel}
          />
        ) : null}
        {showTyping ? <TypingDots label={strings.chat.replying} /> : null}
        {chat.streaming ? <StreamWait lastActivity={lastActivity} status={streamStatus} /> : null}
        {showAiCaption ? (
          <Text style={[styles.aiCaption, { color: tokens.textTertiary }]}>
            {strings.chat.aiGenerated}
          </Text>
        ) : null}
      </View>
    ) : null;

  const renderTurnBody = (item: ChatTurn, index: number) => {
    switch (item.kind) {
      case 'user': {
        const pendingId = item.steerPending ? item.id.slice('steer:'.length) : null;
        return (
          <View style={styles.userBlock}>
            <UserTurnItem
              text={item.text}
              attachments={item.attachments}
              at={item.at}
              now={now}
              agentId={agentId}
              baseUrl={baseUrl}
              token={token}
              textScale={textScale}
              onImage={setViewerImage}
              onEdit={editInComposer}
            />
            {pendingId ? (
              <PressableScale
                accessibilityRole="button"
                testID="steer-withdraw"
                disabled={!outbox.canWithdraw(pendingId)}
                style={styles.olderButton}
                onPress={() =>
                  outbox.withdraw(pendingId, frame => socketRef.current?.sendFrame(frame) ?? false)
                }
              >
                <Text style={[typeScale.footnote, { color: tokens.accent }]}>
                  {strings.chat.steerWithdraw}
                </Text>
              </PressableScale>
            ) : null}
          </View>
        );
      }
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
            calls={item.calls}
            toolLabel={toolLabel}
            sessionTools={
              hitlPolicy && !chat.hitl?.deviceCall ? sessionApprovalTools(item.actions) : null
            }
            approveLabel={strings.chat.hitlApprove}
            rejectLabel={strings.chat.hitlReject}
            submitLabel={strings.chat.hitlSubmit}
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
              labelTool={toolLabel}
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
          <View style={styles.assistantBlock}>
            <AssistantTurnItem
              id={item.id}
              speaker={speakerName}
              text={item.text}
              streaming={chat.streaming && isLast}
              mdStyles={mdStyles}
              onLinkPress={onMarkdownLink}
              process={item.process}
              citations={item.citations}
              onOpenCitation={openCitation}
              labelTool={toolLabel}
              onRegenerate={prompt ? () => retrySend(prompt.text, prompt.attachments) : undefined}
              onFork={
                forkSupported && chat.threadId && !chat.busy && !item.intermediate
                  ? forkReply
                  : undefined
              }
              onShare={replyExport.openShare}
              exporting={replyExport.exportingId === item.id}
              readAloud={readAloud.available ? readAloud.toggle : undefined}
              readAloudPhase={readAloud.activeId === item.id ? readAloud.phase : null}
            />
            {(item.files?.length ?? 0) > 0 && item.files && baseUrl && user ? (
              <AssistantFiles
                files={item.files}
                access={{
                  baseUrl,
                  scope: JSON.stringify([baseUrl, user.id]),
                  headers: token ? { Authorization: `Bearer ${token}` } : undefined,
                }}
                onOpenImage={setViewerImage}
              />
            ) : null}
          </View>
        );
      }
    }
  };

  // Captions live inside the row above their message, so keys and the
  // virtualized layout stay one row per turn.
  const separators = useMemo(
    () => timeSeparators(chat.turns.map(turnTime), now, strings.time),
    [chat.turns, now, strings.time],
  );
  const outlineEntries = useMemo(
    () =>
      buildOutlineEntries(chat.turns, {
        image: strings.chat.image,
        file: strings.chat.fileGeneric,
      }),
    [chat.turns, strings.chat.image, strings.chat.fileGeneric],
  );
  const activeOutlineId = useMemo(
    () => activeOutlineTurnId(outlineEntries, outlineAnchorIndex, outlineAnchorIndex === null),
    [outlineEntries, outlineAnchorIndex],
  );

  const renderTurn = ({ item, index }: { item: ChatTurn; index: number }) => {
    // User bubbles show their own date+time footer directly below the bubble,
    // so suppress the duplicate centred separator above user turns.
    const separator = item.kind === 'user' ? null : separators[index];
    return (
      <>
        {separator ? <TimeSeparator label={separator} /> : null}
        {renderTurnBody(item, index)}
      </>
    );
  };

  // A blip that recovers within the grace window is not an outage either —
  // flashing "reconnecting" on every one-second recovery is what makes a
  // working connection read as unstable. Auth loss shows at once: it needs
  // the user to act.
  const connectionIssue = useDelayedFlag(
    connection === 'reconnecting' || connection === 'closed',
    3_000,
  );
  const expert = drawerGroups.find(group => group.agentId === agentId);
  const speakerName = expert?.name ?? (agentId === 'main' ? strings.chat.agentName : agentId);
  const connectionLabel =
    connection === 'open'
      ? strings.chat.online
      : connection === 'unauthorized' || (connectionIssue && connection === 'closed')
        ? strings.chat.disconnected
        : connectionIssue
          ? strings.chat.reconnecting
          : strings.chat.connecting;
  const avatar = useMemo(
    () => (
      <AgentAvatar
        name={speakerName}
        iconName={expert?.iconName}
        iconUrl={expert?.iconUrl}
        color={expert?.color}
        size={26}
        fallbackTextSecondary={tokens.textSecondary}
      />
    ),
    [speakerName, expert?.iconName, expert?.iconUrl, expert?.color, tokens.textSecondary],
  );
  const currentThreadTitle = presentedThreadId
    ? currentExpert?.items.find(item => item.threadId === presentedThreadId)?.title.trim()
    : undefined;
  const headerTitle = currentThreadTitle || params.title || speakerName;
  const headerSubtitle = [headerTitle !== speakerName ? speakerName : null, connectionLabel]
    .filter(Boolean)
    .join(' · ');
  // The connection can take a new turn (a blip still rides out in `send`).
  const sendable =
    connection === 'open' ||
    connection === 'connecting' ||
    connection === 'reconnecting' ||
    connection === 'idle';

  const settleFailed = historyStatus === 'failed' && chat.needsSettledHistory;
  const historyBanner =
    historyStatus === 'failed' && (!settleFailed || chat.turns.length === 0) ? (
      <EmptyState
        inline
        title={strings.chat.historyFailed}
        hint={strings.chat.historyFailedHint}
        action={{
          label: strings.chat.historyRetry,
          onPress: retryHistory,
          testID: 'chat-history-retry',
        }}
      />
    ) : undefined;

  return (
    <View style={[styles.screen, { backgroundColor: tokens.bg }]}>
      <SafeAreaView edges={TOP_EDGES} style={styles.safe}>
        {/* The composer rests above the gesture inset and rides the keyboard. */}
        <KeyboardInsetView restingInset={bottomInset} gap={layout.keyboardGap} style={styles.fill}>
          <ChatScreenHeader
            agentId={agentId}
            threadId={presentedThreadId}
            status={
              notice
                ? undefined
                : connection === 'unauthorized' || connection === 'open' || connectionIssue
                  ? connection
                  : 'connecting'
            }
            title={headerTitle}
            titleIcon={avatar}
            subtitle={notice ?? headerSubtitle}
            onMenu={openDrawer}
            onMore={
              shareAvailable
                ? () => {
                    haptics.selection();
                    setShareMenuOpen(true);
                  }
                : undefined
            }
            onCompose={() => {
              haptics.selection();
              markFreshChatRise();
              navigation.setOptions?.({ animation: 'none' });
              // The chat stack is anchored on its home, so it is always under
              // this thread.
              router.dismissTo('/chat');
            }}
          />
          <GestureDetector gesture={openOutlineGesture}>
            <View style={styles.listWrap}>
              <FlatList
                contentInsetAdjustmentBehavior="automatic"
                ref={scrollRef}
                testID="chat-transcript"
                removeClippedSubviews={false}
                data={chat.turns}
                keyExtractor={turnKey}
                renderItem={renderTurn}
                ItemSeparatorComponent={TurnSeparator}
                // Always present (renders nothing without older rows) so the
                // header offset maintainVisibleContentPosition applies is stable.
                ListHeaderComponent={
                  <>
                    {historyBanner}
                    <OlderHistoryHeader
                      state={olderState}
                      label={strings.chat.showEarlier}
                      loadingLabel={strings.chat.loadingEarlier}
                      onPress={showEarlier}
                    />
                  </>
                }
                ListFooterComponent={footer ?? undefined}
                ListEmptyComponent={
                  historyStatus === 'loading' ? (
                    <ChatSkeleton testID="chat-history-loading" />
                  ) : undefined
                }
                onStartReached={() => {
                  if (userDraggedRef.current) {
                    void loadOlder();
                  }
                }}
                onStartReachedThreshold={0.5}
                maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
                onScroll={onScroll}
                onScrollBeginDrag={onScrollBeginDrag}
                onViewableItemsChanged={onViewableItemsChanged}
                viewabilityConfig={TRANSCRIPT_VIEWABILITY}
                onScrollToIndexFailed={onScrollToIndexFailed}
                scrollEventThrottle={16}
                onContentSizeChange={(_width, height) => {
                  contentHeightRef.current = height;
                  if (nearBottomRef.current) {
                    scrollToBottom(!instantScrollRef.current, height);
                    instantScrollRef.current = false;
                  }
                }}
                style={styles.scroll}
                contentContainerStyle={[styles.content, gutters]}
                // Drag the transcript to put the keyboard away, as in Messages.
                keyboardDismissMode={transcriptKeyboardDismissMode}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                showsHorizontalScrollIndicator={false}
              />
              {!atBottom && chat.turns.length > 0 ? (
                <Animated.View
                  entering={reduceMotion ? JUMP_ENTER_REDUCED : JUMP_ENTER}
                  exiting={reduceMotion ? JUMP_EXIT_REDUCED : JUMP_EXIT}
                  style={[styles.jumpWrap, { right: gutters.paddingRight }]}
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
          </GestureDetector>
          {voiceMode ? (
            <VoiceModeScreen
              title={params.title ?? strings.chat.agentName}
              turns={chat.turns}
              busy={chat.busy}
              waitingOnUser={chat.hitl !== null}
              canSend={sendable}
              onSend={text => send(text)}
              onStopReply={stop}
              onClose={() => setVoiceMode(false)}
            />
          ) : null}
          <View style={[styles.inputWrap, gutters]}>
            <AgentRuntimeBanner
              agentName={params.title ?? strings.chat.agentName}
              phase={runtime.phase}
              lastError={runtime.lastError}
              canManage={runtime.canManage}
              actionError={runtime.actionError}
              onStart={() => void runtime.start()}
            />
            {hitlPolicy && isBypassPolicy(hitlPolicy) ? (
              <HitlPolicyNotice
                policy={hitlPolicy}
                resetting={policyResetting}
                onReset={resetHitlPolicy}
              />
            ) : null}
            {pendingPlanPath && showPlanReady(conversationMode.mode, pendingPlanPath) ? (
              <View style={styles.planReady}>
                <PlanReadyCard
                  title={strings.composer.planReadyTitle}
                  body={strings.composer.planReadyBody(pendingPlanPath)}
                  executeLabel={strings.composer.planExecute}
                  keepEditingLabel={strings.composer.planKeepEditing}
                  disabled={chat.busy}
                  onExecute={() => executePlan(pendingPlanPath)}
                  onKeepEditing={() => composerInputRef.current?.focus()}
                />
              </View>
            ) : null}
            {reconciling || settleFailed || queue.held || (queue.link === 'closed' && hasQueued) ? (
              <PressableScale
                accessibilityRole="button"
                testID="chat-reconcile"
                style={styles.olderButton}
                onPress={() => {
                  if (reconciling) {
                    void reloadHistoryRef.current?.();
                    return;
                  }
                  if (settleFailed) {
                    retryHistory();
                    return;
                  }
                  if (queue.held && queue.link === 'open') outbox.retry();
                  else reconnect();
                }}
              >
                <Text style={{ color: tokens.accent }}>
                  {reconciling || settleFailed
                    ? strings.chat.hitlInterrupted
                    : strings.chat.retrySend}
                </Text>
              </PressableScale>
            ) : null}
            {hasQueued ? (
              <QueuedDrafts
                items={queue.items}
                title={strings.chat.queued}
                steerLabel={strings.chat.steer}
                editLabel={strings.chat.steerEdit}
                cancelLabel={strings.chat.queuedCancel}
                canSteer={outbox.canSteer() && !chat.hitl && !chat.stopRequested && !reconciling}
                onCancel={id => outbox.remove(id)}
                onSteer={id =>
                  outbox.steerNow(id, frame => socketRef.current?.sendUserTurn(frame) ?? false)
                }
                onEdit={id => {
                  const edit = () => {
                    const item = outbox.item(id);
                    if (!item || !composerRef.current) return;
                    composerRef.current.fill(item.text);
                    attachmentFlow.seed(item.attachments ?? []);
                    outbox.remove(id);
                  };
                  if (composerRef.current?.draft() || attachmentFlow.pending.length) {
                    Alert.alert(strings.chat.replaceDraftTitle, strings.chat.replaceDraftMessage, [
                      { text: strings.common.cancel, style: 'cancel' },
                      { text: strings.chat.replaceDraft, onPress: edit },
                    ]);
                  } else edit();
                }}
              />
            ) : null}
            <ChatInput
              ref={composerRef}
              onSend={sendWithAttachments}
              inputRef={composerInputRef}
              onPickImages={attachmentFlow.pick}
              pendingAttachments={attachmentFlow.pending}
              onRemovePending={attachmentFlow.remove}
              onRetryPending={attachmentFlow.retry}
              onStop={stop}
              stopping={chat.stopRequested}
              streaming={chat.streaming || chat.stopRequested}
              initialText={draftText ?? undefined}
              draftKey={composerDraftKey}
              canSend={!runtime.blocked && connection !== 'unauthorized'}
              // Voice conversation needs the server to speak the replies too.
              onVoiceMode={readAloud.available ? () => setVoiceMode(true) : undefined}
              options={
                <ComposerOptionsBar
                  model={modelChoice}
                  mode={conversationMode}
                  knowledge={knowledgeChoice}
                />
              }
            />
          </View>
        </KeyboardInsetView>
      </SafeAreaView>
      {outlinePresented ? (
        <ThreadOutlineDrawer
          visible={outlineOpen}
          onClose={closeOutline}
          onDismissed={finishOutlineClose}
          entries={outlineEntries}
          activeId={activeOutlineId}
          now={now}
          olderState={olderState}
          onLoadOlder={showEarlier}
          onSelect={jumpToOutlineEntry}
          onJumpToLatest={jumpToLatestFromOutline}
        />
      ) : null}
      <ActionSheet
        visible={shareMenuOpen}
        title={strings.chat.shareConversation}
        message={shareActive ? strings.chat.shareHintActive : strings.chat.shareHintNew}
        items={shareMenuItems}
        cancelLabel={strings.common.cancel}
        dismissLabel={strings.a11y.closeSheet}
        onClose={() => setShareMenuOpen(false)}
        onDismissed={onShareMenuDismissed}
        testID="share-actions"
      />
      <ActionSheet
        visible={replyExport.menuVisible}
        title={strings.chat.shareReplyTitle}
        items={replyExport.menuItems}
        cancelLabel={strings.common.cancel}
        dismissLabel={strings.a11y.closeSheet}
        onClose={replyExport.closeMenu}
        onDismissed={replyExport.onMenuDismissed}
        testID="reply-share-actions"
      />
      {viewerImage ? (
        <ImageViewer image={viewerImage} onClose={() => setViewerImage(null)} />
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

/** Top of the transcript: "Show earlier" while older rows exist, a spinner while they load. */
function OlderHistoryHeader({
  state,
  label,
  loadingLabel,
  onPress,
}: {
  state: 'none' | 'more' | 'loading';
  label: string;
  loadingLabel: string;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  if (state === 'none') {
    return null;
  }
  return (
    <View style={styles.olderHeader}>
      {state === 'loading' ? (
        <ActivityIndicator
          size="small"
          color={tokens.textTertiary}
          accessibilityLabel={loadingLabel}
          testID="chat-older-loading"
        />
      ) : (
        <PressableScale
          accessibilityRole="button"
          testID="chat-show-earlier"
          onPress={onPress}
          style={styles.olderButton}
        >
          <Text style={[styles.olderLabel, { color: tokens.textSecondary }]}>{label}</Text>
        </PressableScale>
      )}
    </View>
  );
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
  at,
  now,
  agentId,
  baseUrl,
  token,
  textScale = 1,
  onImage,
  onEdit,
}: {
  text: string;
  attachments?: TurnAttachment[];
  at?: number;
  now?: number;
  agentId: string;
  baseUrl: string | null;
  token: string | null;
  textScale?: number;
  onImage: (image: BubbleImage) => void;
  onEdit: (text: string) => void;
}) {
  const images: BubbleImage[] = [];
  const names: string[] = [];
  const authHeaders =
    token !== null && token.length > 0 ? { Authorization: `Bearer ${token}` } : undefined;
  for (const attachment of attachments ?? []) {
    const label = attachment.filename ?? attachment.workspace_path;
    if (attachment.type === 'image') {
      const local = attachment.local_uri;
      if (local) {
        images.push({ uri: local, label });
        continue;
      }
      if (baseUrl) {
        const relative =
          attachment.url ??
          mediaPreviewPath(agentId, attachment.workspace_path, attachment.media_type);
        const path = relative.startsWith('/') ? relative : `/${relative}`;
        images.push({
          uri: `${baseUrl}${path}`,
          headers: authHeaders,
          label,
        });
        continue;
      }
    }
    names.push(label);
  }
  return (
    <UserPromptCard
      text={text}
      images={images}
      attachmentNames={names}
      textScale={textScale}
      at={at}
      now={now}
      onImage={onImage}
      onEdit={onEdit}
    />
  );
});

const AssistantTurnItem = memo(function AssistantTurnItem({
  id,
  text,
  streaming,
  mdStyles,
  onLinkPress,
  process,
  citations,
  onOpenCitation,
  labelTool,
  onRegenerate,
  onFork,
  onShare,
  exporting = false,
  speaker,
  readAloud,
  readAloudPhase,
}: {
  id: string;
  text: string;
  streaming: boolean;
  mdStyles: ReplyMarkdownStyles;
  onLinkPress: (url: string) => boolean;
  /** How this answer was produced — shown above it, not after it. */
  process?: { tools: number; thinking: number; steps: ProcessStep[] };
  /** Knowledge documents the answer drew on, shown as chips under it. */
  citations?: KnowledgeCitation[];
  onOpenCitation: (citation: KnowledgeCitation) => void;
  labelTool?: (name: string) => string;
  /** Re-asks the same prompt; only the newest answer offers it. */
  onRegenerate?: () => void;
  onFork?: (id: string) => void;
  onShare: (target: { id: string; text: string }) => void;
  exporting?: boolean;
  speaker: string;
  /** Starts or stops reading a reply aloud; absent when the server has no TTS. */
  readAloud?: (id: string, markdown: string) => void;
  /** This reply's read-aloud state; null when it is not the one being read. */
  readAloudPhase: ReadAloudPhase | null;
}) {
  const { tokens: t } = useTheme();
  const { t: strings } = useI18n();
  const [copied, setCopied] = useState(false);
  // A citation marker the model echoed is machinery, not prose.
  const visibleText = stripCitationMarkers(text, streaming);

  // Copy the source, not the rendering: pasting it back keeps the markdown.
  const copy = useCallback(() => {
    void copyText(visibleText).then(done => {
      if (!done) {
        return;
      }
      haptics.selection();
      setCopied(true);
    });
  }, [visibleText]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);

  const showActions = canExportReply(text, streaming);
  // A reply that is all code or links has nothing to say aloud.
  const speakable = readAloud !== undefined && showActions && speakableText(visibleText).length > 0;
  const readAloudLabel =
    readAloudPhase === 'loading'
      ? strings.readAloud.preparing
      : readAloudPhase === 'playing'
        ? strings.readAloud.stop
        : strings.readAloud.play;

  return (
    <View style={styles.assistantBlock}>
      <SpeakerLabel label={speaker} header />
      {process ? (
        <ProcessCard
          tools={process.tools}
          thinking={process.thinking}
          steps={process.steps}
          labelTool={labelTool}
        />
      ) : null}
      {/* Not an accessibility element itself: links inside stay reachable, and
          the row below carries the same actions for screen readers. */}
      {text || streaming ? (
        <ReplyMarkdown
          streaming={streaming}
          text={visibleText}
          mdStyles={mdStyles}
          onLinkPress={onLinkPress}
        />
      ) : null}
      {citations && citations.length > 0 ? (
        <CitationChips citations={citations} onOpen={onOpenCitation} />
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
          <IconButton
            label={strings.chat.shareReply}
            testID="reply-share"
            size={36}
            busy={exporting}
            disabled={exporting}
            onPress={() => onShare({ id, text })}
          >
            {exporting ? (
              <ActivityIndicator size="small" color={t.textTertiary} />
            ) : (
              <Share size={19} color={t.textTertiary} />
            )}
          </IconButton>
          {onFork ? (
            <IconButton
              label={strings.chat.forkReply}
              testID="reply-fork"
              size={36}
              onPress={() => onFork(id)}
            >
              <GitFork size={19} color={t.textTertiary} />
            </IconButton>
          ) : null}
          {/* Before regenerate, which only the newest reply has, so it never moves. */}
          {speakable ? (
            <IconButton
              label={readAloudLabel}
              testID="reply-read-aloud"
              size={36}
              onPress={() => readAloud(id, visibleText)}
            >
              {readAloudPhase === 'loading' ? (
                <ActivityIndicator size="small" color={t.textTertiary} />
              ) : readAloudPhase === 'playing' ? (
                <Square size={15} color={t.accent} fill={t.accent} />
              ) : (
                <Volume2 size={19} color={t.textTertiary} />
              )}
            </IconButton>
          ) : null}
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
  calls,
  toolLabel,
  sessionTools,
  approveLabel,
  rejectLabel,
  submitLabel,
  onDecide,
  onCardLayout,
}: {
  summary: string;
  detail?: string;
  actionType?: 'question' | 'approval';
  questions?: HitlCardQuestion[];
  allowedDecisions?: HitlDecisionType[];
  actions?: HitlActionSpec[];
  /** Readable tool calls of the pause (localized name, key arguments). */
  calls?: HitlCallView[];
  toolLabel: (name: string) => string;
  /** Tools a chat-wide choice would allow; null hides those choices. */
  sessionTools: string[] | null;
  approveLabel: string;
  rejectLabel: string;
  submitLabel: string;
  onDecide: (answer: HitlAnswer) => void;
  onCardLayout?: () => void;
}) {
  const { tokens } = useTheme();
  const { t: strings } = useI18n();
  const list = questions ?? [];
  const [choices, setChoices] = useState<Record<string, HitlChoice>>({});

  const showQuestionFlow = actionType === 'question' && list.length > 0;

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

  // A pause with one plain action request is decided in a single tap, as
  // before. Several action requests need one choice each, then a send; the
  // question stepper has its own send.
  const immediateDecision = !showQuestionFlow && decisionRows.length === 1;
  const needsSubmitButton = !showQuestionFlow && decisionRows.length > 1;

  const rowsComplete = requiredDecisionRows.every(
    ({ index }) => choices[String(index)] !== undefined,
  );
  const canSubmit = rowsComplete;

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
    onDecide({ choices });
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
  // Every action is an approvable tool and the server keeps a chat policy:
  // one set of four answers covers the whole pause, as on the dashboard.
  const sessionChoices =
    !showQuestionFlow &&
    sessionTools !== null &&
    sessionTools.length > 0 &&
    indexedActions.length > 0;
  const callFor = (index: number) => calls?.find(call => call.actionIndex === index);
  const legacyCalls = (calls ?? []).filter(call => call.actionIndex === undefined);
  const decideAll = (choice: HitlChoice, session?: HitlSessionChoice) => {
    haptics.impact('light');
    const all: Record<string, HitlChoice> = {};
    for (const { index } of indexedActions) {
      all[String(index)] = choice;
    }
    onDecide({ choices: all, session });
  };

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
          {plainApproval
            ? legacyCalls.map(call => (
                <HitlCallSummary key={`call-${call.name}`} call={call} toolLabel={toolLabel} />
              ))
            : null}
        </>
      ) : null}

      {sessionChoices ? (
        <>
          {indexedActions.map(({ action, index }) => {
            const call = callFor(index);
            return call ? (
              <HitlCallSummary key={`call-${index}`} call={call} toolLabel={toolLabel} />
            ) : (
              <Text
                key={`call-${index}`}
                style={[styles.hitlDecisionName, { color: tokens.textSecondary }]}
              >
                {toolLabel(action.name)}
              </Text>
            );
          })}
          <HitlSessionChoices
            toolCount={sessionTools.length}
            showReject={indexedActions.every(({ action }) =>
              action.allowedDecisions.includes('reject'),
            )}
            onApprove={() => decideAll('approve')}
            onSession={choice => decideAll('approve', choice)}
            onReject={() => decideAll('reject')}
          />
        </>
      ) : null}

      {decisionRows.length > 0 && !sessionChoices ? (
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
            const call = isAskAction ? undefined : callFor(index);
            return (
              <View key={`action-${index}`} style={styles.hitlDecisionRow}>
                {call ? (
                  <HitlCallSummary call={call} toolLabel={toolLabel} />
                ) : (
                  <Text style={[styles.hitlDecisionName, { color: tokens.textSecondary }]}>
                    {toolLabel(action.name)}
                  </Text>
                )}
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

      {showQuestionFlow ? (
        <HitlQuestionStepper
          questions={list}
          submitReady={rowsComplete}
          answersRequired={!askOverridden}
          instantSubmit={decisionRows.length === 0}
          onInteract={clearAskChoices}
          onSubmit={message => onDecide({ message: message ?? undefined, choices })}
          onDecideForMe={() =>
            onDecide({
              message: strings.chat.hitlYouDecideMessage,
              display: strings.chat.hitlYouDecide,
              choices,
            })
          }
          onClose={() =>
            onDecide({
              message: strings.chat.hitlCloseMessage,
              display: strings.chat.hitlClosedNote,
              choices: {},
            })
          }
        />
      ) : null}

      {needsSubmitButton && !sessionChoices ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSubmit }}
          testID="hitl-submit"
          disabled={!canSubmit}
          dimWhenDisabled={false}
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

/** Messages carry a time; approval cards and error notices do not. */
function turnTime(turn: ChatTurn): number | undefined {
  return turn.kind === 'user' || turn.kind === 'assistant' ? turn.at : undefined;
}

/** A centred, quiet time caption above a message, as in Messages. */
function TimeSeparator({ label }: { label: string }) {
  const { tokens } = useTheme();
  return (
    <Text
      testID="chat-time-separator"
      style={[styles.timeSeparator, { color: tokens.textTertiary }]}
    >
      {label}
    </Text>
  );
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
  timeSeparator: { ...typeScale.caption1, textAlign: 'center', marginBottom: 12 },
  olderHeader: {
    minHeight: layout.hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  olderButton: {
    minHeight: layout.hitTarget,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  olderLabel: { ...typeScale.footnote, fontWeight: '600' },
  footer: { gap: 20, marginTop: 20 },
  aiCaption: { ...typeScale.caption1, textAlign: 'center', paddingTop: 4 },
  userBlock: { alignSelf: 'stretch', alignItems: 'flex-end' },
  assistantBlock: {
    alignSelf: 'stretch',
  },
  // The copy glyph sits on the message's leading edge, pulled left by half its
  // padding so the icon — not the 44pt target — lines up with the prose.
  replyActions: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    marginLeft: -8,
  },
  inputWrap: { paddingHorizontal: layout.screenMargin },
  planReady: { paddingBottom: 8 },
  errorCard: {
    alignSelf: 'stretch',
    gap: 10,
    padding: 14,
    borderRadius: radius.pill,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
  },
  errorText: { ...typeScale.subheadline, flex: 1 },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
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
