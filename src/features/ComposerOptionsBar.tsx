import { useState } from 'react';
import { BookOpen, Cpu } from 'lucide-react-native';

import { ComposerOptionChip, ComposerOptionsRow } from '@/components/ComposerOptions';
import { DEFAULT_CONVERSATION_MODE } from '@/core/composer/conversation-mode';
import { knowledgeSummary } from '@/core/composer/knowledge-choice';
import { modelName, reasoningSummary, type ReasoningSummary } from '@/core/composer/model-choice';
import { ConversationModeIcon } from '@/features/conversation-mode-icon';
import { ConversationModeSheet } from '@/features/ConversationModeSheet';
import { KnowledgePickerSheet } from '@/features/KnowledgePickerSheet';
import { ModelPickerSheet } from '@/features/ModelPickerSheet';
import type { ConversationModeState } from '@/features/useConversationMode';
import type { KnowledgeChoiceState } from '@/features/useKnowledgeChoice';
import type { ModelChoiceState } from '@/features/useModelChoice';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { useTokens } from '@/theme';

type Sheet = 'model' | 'mode' | 'knowledge' | null;

/**
 * The composer's one entry point for per-conversation settings: a chip per
 * available control, each opening its sheet. Renders nothing when the
 * server offers none of them, so older servers keep the plain composer.
 */
export function ComposerOptionsBar({
  model,
  mode,
  knowledge,
}: {
  model: ModelChoiceState;
  mode?: ConversationModeState;
  knowledge?: KnowledgeChoiceState;
}) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const [sheet, setSheet] = useState<Sheet>(null);

  const showModel = model.available && model.choice !== null;
  const currentMode = mode?.mode ?? null;
  const knowledgeIds = knowledge?.available ? knowledge.selected : null;
  if (!showModel && !currentMode && !knowledgeIds) {
    return null;
  }

  const open = (next: Exclude<Sheet, null>) => {
    haptics.selection();
    setSheet(next);
  };
  const close = () => setSheet(null);

  const thinkingText = (summary: ReasoningSummary | null): string | undefined => {
    if (!summary) {
      return undefined;
    }
    if (summary.kind === 'always') {
      return strings.composer.reasoningAlways;
    }
    if (summary.kind === 'effort') {
      return summary.effort;
    }
    return summary.mode === 'auto'
      ? strings.composer.reasoningAuto
      : summary.mode === 'enabled'
        ? strings.composer.reasoningOn
        : strings.composer.reasoningOff;
  };

  const choice = model.choice;
  const name = choice?.model ? modelName(choice.model, model.catalog) : strings.composer.modelAuto;
  const thinking = choice ? thinkingText(reasoningSummary(choice, model.catalog)) : undefined;

  const knowledgeText = (): string | null => {
    if (!knowledge || !knowledgeIds) {
      return null;
    }
    const summary = knowledgeSummary(knowledgeIds, knowledge.bases);
    if (summary.kind === 'none') {
      return null;
    }
    return summary.kind === 'one'
      ? summary.name
      : strings.composer.knowledgeChipCount(summary.count);
  };
  const knowledgeValue = knowledgeText();

  return (
    <>
      <ComposerOptionsRow>
        {currentMode ? (
          <ComposerOptionChip
            icon={
              <ConversationModeIcon
                mode={currentMode}
                size={14}
                color={currentMode === DEFAULT_CONVERSATION_MODE ? t.textSecondary : t.accent}
              />
            }
            label={strings.composer.modeChips[currentMode]}
            accessibilityLabel={strings.composer.modeChipLabel(strings.composer.modes[currentMode])}
            highlighted={currentMode !== DEFAULT_CONVERSATION_MODE}
            onPress={() => open('mode')}
            testID="composer-option-mode"
          />
        ) : null}
        {showModel ? (
          <ComposerOptionChip
            icon={<Cpu size={14} color={t.textSecondary} />}
            label={thinking ? `${name} · ${thinking}` : name}
            accessibilityLabel={strings.composer.modelChipLabel(name, thinking)}
            onPress={() => open('model')}
            testID="composer-option-model"
          />
        ) : null}
        {knowledgeIds ? (
          <ComposerOptionChip
            icon={<BookOpen size={14} color={knowledgeValue ? t.accent : t.textSecondary} />}
            label={knowledgeValue ?? strings.composer.knowledgeChip}
            accessibilityLabel={strings.composer.knowledgeChipLabel(knowledgeValue)}
            highlighted={knowledgeValue !== null}
            onPress={() => open('knowledge')}
            testID="composer-option-knowledge"
          />
        ) : null}
      </ComposerOptionsRow>
      {showModel ? (
        <ModelPickerSheet visible={sheet === 'model'} onClose={close} state={model} />
      ) : null}
      {knowledge && knowledgeIds ? (
        <KnowledgePickerSheet visible={sheet === 'knowledge'} onClose={close} state={knowledge} />
      ) : null}
      {mode && currentMode ? (
        <ConversationModeSheet
          visible={sheet === 'mode'}
          onClose={close}
          mode={currentMode}
          onSelect={next => mode.select(next)}
        />
      ) : null}
    </>
  );
}
