import {
  hasIndexingDocuments,
  isKnowledgeDocIndexing,
  knowledgeDocState,
  knowledgePollDelayMs,
} from '../status';

describe('knowledgeDocState', () => {
  it('passes the four server states through', () => {
    expect(knowledgeDocState({ status: 'pending' })).toBe('pending');
    expect(knowledgeDocState({ status: 'processing' })).toBe('processing');
    expect(knowledgeDocState({ status: 'ready' })).toBe('ready');
    expect(knowledgeDocState({ status: 'failed' })).toBe('failed');
  });

  it('shows nothing for folders, missing or unknown states', () => {
    expect(knowledgeDocState({ status: 'pending', is_dir: true })).toBeNull();
    expect(knowledgeDocState({})).toBeNull();
    expect(knowledgeDocState({ status: 'queued' })).toBeNull();
  });
});

describe('indexing detection', () => {
  it('treats pending and processing files as indexing', () => {
    expect(isKnowledgeDocIndexing({ status: 'pending' })).toBe(true);
    expect(isKnowledgeDocIndexing({ status: 'processing' })).toBe(true);
    expect(isKnowledgeDocIndexing({ status: 'failed' })).toBe(false);
    expect(isKnowledgeDocIndexing({ status: 'pending', is_dir: true })).toBe(false);
  });

  it('polls only while some file is unsettled', () => {
    expect(hasIndexingDocuments([{ status: 'ready' }, { status: 'processing' }])).toBe(true);
    expect(hasIndexingDocuments([{ status: 'ready' }, { status: 'failed' }])).toBe(false);
    expect(hasIndexingDocuments([])).toBe(false);
  });
});

describe('knowledgePollDelayMs', () => {
  it('backs off as indexing drags on', () => {
    expect(knowledgePollDelayMs(0)).toBe(2_500);
    expect(knowledgePollDelayMs(29_999)).toBe(2_500);
    expect(knowledgePollDelayMs(30_000)).toBe(5_000);
    expect(knowledgePollDelayMs(119_999)).toBe(5_000);
    expect(knowledgePollDelayMs(120_000)).toBe(10_000);
  });
});
