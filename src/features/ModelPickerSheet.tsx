import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/BottomSheet';
import { ListGroup, ListRow } from '@/components/List';
import { PressableScale } from '@/components/PressableScale';
import { SearchField } from '@/components/SearchField';
import { SegmentedControl } from '@/components/SegmentedControl';
import type { ReasoningMode } from '@/core/api/types';
import {
  filterModels,
  isAlwaysReasoning,
  modelRef,
  reasoningEfforts,
  reasoningModes,
  reasoningOf,
} from '@/core/composer/model-choice';
import type { ModelChoiceState } from '@/features/useModelChoice';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { layout, typeScale, useTokens } from '@/theme';

/**
 * Model + thinking sheet for one conversation. Thinking settings for the
 * current model sit on top (they are adjusted in place); picking a model
 * applies it and closes the sheet, like a system picker list.
 */
export function ModelPickerSheet({
  visible,
  onClose,
  state,
}: {
  visible: boolean;
  onClose: () => void;
  state: ModelChoiceState;
}) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const [query, setQuery] = useState('');
  const { catalog, choice } = state;
  const selected = choice?.model ?? null;
  const capability = reasoningOf(catalog, selected);
  const modes = reasoningModes(capability);
  const efforts = reasoningEfforts(capability);
  const models = filterModels(catalog, query);
  const groups = new Map<string, typeof models>();
  for (const model of models) {
    const group = groups.get(model.provider_name);
    if (group) group.push(model);
    else groups.set(model.provider_name, [model]);
  }
  const showAuto =
    !query.trim() || strings.composer.modelAuto.toLowerCase().includes(query.trim().toLowerCase());

  const modeLabel = (mode: ReasoningMode) =>
    mode === 'auto'
      ? strings.composer.reasoningAuto
      : mode === 'enabled'
        ? strings.composer.reasoningOn
        : strings.composer.reasoningOff;

  const pick = (ref: string | null) => {
    haptics.selection();
    if (ref !== selected) {
      state.selectModel(ref);
    }
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismissed={() => setQuery('')}
      dismissLabel={strings.a11y.closeSheet}
      title={strings.composer.modelTitle}
      subtitle={strings.composer.modelHint}
      headerAction={
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={strings.composer.done}
          testID="model-sheet-done"
          style={styles.done}
          onPress={onClose}
        >
          <Text style={[styles.doneLabel, { color: t.accent }]}>{strings.composer.done}</Text>
        </PressableScale>
      }
      scroll
      testID="model-sheet"
    >
      <View style={styles.body}>
        {isAlwaysReasoning(capability) ? (
          <ListGroup header={strings.composer.reasoningMode}>
            <ListRow title={strings.composer.reasoningAlways} selected last />
          </ListGroup>
        ) : null}
        {modes.length > 0 && choice ? (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[styles.header, { color: t.textTertiary }]}>
              {strings.composer.reasoningMode}
            </Text>
            <SegmentedControl
              options={modes.map(mode => ({ id: mode, label: modeLabel(mode) }))}
              value={choice.reasoningMode}
              onChange={state.selectMode}
              accessibilityLabel={strings.composer.reasoningMode}
            />
          </View>
        ) : null}
        {efforts.length > 0 && choice ? (
          <ListGroup header={strings.composer.reasoningEffort}>
            {efforts.map((effort, index) => (
              <ListRow
                key={effort}
                title={effort}
                selected={choice.reasoningMode !== 'disabled' && choice.reasoningEffort === effort}
                last={index === efforts.length - 1}
                testID={`reasoning-effort-${effort}`}
                onPress={() => {
                  haptics.selection();
                  state.selectEffort(effort);
                }}
              />
            ))}
          </ListGroup>
        ) : null}
        {catalog.length > 0 ? (
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder={strings.composer.modelSearch}
            clearLabel={strings.composer.modelSearchClear}
            testID="model-search"
          />
        ) : null}
        {showAuto ? (
          <ListGroup>
            <ListRow
              title={strings.composer.modelAuto}
              subtitle={strings.composer.modelAutoHint}
              selected={selected === null}
              last
              testID="model-option-auto"
              onPress={() => pick(null)}
            />
          </ListGroup>
        ) : null}
        {[...groups].map(([provider, rows]) => (
          <ListGroup key={provider} header={provider}>
            {rows.map((model, index) => {
              const ref = modelRef(model);
              return (
                <ListRow
                  key={ref}
                  title={model.name || model.model}
                  selected={selected === ref}
                  last={index === rows.length - 1}
                  testID={`model-option-${ref}`}
                  onPress={() => pick(ref)}
                />
              );
            })}
          </ListGroup>
        ))}
        {!showAuto && !models.length ? (
          <Text style={[styles.empty, { color: t.textSecondary }]}>
            {strings.composer.modelEmpty}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 16,
    paddingHorizontal: layout.screenMargin,
    paddingTop: 4,
    paddingBottom: 8,
  },
  section: {
    gap: 6,
  },
  header: {
    ...typeScale.footnote,
    paddingHorizontal: layout.screenMargin,
  },
  done: {
    minHeight: layout.hitTarget,
    minWidth: layout.hitTarget,
    alignItems: 'flex-end',
    justifyContent: 'center',
    // The header row reserves 10pt below the title; centre the label on it.
    marginTop: -12,
  },
  doneLabel: {
    ...typeScale.body,
    fontWeight: '600',
  },
  empty: {
    ...typeScale.subheadline,
    textAlign: 'center',
    paddingVertical: 24,
  },
});
