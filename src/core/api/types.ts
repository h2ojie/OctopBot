/**
 * Domain types mirroring docs/api-contract.md (Octop 1.0.3b4).
 * Field names follow the server exactly; optional = may be absent in payloads.
 */

// ---------------------------------------------------------------------------
// Auth & user
// ---------------------------------------------------------------------------

export interface OctopUser {
  id: string;
  username: string;
  role: string;
  display_name: string | null;
  locale: string | null;
  permissions: string[];
  has_password?: boolean;
  avatar_icon?: string | null;
  avatar_url?: string | null;
}

export interface LoginResult {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  user: OctopUser;
}

export interface MfaChallenge {
  mfa_required: true;
  mfa_token: string;
  methods: string[];
  user_hint: string | null;
  locale: string | null;
}

/** `GET /api/auth/captcha`. `slider` is the local drag control and has no site key. */
export interface CaptchaConfig {
  provider: string;
  site_key?: string | null;
}

/** Second factors the server can ask for after the password. */
export type MfaMethod = 'totp' | 'webauthn' | 'recovery';

// ---------------------------------------------------------------------------
// Agents, teams, experts
// ---------------------------------------------------------------------------

/** Server copy that may arrive as a plain string or a zh/en pair. */
export type LocalizedText = string | { zh?: string; en?: string };

/** Locale-keyed string lists (quick prompts legacy shape, task examples). */
export type LocalizedList = { zh?: string[]; en?: string[] };

/**
 * One quick prompt from the welcome endpoint. `title` labels the pill;
 * `prompt` is the message body a tap should draft (often a template ending
 * in "…:\n\n" for the user to complete). `color` is a light-mode pastel the
 * app deliberately ignores — surfaces stay on theme tokens.
 */
export interface QuickPromptItem {
  title: LocalizedText;
  description?: LocalizedText;
  prompt: LocalizedText;
  color?: string;
  icon_name?: string;
}

/**
 * Quick prompt payload from the welcome endpoint. Current servers send rich
 * `QuickPromptItem[]` (mixed with plain strings on older rows); the legacy
 * `{zh,en}` string-list pair is still accepted. `main` has no welcome
 * endpoint (404) — callers fall back to their own suggestions.
 */
export type QuickPrompts = (QuickPromptItem | string)[] | LocalizedList | null;

/** Locale-keyed routine examples from the welcome endpoint. */
export type TaskExamples = LocalizedList | null;

/** Payload of `GET /api/agents/{id}/chat/welcome`. */
export interface AgentWelcome {
  welcome_message?: LocalizedText | null;
  quick_prompts?: QuickPrompts;
  task_examples?: TaskExamples;
}

/** `managed` = an expert run by an external ACP runner (its own model and modes). */
export type AgentKind = 'expert' | 'team' | 'managed';

export interface AgentSummary {
  id: string;
  agent_id: string;
  name: string;
  description: string | null;
  kind: AgentKind;
  state: string;
  /** Why the last start failed; null once the expert runs. */
  last_error?: string | null;
  /** Viewer owns the expert (Octop 1.0.3b5+); absent on older servers. */
  is_owner?: boolean;
  default_model: string | null;
  icon_name: string | null;
  icon_url: string | null;
  color: string | null;
  welcome_message: string | null;
  is_shared: boolean;
  owner_username: string | null;
  member_ids?: string[];
  unread_count: number;
  persona_mbti?: string | null;
  /** True when this row is a remote expert reached through cloud collab. */
  bridge?: boolean;
  bridge_connection_id?: string | null;
  bridge_connection_name?: string | null;
  bridge_connection_icon?: string | null;
  /** True while the cloud-collab link dropped but this shadow is still pinned. */
  bridge_disconnected?: boolean;
  /** Public expert config; `conversation_mode` is its default Ask / Plan / Craft. */
  config?: Record<string, unknown> | null;
  /** Knowledge bases the expert turns on for new conversations. */
  knowledge_base_ids?: string[];
}

export interface AgentStatus {
  state: string;
  last_error: string | null;
  channels: { id: string; kind: string; name: string }[];
  cron_jobs: { id: string; prompt: string; trigger: string }[];
}

// ---------------------------------------------------------------------------
// Threads & history
// ---------------------------------------------------------------------------

