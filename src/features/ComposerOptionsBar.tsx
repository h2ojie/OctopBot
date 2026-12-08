import { useState } from 'react';
import { Cpu } from 'lucide-react-native';

import { ComposerOptionChip, ComposerOptionsRow } from '@/components/ComposerOptions';
import { modelName, reasoningSummary, type ReasoningSummary } from '@/core/composer/model-choice';
import { ModelPickerSheet } from '@/features/ModelPickerSheet';
import type { ModelChoiceState } from '@/features/useModelChoice';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { useTokens } from '@/theme';

type Sheet = 'model' | null;

/**
 * The composer's one entry point for per-conversation settings: a chip per
 * available control, each opening its sheet. Renders nothing when the
 * server offers none of them, so older servers keep the plain composer.
 */
export function ComposerOptionsBar({ model }: { model: ModelChoiceState }) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const [sheet, setSheet] = useState<Sheet>(null);

  const showModel = model.available && model.choice !== null;
  if (!showModel) {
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

  return (
    <>
      <ComposerOptionsRow>
        <ComposerOptionChip
          icon={<Cpu size={14} color={t.textSecondary} />}
          label={thinking ? `${name} · ${thinking}` : name}
          accessibilityLabel={strings.composer.modelChipLabel(name, thinking)}
          onPress={() => open('model')}
          testID="composer-option-model"
        />
      </ComposerOptionsRow>
      <ModelPickerSheet visible={sheet === 'model'} onClose={close} state={model} />
    </>
  );
}
