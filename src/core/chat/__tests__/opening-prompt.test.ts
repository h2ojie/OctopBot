import { OpeningPrompt } from '../opening-prompt';

describe('OpeningPrompt', () => {
  it('does nothing when the screen opened without a prompt', () => {
    const prompt = new OpeningPrompt();
    expect(prompt.take(null)).toEqual({ echo: false, deliver: false });
  });

  it('echoes and delivers on the first connection', () => {
    const prompt = new OpeningPrompt();
    expect(prompt.take('hello')).toEqual({ echo: true, deliver: true });
  });

  it('never re-sends once delivered, however often the connection is rebuilt', () => {
    const prompt = new OpeningPrompt();
    prompt.take('hello');
    prompt.settle();
    // e.g. the notification switch or the app language changed mid-thread
    expect(prompt.take('hello')).toEqual({ echo: false, deliver: false });
    expect(prompt.take('hello')).toEqual({ echo: false, deliver: false });
  });

  it('re-delivers without a second echo when a rebuild beat the first send', () => {
    const prompt = new OpeningPrompt();
    expect(prompt.take('hello')).toEqual({ echo: true, deliver: true });
    // The first connection was torn down before the prompt went out.
    expect(prompt.take('hello')).toEqual({ echo: false, deliver: true });
    prompt.settle();
    expect(prompt.take('hello')).toEqual({ echo: false, deliver: false });
  });

  it('treats a different prompt as a new opening', () => {
    const prompt = new OpeningPrompt();
    prompt.take('hello');
    prompt.settle();
    expect(prompt.take('another')).toEqual({ echo: true, deliver: true });
  });
});