export interface ThreadSummary {
  thread_id: string;
  title: string | null;
/** Epoch seconds (integer) on stock Octop; 0 until first turn. ISO strings from older payloads tolerated. */
  last_active: string | number | null;
  /** Epoch seconds (integer) on stock Octop. */
  created_at: string | number | null;
  pinned: boolean;
  unread_count: number;
  /** A turn is still running server-side. */
  turn_active: boolean;
  /**
   * The thread is paused on an approval or an `ask_user_question` answer.
   * Treated as false when absent.
   */
  awaiting_user?: boolean;
  conversation_mode: ConversationMode | null;
  model_ref: string | null;
  /** Sticky thinking choice for this thread (absent on older servers). */
  reasoning_mode?: ReasoningMode | null;
  reasoning_effort?: string | null;
  /** False for a conversation another user contributed; its settings are theirs. */
  owned?: boolean;
  /** This user's dashboard session is bound to the thread. */
  is_active?: boolean;
  /** The thread has at least one stored message. */
  has_messages?: boolean;
}

export type ConversationMode = 'ask' | 'plan' | 'craft';
export type ReasoningMode = 'auto' | 'enabled' | 'disabled';
export type ChatRole = 'user' | 'assistant' | 'tool';

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; name: string; id: string; input: unknown }
  | {
      type: 'tool_result';
      id: string;
      name: string;
      output: unknown;
      artifact?: unknown;
      error_code?: string;
    }
  | HistoryFileBlock;

/**
 * A file a delivery tool sent, kept on tool / assistant history rows next to
 * the text (`_append_history_attachments` in the server's chat serializer).
 */
export interface HistoryFileBlock {
  type: 'image' | 'file' | 'video' | 'audio';
  workspace_path: string;
  filename?: string;
  media_type?: string;
}

/** History UI metadata for files the user attached on a prior turn. */
export interface InboundAttachmentMeta {
  filename: string;
  media_type: string;
  kind: 'image' | 'file' | string;
  workspace_path: string;
}

export interface HistoryMessage {
  id?: string;
  role: ChatRole;
  content: ContentBlock[];
  created_at?: string;
  /** When the message was written, epoch milliseconds (absent on old rows). */
  timestamp?: number;
  status?: 'error';
  error_code?: string;
  agent_id?: string;
  duration_ms?: number;
  /** Present on user turns that carried inbound uploads (dashboard history). */
  inbound_attachments?: InboundAttachmentMeta[];
}

export interface HistoryPage {
  thread_id: string;
  messages: HistoryMessage[];
  /** More rows exist before this page (ask again with `offset + limit`). */
  has_more: boolean;
  /** Effective page size after the server's 1..200 clamp. */
  limit?: number;
  offset?: number;
  /** Always null on the current server; paging is by `offset`. */
  next_cursor: string | null;
  /**
   * The thread's history is still being projected server-side: `messages` is
   * empty and the client should ask again after `history_retry_after_ms`.
   */
  history_loading?: boolean;
  history_retry_after_ms?: number;
  /** A turn is still streaming; re-subscribe over the chat WebSocket. */
  turn_active: boolean;
  /** The open approval / question of a paused turn, or null. */
  hitl_pending: HitlPendingPayload | null;
  /** Chat-wide approval policy; absent on servers without session policies. */
  hitl_policy?: unknown;
  /** Sticky Ask / Plan / Craft (absent on servers without conversation modes). */
  conversation_mode?: ConversationMode | null;
  /** A plan written in Plan mode and waiting to be run. */
  pending_plan_path?: string | null;
}

/** `hitl_pending` of a history page: what is needed to answer the pause. */
export interface HitlPendingPayload {
  pending_id: string;
  action_requests?: HitlActionRequest[];
  review_configs?: HitlReviewConfig[];
}

// ---------------------------------------------------------------------------
// Chat WebSocket frames (docs/api-contract.md → Chat WebSocket)
// ---------------------------------------------------------------------------

/** One selectable answer of an `ask_user_question` question.
 *
 * Server schema (`AskOption`) is `label` + `description` only — there is no
 * `value`, so the label doubles as the answer payload. */
export interface HitlOption {
  label: string;
  description?: string;
}

/** One question of an `ask_user_question` call.
 *
 * Field names mirror the server (`AskQuestion`): `multi_select`, not
 * `is_multi_select`. `options` may be empty — that question is open-ended and
 * expects free text. */
