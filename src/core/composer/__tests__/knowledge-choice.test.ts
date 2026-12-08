import type { KnowledgeBase } from '../../api/types';
import {
  filterKnowledgeBases,
  initialKnowledgeSelection,
  knowledgeDefaults,
  knowledgePickerApplies,
  knowledgeSummary,
  knowledgeTurnFields,
  toggleKnowledgeBase,
} from '../knowledge-choice';

function base(id: string, name = id, description: string | null = null): KnowledgeBase {
  return {
    knowledge_base_id: id,
    name,
    description,
    shared: false,
    owner_username: null,
    icon_url: null,
  };
}

const bases = [base('kb-a', 'Handbook', 'Team policies'), base('kb-b', 'Recipes'), base('kb-c')];

describe('knowledgePickerApplies', () => {
  it('applies to experts and managed runners on this server', () => {
    expect(knowledgePickerApplies({ agentId: 'main', agentKind: 'expert' })).toBe(true);
    expect(knowledgePickerApplies({ agentId: 'runner', agentKind: 'managed' })).toBe(true);
  });

  it('skips team rooms and bridge experts', () => {
    expect(knowledgePickerApplies({ agentId: 'room', agentKind: 'team' })).toBe(false);
    expect(knowledgePickerApplies({ agentId: 'bridge:peer:x', agentKind: 'expert' })).toBe(false);
  });
});

describe('knowledgeDefaults', () => {
  it('unions default-on bases with the expert picks, once each', () => {
    expect(
      knowledgeDefaults({ bases, defaultOpenIds: ['kb-b'], expertIds: ['kb-a', 'kb-b'] }),
    ).toEqual(['kb-b', 'kb-a']);
  });

  it('drops ids that are no longer visible', () => {
    expect(
      knowledgeDefaults({ bases, defaultOpenIds: ['gone'], expertIds: ['kb-c', 'hidden'] }),
    ).toEqual(['kb-c']);
  });

  it('tolerates an expert without picks', () => {
    expect(knowledgeDefaults({ bases, defaultOpenIds: [], expertIds: undefined })).toEqual([]);
  });
});

describe('initialKnowledgeSelection', () => {
  it('starts a new conversation on the defaults even with a saved pick', () => {
    expect(
      initialKnowledgeSelection({ isNew: true, saved: ['kb-c'], defaults: ['kb-a'], bases }),
    ).toEqual(['kb-a']);
  });

  it('reopens an existing conversation with the saved pick, even an empty one', () => {
    expect(
      initialKnowledgeSelection({ isNew: false, saved: [], defaults: ['kb-a'], bases }),
    ).toEqual([]);
    expect(
      initialKnowledgeSelection({ isNew: false, saved: ['kb-c', 'gone'], defaults: [], bases }),
    ).toEqual(['kb-c']);
  });

  it('falls back to the defaults when nothing was saved', () => {
    expect(
      initialKnowledgeSelection({ isNew: false, saved: null, defaults: ['kb-b'], bases }),
    ).toEqual(['kb-b']);
  });
});

describe('toggleKnowledgeBase', () => {
  it('adds at the end and removes in place', () => {
    expect(toggleKnowledgeBase(['kb-a'], 'kb-c')).toEqual(['kb-a', 'kb-c']);
    expect(toggleKnowledgeBase(['kb-a', 'kb-c'], 'kb-a')).toEqual(['kb-c']);
  });
});

describe('knowledgeTurnFields', () => {
  it('always states the list, an empty one included', () => {
    expect(knowledgeTurnFields(['kb-a'])).toEqual({ knowledge_base_ids: ['kb-a'] });
    expect(knowledgeTurnFields([])).toEqual({ knowledge_base_ids: [] });
  });

  it('sends nothing when the picker does not apply', () => {
    expect(knowledgeTurnFields(null)).toEqual({});
  });
});

describe('filterKnowledgeBases', () => {
  it('matches name or description, ignoring case', () => {
    expect(filterKnowledgeBases(bases, 'POLICIES').map(item => item.knowledge_base_id)).toEqual([
      'kb-a',
    ]);
    expect(filterKnowledgeBases(bases, 'rec').map(item => item.knowledge_base_id)).toEqual([
      'kb-b',
    ]);
    expect(filterKnowledgeBases(bases, '  ')).toHaveLength(3);
  });
});

describe('knowledgeSummary', () => {
  it('names a single base and counts several', () => {
    expect(knowledgeSummary([], bases)).toEqual({ kind: 'none' });
    expect(knowledgeSummary(['kb-b'], bases)).toEqual({ kind: 'one', name: 'Recipes' });
    expect(knowledgeSummary(['kb-a', 'kb-b'], bases)).toEqual({ kind: 'many', count: 2 });
  });
});
