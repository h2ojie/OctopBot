import type { ReasoningCapability, ResolvedModel } from '../../api/types';
import {
  chooseModel,
  filterModels,
  initialModelChoice,
  isStaleModel,
  modelName,
  modelPickerApplies,
  modelThreadPatch,
  modelTurnFields,
  reasoningEfforts,
  reasoningModes,
  reasoningSummary,
  withReasoningEffort,
  withReasoningMode,
} from '../model-choice';

function capability(overrides: Partial<ReasoningCapability> = {}): ReasoningCapability {
  return {
    supported: true,
    toggle: true,
    default_mode: 'auto',
    efforts: [],
    default_effort: null,
    effort_type: 'enum',
    adapter: 'thinking',
    ...overrides,
  };
}

const CATALOG: ResolvedModel[] = [
  { provider_name: 'alpha', model: 'plain-1', name: 'Plain One' },
  {
    provider_name: 'beta',
    model: 'think-2',
    name: 'Think Two',
    reasoning_config: capability({ efforts: ['high', 'max'], default_effort: 'high' }),
  },
  {
    provider_name: 'beta',
    model: 'always-3',
    reasoning_config: capability({ adapter: 'status_only', toggle: false }),
  },
  {
    provider_name: 'gamma',
    model: 'sticky-4',
    reasoning_config: capability({ toggle: false, default_mode: 'enabled' }),
  },
];

describe('initialModelChoice', () => {
  it('opens on the thread model, then the expert default, then Auto', () => {
    expect(
      initialModelChoice({
        sticky: { model_ref: 'alpha/plain-1' },
        expertDefault: 'beta/think-2',
        catalog: CATALOG,
        preferences: {},
      }).model,
    ).toBe('alpha/plain-1');
    expect(
      initialModelChoice({ expertDefault: 'beta/think-2', catalog: CATALOG, preferences: {} })
        .model,
    ).toBe('beta/think-2');
    expect(
      initialModelChoice({ sticky: null, expertDefault: null, catalog: CATALOG, preferences: {} }),
    ).toEqual({ model: null, reasoningMode: 'auto', reasoningEffort: null });
  });

  it('prefers sticky thinking, then the account preference, then the model default', () => {
    expect(
      initialModelChoice({
        sticky: { reasoning_mode: 'disabled', reasoning_effort: 'max' },
        expertDefault: 'beta/think-2',
        catalog: CATALOG,
        preferences: { 'beta/think-2': { mode: 'enabled', effort: 'high' } },
      }),
    ).toEqual({ model: 'beta/think-2', reasoningMode: 'disabled', reasoningEffort: 'max' });
    expect(
      initialModelChoice({
        expertDefault: 'beta/think-2',
        catalog: CATALOG,
        preferences: { 'beta/think-2': { mode: 'enabled', effort: 'max' } },
      }),
    ).toEqual({ model: 'beta/think-2', reasoningMode: 'enabled', reasoningEffort: 'max' });
    expect(
      initialModelChoice({ expertDefault: 'beta/think-2', catalog: CATALOG, preferences: {} }),
    ).toEqual({ model: 'beta/think-2', reasoningMode: 'auto', reasoningEffort: 'high' });
  });
});

describe('choosing', () => {
  it('resets thinking to the new model defaults', () => {
    expect(chooseModel('gamma/sticky-4', CATALOG, {})).toEqual({
      model: 'gamma/sticky-4',
      reasoningMode: 'enabled',
      reasoningEffort: null,
    });
    expect(chooseModel(null, CATALOG, {})).toEqual({
      model: null,
      reasoningMode: 'auto',
      reasoningEffort: null,
    });
  });

  it('turns thinking on when an effort is picked while it is off', () => {
    const off = withReasoningMode(chooseModel('beta/think-2', CATALOG, {}), 'disabled');
    expect(withReasoningEffort(off, 'max')).toMatchObject({
      reasoningMode: 'enabled',
      reasoningEffort: 'max',
    });
    const auto = chooseModel('beta/think-2', CATALOG, {});
    expect(withReasoningEffort(auto, 'max').reasoningMode).toBe('auto');
  });
});