export interface HitlQuestion {
  question: string;
  header?: string;
  options?: HitlOption[];
  multi_select?: boolean;
}

export interface HitlActionRequest {
  name: string;
  /** `ask_user_question` carries `questions`; other tools carry their own args. */
  args?:
    | {
        questions?: HitlQuestion[] | string;
        [key: string]: unknown;
      }
    | Record<string, unknown>
    | null;
  [key: string]: unknown;
}

export interface HitlReviewConfig {
  action_name?: string;
  allowed_decisions?: ('approve' | 'reject' | 'respond' | 'edit' | string)[];
  [key: string]: unknown;
}

export interface HitlRequest {
  pending_id: string;
  action_requests?: HitlActionRequest[];
  review_configs?: HitlReviewConfig[];
  message?: string;
  description?: string;
  tool?: string;
  name?: string;
  action?: string;
  arguments?: unknown;
  args?: unknown;
  [key: string]: unknown;
}

export interface TurnAttachment {
  type: 'image' | 'file';
  workspace_path: string;
  filename?: string;
  media_type?: string;
  /**
   * JWT-protected relative preview/download path from the upload response
   * (`/api/agents/…/media/preview?…`). Used when building vision content
   * blocks and when rendering thumbnails; never a host absolute URL.
   */
  url?: string;
  /**
   * Local file URI for optimistic bubble thumbnails. Client-only — stripped
   * before the WebSocket frame is sent.
   */
  local_uri?: string;
}

export interface UserTurnFrame {
  type: 'user_turn';
  /** Plain-text shorthand; omit when `messages` already carries the text block. */
  text?: string;
  thread_id?: string;
  model?: string;
  reasoning_mode?: ReasoningMode;
  reasoning_effort?: string;
  conversation_mode?: ConversationMode;
  knowledge_base_ids?: string[];
  delivery?: 'auto' | 'steer' | 'follow_up';
  client_pending_id?: string;
  expected_turn_id?: string;
  /**
   * Convenience list — `ChatSocket.sendUserTurn` rewrites these into
   * OpenAI-style `messages[].content` image/file blocks (the server ignores
   * a top-level `attachments` field).
   */
  attachments?: TurnAttachment[];
  /** OpenAI-style messages; preferred wire form when attachments are present. */
  messages?: { role: string; content: unknown; id?: string }[];
}

export type ClientFrame =
  | UserTurnFrame
  | { type: 'ping' }
  | { type: 'subscribe'; thread_id: string }
  | { type: 'cancel'; thread_id: string }
  | {
      type: 'device_tools.register';
      tools: {
        name: string;
        description: string;
        input_schema: Record<string, unknown>;
        requires_confirmation: boolean;
      }[];
    }
  | { type: 'device_tool_result'; call_id: string; output?: unknown; error?: string }
  | {
      type: 'steer_remove';
      thread_id: string;
      turn_id: string;
      client_pending_id: string;
      pending_id: string;
    };

/**
 * A file the assistant sent during a turn. Workspace files arrive as a
 * JWT-protected `url` (`workspace/download` or `media/preview`) with an
 * optional `path`; files the server could not copy into the workspace
 * arrive inline as base64 `data` (`tool_media.py`, `ws_channel.py`).
 */
export interface AttachmentFrame {
  type: 'attachment';
  kind: 'image' | 'video' | 'audio' | 'file' | string;
  url?: string;
  preview_url?: string;
  path?: string;
  data?: string;
  mime_type?: string;
  filename?: string;
  alt_text?: string;
  thread_id?: string;
  turn_id?: string;
}

