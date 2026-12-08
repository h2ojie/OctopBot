/** What a (re)built thread connection should do with the opening prompt. */
export interface OpeningPromptStep {
  /** Reset the transcript and show the prompt as the first user bubble. */
  echo: boolean;
  /** Send the prompt over the connection. */
  deliver: boolean;
}

const NOTHING: OpeningPromptStep = { echo: false, deliver: false };

/**
 * The prompt a thread screen sends by itself when it opens (home composer
 * handoff, suggestion pill). It goes out exactly once per screen: the
 * connection may be rebuilt while the screen stays open (session change,
 * development remounts), and a rebuild must neither clear the transcript
 * nor send the prompt a second time.
 *
 * A rebuild that lands before the first connection delivered the prompt
 * still delivers it — the bubble is already on screen, so only the send is
 * repeated, never the echo.
 */
export class OpeningPrompt {
  private text: string | null = null;
  private echoed = false;
  private settled = false;

  /** Called on every connection (re)build with the screen's current prompt. */
  take(text: string | null): OpeningPromptStep {
    if (text === null) {
      return NOTHING;
    }
    if (text !== this.text) {
      this.text = text;
      this.echoed = false;
      this.settled = false;
    }
    if (this.settled) {
      return NOTHING;
    }
    const echo = !this.echoed;
    this.echoed = true;
    return { echo, deliver: true };
  }

  /**
   * The prompt left the screen's hands: it was sent, or the send failed and
   * the retry affordance owns it now. Later rebuilds leave it alone.
   */
  settle(): void {
    this.settled = true;
  }
}