describe('thinking options', () => {
  it('offers Off only when the model can switch thinking off', () => {
    expect(reasoningModes(CATALOG[1].reasoning_config ?? null)).toEqual([
      'auto',
      'enabled',
      'disabled',
    ]);
    expect(reasoningModes(CATALOG[3].reasoning_config ?? null)).toEqual(['auto', 'enabled']);
  });

  it('offers nothing for plain and always-thinking models', () => {
    expect(reasoningModes(null)).toEqual([]);
    expect(reasoningModes(CATALOG[2].reasoning_config ?? null)).toEqual([]);
    expect(reasoningEfforts(CATALOG[2].reasoning_config ?? null)).toEqual([]);
    expect(reasoningEfforts(CATALOG[1].reasoning_config ?? null)).toEqual(['high', 'max']);
  });

  it('ignores capabilities the server marks unsupported', () => {
    const catalog: ResolvedModel[] = [
      { provider_name: 'x', model: 'y', reasoning_config: capability({ supported: false }) },
    ];
    expect(
      reasoningSummary({ model: 'x/y', reasoningMode: 'auto', reasoningEffort: null }, catalog),
    ).toBeNull();
  });

  it('summarizes thinking for the chip', () => {
    expect(
      reasoningSummary(
        { model: 'alpha/plain-1', reasoningMode: 'auto', reasoningEffort: null },
        CATALOG,
      ),
    ).toBeNull();
    expect(
      reasoningSummary(
        { model: 'beta/always-3', reasoningMode: 'auto', reasoningEffort: null },
        CATALOG,
      ),
    ).toEqual({ kind: 'always' });
    expect(
      reasoningSummary(
        { model: 'beta/think-2', reasoningMode: 'enabled', reasoningEffort: 'max' },
        CATALOG,
      ),
    ).toEqual({ kind: 'effort', effort: 'max' });
    expect(
      reasoningSummary(
        { model: 'beta/think-2', reasoningMode: 'disabled', reasoningEffort: 'max' },
        CATALOG,
      ),
    ).toEqual({ kind: 'mode', mode: 'disabled' });
  });
});

describe('wire fields', () => {
  it('omits the model when it is the expert default or Auto', () => {
    const choice = {
      model: 'beta/think-2',
      reasoningMode: 'enabled' as const,
      reasoningEffort: 'high',
    };
    expect(modelTurnFields(choice, 'beta/think-2')).toEqual({
      reasoning_mode: 'enabled',
      reasoning_effort: 'high',
    });
    expect(modelTurnFields(choice, 'alpha/plain-1')).toEqual({
      model: 'beta/think-2',
      reasoning_mode: 'enabled',
      reasoning_effort: 'high',
    });
    expect(
      modelTurnFields({ model: null, reasoningMode: 'auto', reasoningEffort: null }, null),
    ).toEqual({ reasoning_mode: 'auto' });
  });

  it('sends nothing before a choice exists', () => {
    expect(modelTurnFields(null, 'beta/think-2')).toEqual({});
  });

  it('patches the thread with an explicit null for Auto', () => {
    expect(modelThreadPatch({ model: null, reasoningMode: 'auto', reasoningEffort: null })).toEqual(
      { model_ref: null, reasoning_mode: 'auto', reasoning_effort: null },
    );
  });
});

describe('availability and lookup', () => {
  it('hides the picker for bridge and managed experts and empty catalogs', () => {
    expect(modelPickerApplies({ agentId: 'main', agentKind: 'expert', catalog: CATALOG })).toBe(
      true,
    );
    expect(modelPickerApplies({ agentId: 'team-1', agentKind: 'team', catalog: CATALOG })).toBe(
      true,
    );
    expect(
      modelPickerApplies({ agentId: 'bridge:peer:abc', agentKind: 'expert', catalog: CATALOG }),
    ).toBe(false);
    expect(modelPickerApplies({ agentId: 'ops', agentKind: 'managed', catalog: CATALOG })).toBe(
      false,
    );
    expect(modelPickerApplies({ agentId: 'main', agentKind: 'expert', catalog: [] })).toBe(false);
    expect(modelPickerApplies({ agentId: 'main', agentKind: 'expert', catalog: null })).toBe(false);
  });

  it('flags overrides the catalog no longer offers, but keeps the expert default', () => {
    expect(isStaleModel('gone/model', null, CATALOG)).toBe(true);
    expect(isStaleModel('gone/model', 'gone/model', CATALOG)).toBe(false);
    expect(isStaleModel('alpha/plain-1', null, CATALOG)).toBe(false);
    expect(isStaleModel(null, null, CATALOG)).toBe(false);
  });

  it('names models from the catalog, else from the ref', () => {
    expect(modelName('beta/think-2', CATALOG)).toBe('Think Two');
    expect(modelName('beta/always-3', CATALOG)).toBe('always-3');
    expect(modelName('other/vendor/model', CATALOG)).toBe('vendor/model');
    expect(modelName('bare', CATALOG)).toBe('bare');
  });

  it('filters by name, id or provider', () => {
    expect(filterModels(CATALOG, '  THINK ').map(m => m.model)).toEqual(['think-2']);
    expect(filterModels(CATALOG, 'beta').map(m => m.model)).toEqual(['think-2', 'always-3']);
    expect(filterModels(CATALOG, '')).toHaveLength(CATALOG.length);
  });
});