export type ServerFrame =
  | { type: 'turn.started'; turn_id: string; seq: number; phase: string; thread_id?: string }
  | { type: 'turn.resumed'; thread_id?: string }
  | {
      type: 'turn.ended';
      turn_id: string;
      failed: boolean | null;
      hitl_paused?: boolean;
      thread_id?: string;
    }
  | {
      type: 'user';
      content: string;
      message_id?: string;
      thread_id?: string;
      attachments?: TurnAttachment[];
      /** Set when this bubble is the drained steer, not a new turn. */
      meta?: { steer?: boolean };
    }
  | { type: 'token'; content: string; thread_id?: string }
  | { type: 'reasoning'; content: string; thread_id?: string }
  | {
      type: 'tool_call_chunk';
      name: string;
      args: unknown;
      index: number;
      display_name?: string;
      thread_id?: string;
    }
  | {
      /**
       * The server forwards the harness chunk: `messages` holds the finished
       * tool messages (`content`, `tool_call_id`, `name`, `status`). The flat
       * `name` / `id` / `output` form is accepted too. Read it through
       * `toolResultsFromFrame` (`src/core/chat/tool-results.ts`).
       */
      type: 'tool_result';
      node?: string;
      messages?: unknown[];
      name?: string;
      id?: string;
      output?: unknown;
      artifact?: unknown;
      display_name?: string;
      thread_id?: string;
    }
  | { type: 'state_update'; node: string; thread_id?: string }
  | {
      type: 'hitl_required';
      request: HitlRequest;
      thread_id?: string;
    }
  | {
      type: 'done';
      duration_ms?: number;
      hitl_paused?: boolean;
      team_member_continuing?: boolean;
      team_wrapup?: boolean;
      conversation_mode?: ConversationMode;
      pending_plan_path?: string;
      thread_id?: string;
    }
  | { type: 'error'; message: string; error_code?: string; thread_id?: string }
  | { type: 'thread_title'; thread_id: string; title: string }
  | AttachmentFrame
  | { type: 'pong' }
  | { type: 'turn_status'; thread_id: string; active: boolean }
  | {
      type: 'device_tool_call';
      call_id: string;
      name: string;
      input: unknown;
      thread_id?: string;
    }
  | {
      type: 'steer.ack';
      status: string;
      reason?: string;
      turn_id?: string;
      pending_id?: string;
      client_pending_id?: string;
      queue_length?: number;
      already_drained?: boolean;
    }
  | { type: string; [key: string]: unknown }; // forward-compat: unknown frames are ignored, never crash

// ---------------------------------------------------------------------------
// Models (GET /api/providers/resolved)
// ---------------------------------------------------------------------------

/** How a model exposes thinking; server-normalized (`reasoning_capability`). */
export interface ReasoningCapability {
  supported: boolean;
  /** False when thinking cannot be switched off (no `disabled` choice). */
  toggle: boolean;
  default_mode: ReasoningMode;
  /** Effort levels the model accepts; empty when it has none. */
  efforts: string[];
  default_effort?: string | null;
  effort_type?: string;
  /** `status_only` = the model always thinks and takes no settings. */
  adapter: string;
}

/** One chat model the caller may select. Its ref is `provider_name/model`. */
export interface ResolvedModel {
  provider_id?: number;
  provider_name: string;
  provider_kind?: string;
  model: string;
  name?: string | null;
  reasoning?: boolean | null;
  reasoning_config?: ReasoningCapability | null;
}

/** Per-model thinking default from the user's preferences (`model_reasoning`). */
export interface ModelReasoningPreference {
  mode: ReasoningMode;
  effort?: string | null;
}

// ---------------------------------------------------------------------------
// Knowledge bases, cron, proactive care
// ---------------------------------------------------------------------------

export interface KnowledgeBase {
  knowledge_base_id: string;
  name: string;
  description: string | null;
  /** The owner's "include in my chats by default" flag. */
  default_open?: boolean;
  shared: boolean;
  /** Numeric user id of the owner; only the owner (or an admin) may write. */
  owner_user_id?: number | string;
  owner_username: string | null;
  icon_url: string | null;
  doc_count?: number;
}

/**
 * Indexing state of a file document. New uploads start `pending`, the
 * worker flips them to `processing`, then `ready` or `failed`.
 */
export type KnowledgeDocumentStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface KnowledgeDocument {
  /** Primary id; some payloads only send `document_id`. */
  id?: string;
  path: string;
  /** Basename; folders and files both carry this. */
  filename: string;
  /** True for folder rows; omit/false = file. */
  is_dir?: boolean;
  byte_size?: number;
  updated_at?: number | string | null;
  /** Alias of `id` on some payloads. */
  document_id?: string;
  /** Indexing state (`KnowledgeDocumentStatus`); unknown values show no status. */
  status?: string;
  /** Indexer failure text when `status` is `failed` (server wording, untranslated). */
  error_message?: string;
  chunk_count?: number;
}

export type CronTrigger = string; // "cron:0 9 * * *" | "interval:3600" | "date:…" | "agently:…"

