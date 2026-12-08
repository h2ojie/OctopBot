import type { ServerFrame } from '../api/types';

/** The moments of a reply that earn a haptic. */
export type ReplyHaptic = 'start' | 'finish' | 'attention';

export interface ReplyHapticTracker {
  /** Feeds one frame of this thread; returns the haptic it earns, if any. */
  onFrame: (frame: ServerFrame) => ReplyHaptic | null;
  /** The user stopped the reply: its end is not a success. */
  cancel: () => void;
}

/**
 * Decides which frames of a streamed reply earn a haptic: one tick when the
 * reply starts producing output, one success when it finishes, one cue when
 * it pauses to ask the user. Never one per token. Pure state over the frame
 * sequence; the screen decides whether haptics may play at all.
 */
export function createReplyHapticTracker(): ReplyHapticTracker {
  // A reply is in progress and its end has not been announced yet.
  let active = false;
  // This turn's first output has already been ticked. Reset only by a new
  // turn: a pause for approval or a queued message folded into the turn
  // continues the same reply.
  let started = false;
  // The user stopped this turn: output still in flight must not reopen it.
  let stopped = false;

  return {
    onFrame: frame => {
      switch (frame.type) {
        case 'turn.started':
          active = true;
          started = false;
          stopped = false;
          return null;
        case 'turn.resumed':
          // Sent mid-turn when queued messages are folded in, and as part of
          // the state replayed on reconnect. Either way the turn began
          // earlier: no second start tick.
          if (!active && !stopped) {
            active = true;
            started = true;
          }
          return null;
        case 'turn_status':
          // Joining a reply already under way: no start tick for output the
          // reader did not see begin, but its end still counts.
          if ((frame as { active?: unknown }).active === true) {
            if (!active) {
              active = true;
              started = true;
            }
          } else {
            active = false;
          }
          return null;
        case 'token':
        case 'reasoning': {
          const content = (frame as { content?: unknown }).content;
          if (typeof content !== 'string' || content.length === 0) {
            return null;
          }
          // Output after a pause (the resumed stream after an approval sends
          // no turn frame) reopens the reply so its end is a success.
          active = !stopped;
          if (started) {
            return null;
          }
          started = true;
          return 'start';
        }
        case 'tool_call_chunk':
        case 'tool_result':
          active = !stopped;
          return null;
        case 'hitl_required':
          // The paused stretch's terminal frames are not a success; the reply
          // itself stays the same, so resuming it gives no second start.
          active = false;
          return 'attention';
        case 'turn.ended':
        case 'done': {
          const { hitl_paused: paused, failed } = frame as {
            hitl_paused?: unknown;
            failed?: unknown;
          };
          const finished = active && paused !== true && failed !== true;
          active = false;
          return finished ? 'finish' : null;
        }
        case 'error':
          active = false;
          return null;
        default:
          return null;
      }
    },
    cancel: () => {
      active = false;
      stopped = true;
    },
  };
}
