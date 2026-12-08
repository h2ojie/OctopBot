import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRouter } from 'expo-router';
import { BookOpen } from 'lucide-react-native';

import { ScreenHeader, TOP_EDGES } from '@/platform/screen-header';
import { EmptyState, LoadErrorState, RefreshNotice, SkeletonList } from '@/components/ListStates';
import { PressableHighlight } from '@/components/PressableHighlight';
import type { KnowledgeBase } from '@/core/api/types';
import { KnowledgeApi } from '@/core/api/knowledge';
import { classifyLoadError, type LoadErrorKind } from '@/core/api/load-error';
import { useAuth } from '@/features/auth';
import {
  useGatedLoad,
  useTransitionGate,
  type TransitionAwareNavigation,
} from '@/features/use-transition-gate';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import {
  continuousCorners,
  layout,
  radius,
  typeScale,
  useTokens,
  useReadableGutters,
} from '@/theme';

/** Knowledge-base list — browse only; opened from the drawer. */
export function KnowledgeListScreen() {
  const tokens = useTokens();
  const { t: strings } = useI18n();
  const { httpClient, user, ready } = useAuth();
  const router = useRouter();
  const navigation = useNavigation<TransitionAwareNavigation>();
  const insets = useSafeAreaInsets();
  const gutters = useReadableGutters();
  // The first bases fetch waits out the push so a fast LAN reply can never
  // land its render mid-transition.
  const { waitSettled } = useTransitionGate(navigation);

  const [bases, setBases] = useState<KnowledgeBase[] | null>(null);
  const [loadError, setLoadError] = useState<LoadErrorKind | null>(null);
  const [pending, setPending] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback((): Promise<void> => {
    requestSeq.current += 1;
    const seq = requestSeq.current;
    return (async () => {
      try {
        const next = await new KnowledgeApi(httpClient).bases();
        if (seq !== requestSeq.current) {
          return;
        }
        setBases(next);
        setLoadError(null);
      } catch (error) {
        if (seq !== requestSeq.current) {
          return;
        }
        // Bases already on screen stay; a first load shows the error state.
        setLoadError(classifyLoadError(error));
      } finally {
        if (seq === requestSeq.current) {
          setPending(false);
          setRefreshing(false);
        }
      }
    })();
  }, [httpClient]);

  useGatedLoad(waitSettled, ready && !!user, load);

  const onRefresh = () => {
    setRefreshing(true);
    void load();
  };

  const retry = () => {
    setPending(true);
    setLoadError(null);
    void load();
  };

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/chat');
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: tokens.bg }]} testID="knowledge-list">
      <SafeAreaView edges={TOP_EDGES} style={styles.safe}>
        <ScreenHeader title={strings.knowledge.title} onBack={goBack} />
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.content, gutters, { paddingBottom: insets.bottom + 24 }]}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={tokens.accent}
            />
          }
        >
          {bases !== null && loadError !== null ? (
            <View style={styles.notice}>
              <RefreshNotice onRetry={onRefresh} testID="knowledge-list-refresh-failed" />
            </View>
          ) : null}
          {bases === null && loadError !== null ? (
            <LoadErrorState
              title={strings.knowledge.errorTitle}
              error={loadError}
              onRetry={retry}
              retryTestID="knowledge-list-retry"
            />
          ) : bases === null ? (
            <SkeletonList rows={4} />
          ) : bases.length === 0 ? (
            <EmptyState
              icon={<BookOpen size={26} color={tokens.textTertiary} />}
              title={strings.knowledge.emptyTitle}
              hint={strings.knowledge.emptyHint}
            />
          ) : (
            <View
              style={[
                styles.list,
                { backgroundColor: tokens.surface, borderColor: tokens.borderSubtle },
                pending ? styles.dimmed : null,
              ]}
            >
              {bases.map((base, index) => (
                <PressableHighlight
                  key={base.knowledge_base_id}
                  accessibilityRole="button"
                  accessibilityLabel={base.name}
                  testID={`knowledge-base-${base.knowledge_base_id}`}
                  highlightInset="inset"
                  highlightRadius={radius.field}
                  style={[
                    styles.row,
                    index < bases.length - 1
                      ? {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: tokens.separator,
                        }
                      : null,
                  ]}
                  onPress={() => {
                    haptics.selection();
                    router.push({
                      pathname: '/knowledge/[kbId]',
                      params: { kbId: base.knowledge_base_id },
                    });
                  }}
                >
                  <View style={styles.rowText}>
                    <Text style={[styles.title, { color: tokens.textPrimary }]} numberOfLines={1}>
                      {base.name}
                    </Text>
                    {base.description ? (
                      <Text
                        style={[styles.subtitle, { color: tokens.textSecondary }]}
                        numberOfLines={2}
                      >
                        {base.description}
                      </Text>
                    ) : null}
                  </View>
                  {base.shared ? (
                    <Text style={[styles.badge, { color: tokens.textTertiary }]}>
                      {strings.knowledge.shared}
                    </Text>
                  ) : null}
                </PressableHighlight>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: 8,
  },
  list: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    ...continuousCorners,
    overflow: 'hidden',
  },
  dimmed: { opacity: 0.55 },
  notice: { marginBottom: 12 },
  row: {
    minHeight: layout.hitTarget,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowText: { flex: 1, gap: 2 },
  title: { ...typeScale.body },
  subtitle: { ...typeScale.footnote },
  badge: { ...typeScale.caption1 },
});
