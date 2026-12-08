import {
  KNOWLEDGE_NAME_MAX,
  editableKnowledgeName,
  knowledgeNameProblem,
  renamedKnowledgeName,
  splitKnowledgeFileName,
} from '../names';

describe('knowledgeNameProblem', () => {
  it('rejects blank names', () => {
    expect(knowledgeNameProblem('   ', 'base')).toBe('empty');
  });

  it('enforces the per-kind length cap on the trimmed name', () => {
    expect(knowledgeNameProblem('a'.repeat(KNOWLEDGE_NAME_MAX.base), 'base')).toBeNull();
    expect(knowledgeNameProblem('a'.repeat(KNOWLEDGE_NAME_MAX.base + 1), 'base')).toBe('tooLong');
    expect(knowledgeNameProblem(` ${'a'.repeat(KNOWLEDGE_NAME_MAX.note)} `, 'note')).toBeNull();
    expect(knowledgeNameProblem('a'.repeat(KNOWLEDGE_NAME_MAX.document + 1), 'document')).toBe(
      'tooLong',
    );
  });

  it('rejects path separators and dot segments in document names only', () => {
    expect(knowledgeNameProblem('a/b', 'document')).toBe('separator');
    expect(knowledgeNameProblem('a\\b', 'note')).toBe('separator');
    expect(knowledgeNameProblem('..', 'document')).toBe('separator');
    expect(knowledgeNameProblem('Q1/Q2 plans', 'base')).toBeNull();
  });
});

describe('file name helpers', () => {
  it('splits on the last dot and keeps dotfiles whole', () => {
    expect(splitKnowledgeFileName('report.final.pdf')).toEqual({
      stem: 'report.final',
      suffix: '.pdf',
    });
    expect(splitKnowledgeFileName('README')).toEqual({ stem: 'README', suffix: '' });
    expect(splitKnowledgeFileName('.env')).toEqual({ stem: '.env', suffix: '' });
  });

  it('keeps a file extension across a rename', () => {
    expect(renamedKnowledgeName('plan.md', ' Roadmap ', false)).toBe('Roadmap.md');
    expect(renamedKnowledgeName('notes', 'ideas', false)).toBe('ideas');
  });

  it('renames folders verbatim', () => {
    expect(renamedKnowledgeName('drafts', ' archive.2026 ', true)).toBe('archive.2026');
  });

  it('starts a rename from the stem for files and the full name for folders', () => {
    expect(editableKnowledgeName('plan.md', false)).toBe('plan');
    expect(editableKnowledgeName('v1.2', true)).toBe('v1.2');
  });
});