/**
 * How a cron job delivers: `text` posts the prompt as a plain reminder
 * (no model call); `agent` runs it as a real assistant turn. The server
 * defaults to `text`, so anything the app creates as an instruction must
 * say `agent` explicitly. `script` jobs (created on the web) carry code or
 * a workspace path in `prompt`; the app never creates or edits them.
 */
export type CronTaskType = 'text' | 'agent' | 'script';

export interface CronJob {
  id: string;
  name: string | null;
  trigger: CronTrigger;
  prompt: string;
  enabled: boolean;
  /** Epoch seconds of the last run; the server sends no next-run time. */
  last_run_at?: number | null;
  /** `ok`, `error`, or `missed` (a one-shot that never ran). */
  last_status?: string | null;
  last_error?: string | null;
  task_type?: CronTaskType;
}

/**
 * One execution of a cron job (`GET …/cron/{cron_id}/runs`, newer servers
 * only). Times are epoch seconds. `status` is one of `queued`, `running`,
 * `waiting_approval`, `succeeded`, `failed`, `cancelled`, `timed_out`; an
 * in-progress row carries the conversation's live phase.
 */
export interface CronRun {
  run_id: string;
  cron_id: string;
  /** Conversation the run wrote into; empty until it has one. */
  thread_id: string;
  status: string;
  started_at: number | null;
  finished_at: number | null;
  /** Start of the reply (or the reminder text) once the run finished. */
  summary: string;
  error: string | null;
  pending_id: string | null;
  created_at: number;
  /** True when `status` comes from the live conversation, not the row. */
  live?: boolean;
}

export interface CronRunPage {
  items: CronRun[];
  total: number;
  page: number;
  page_size: number;
}

export interface ProactiveCareConfig {
  enabled: boolean;
  active_hours_start: string;
  active_hours_end: string;
  min_interval_hours: number;
  max_interval_hours: number;
}

export interface DashboardPush {
  type: 'dashboard_push';
  agent_id: string;
  thread_id: string | null;
  text: string;
  agent_name: string | null;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

// ── Token usage (src/octop/api/routers/usage.py) ────────────────────────────

/** Time scope of a usage query. Dates are `YYYY-MM-DD`, months `YYYY-MM`. */
export type UsageWindow =
  | 'today'
  | 'yesterday'
  | 'last_7d'
  | 'last_30d'
  | 'all'
  | `day:${string}`
  | `month:${string}`
  | `range:${string}:${string}`;

export type UsageGranularity = 'total' | 'by_day' | 'by_agent' | 'by_model' | 'by_user';

export interface UsageCounters {
  input_tokens: number;
  uncached_input_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  model_calls: number;
  turns: number;
}

/**
 * One slice of a summary. `key` is the day (`YYYY-MM-DD`), agent id, model
 * name (`(unknown)` when the ledger has none) or user id; `label` is the
 * display name where the server knows one (expert names, user names).
 */
export interface UsageBucket extends UsageCounters {
  key: string;
  label: string;
}

export interface UsageSummary extends UsageCounters {
  window: string;
  granularity: string;
  /** Unix seconds; `range_start` is 0 for the `all` window. */
  range_start: number;
  range_end: number;
  /** Whole percent of input tokens served from cache. */
  cache_hit_percent: number;
  avg_per_turn: number;
  /** `by_day` is newest first; the others are largest first. At most 100. */
  buckets: UsageBucket[];
}

export interface HealthStatus {
  ok: boolean;
  started_at?: string;
  db?: string;
  users_loaded?: number;
  agents_running?: number;
}

export interface Preferences {
  locale: string | null;
  preferred_model?: string | null;
  model_reasoning?: Record<string, ModelReasoningPreference>;
  timezone?: string | null;
}

export interface UploadResult {
  workspace_path: string;
  url: string;
  /** Alias of `url` on newer servers. */
  access_url?: string;
  filename: string;
  media_type: string;
  path?: string;
}

// ---------------------------------------------------------------------------
// Voice (STT / TTS active config)
// ---------------------------------------------------------------------------

export type VoiceCapability = 'stt' | 'tts' | 'both';

export interface ActiveVoice {
  stt: string;
  tts: string;
  /** True when the active STT provider can stream over WebSocket. */
  stt_realtime?: boolean;
}

export interface VoiceProvider {
  id: number;
  name: string;
  kind: string;
  capability: VoiceCapability;
  enabled: boolean;
  note?: string | null;
}

export interface VoiceTranscribeResult {
  text: string;
  confidence?: number | null;
}
