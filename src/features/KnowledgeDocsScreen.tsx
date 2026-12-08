import { useCallback, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { ChevronRight, FileText, Folder } from 'lucide-react-native';

import { ScreenHeader, TOP_EDGES } from '@/platform/screen-header';
import { EmptyState, LoadErrorState, RefreshNotice, SkeletonList } from '@/components/ListStates';
import { PressableHighlight } from '@/components/PressableHighlight';
import type { KnowledgeDocument } from '@/core/api/types';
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
import {
  isKnowledgeFolder,
  knowledgeChildPrefix,
  knowledgeDocumentId,
  knowledgeDocumentLabel,
} from '@/utils/knowledge-tree';
import { firstRouteParam } from '@/utils/route-params';

interface DocsPage {
  key: string;
  /** null until a load for this key has succeeded. */
  docs: KnowledgeDocument[] | null;
  /** The latest load failed; docs (if any) are from an earlier one. */
  error: LoadErrorKind | null;
}

/** Documents under a knowledge base (or folder prefix). */
export function KnowledgeDocsScreen() {
  const tokens = useTokens();
  const { t: strings } = useI18n();
  const { httpClient, user, ready } = useAuth();
  const router = useRouter();
  const navigation = useNavigation<TransitionAwareNavigation>();
  const insets = useSafeAreaInsets();
  const gutters = useReadableGutters();
  // The first docs fetch waits out the push so a fast LAN reply can never
  // land its render mid-transition.
  const { waitSettled } = useTransitionGate(navigation);
  const params = useLocalSearchParams<{ kbId?: string | string[]; prefix?: string | string[] }>();
  const kbId = firstRouteParam(params.kbId);
  const prefix = firstRouteParam(params.prefix);
  const pageKey = `${kbId}\0${prefix}`;

  const [page, setPage] = useState<DocsPage | null>(null);
  const [pending, setPending] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback((): Promise<void> => {
    requestSeq.current += 1;
    const seq = requestSeq.current;
    const key = `${kbId}\0${prefix}`;
    return (async () => {
      if (!kbId) {
        if (seq === requestSeq.current) {
          setPage({ key, docs: null, error: 'notFound' });
          setPending(false);
          setRefreshing(false);
        }
        return;
      }
      try {
        const next = await new KnowledgeApi(httpClient).documents(kbId, prefix);
        if (seq !== requestSeq.current) {
          return;
        }
        setPage({ key, docs: next, error: null });
      } catch (error) {
        if (seq !== requestSeq.current) {
          return;
        }
        const kind = classifyLoadError(error);
        setPage(prev =>
          prev?.key === key && prev.docs !== null
            ? { ...prev, error: kind }
            : { key, docs: null, error: kind },
        );
      } finally {
        if (seq === requestSeq.current) {
          setPending(false);
          setRefreshing(false);
        }
      }
    })();
  }, [httpClient, kbId, prefix]);

  useGatedLoad(waitSettled, ready && !!user, load);

  const current = page?.key === pageKey ? page : null;

  const onRefresh = () => {
    setRefreshing(true);
    void load();
  };

  const retry = () => {
    setPending(true);
    void load();
  };

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/knowledge');
    }
  };

  const openDoc = (doc: KnowledgeDocument) => {
    haptics.selection();
    const docId = knowledgeDocumentId(doc);
    if (isKnowledgeFolder(doc)) {
      router.push({
        pathname: '/knowledge/[kbId]',
        params: { kbId, prefix: knowledgeChildPrefix(doc) },
      });
      return;
    }
    if (!docId) {
      return;
    }
    router.push({
      pathname: '/knowledge/[kbId]/[docId]',
      params: { kbId, docId, title: knowledgeDocumentLabel(doc) },
    });
  };

  const title = prefix
    ? prefix.split('/').filter(Boolean).pop() || strings.knowledge.title
    : strings.knowledge.title;

  let body: ReactNode;
  // A retry after a failed first load goes back to the skeleton.
  if (current === null || (current.docs === null && pending)) {
    body = <SkeletonList rows={5} />;
  } else if (current.docs === null) {
    body = (
      <LoadErrorState
        title={strings.knowledge.docsErrorTitle}
        error={current.error ?? 'other'}
        onRetry={retry}
        retryTestID="knowledge-docs-retry"
      />
    );
  } else if (current.docs.length === 0) {
    body = (
      <EmptyState
        icon={<FileText size={26} color={tokens.textTertiary} />}
        title={strings.knowledge.docsEmptyTitle}
        hint={strings.knowledge.docsEmptyHint}
      />
    );
  } else {
    body = (
      <View
        style={[
          styles.list,
          { backgroundColor: tokens.surface, borderColor: tokens.borderSubtle },
          pending ? styles.dimmed : null,
        ]}
      >
        {current.docs.map((doc, index, docs) => {
          const label = knowledgeDocumentLabel(doc);
          const folder = isKnowledgeFolder(doc);
          const docId = knowledgeDocumentId(doc) || label;
          return (
            <PressableHighlight
              key={docId}
              accessibilityRole="button"
              accessibilityLabel={folder ? `${label}, ${strings.knowledge.folder}` : label}
              testID={`knowledge-doc-${docId}`}
              highlightInset="inset"
              highlightRadius={radius.field}
              style={[
                styles.row,
                index < docs.length - 1
                  ? {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: tokens.separator,
                    }
                  : null,
              ]}
              onPress={() => openDoc(doc)}
            >
              {folder ? (
                <Folder size={20} color={tokens.textSecondary} />
              ) : (
                <FileText size={20} color={tokens.textSecondary} />
              )}
              <Text style={[styles.title, { color: tokens.textPrimary }]} numberOfLines={1}>
                {label}
              </Text>
              {folder ? <ChevronRight size={18} color={tokens.textTertiary} /> : null}
            </PressableHighlight>
          );
        })}
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: tokens.bg }]} testID="knowledge-docs">
      <SafeAreaView edges={TOP_EDGES} style={styles.safe}>
        <ScreenHeader title={title} onBack={goBack} />
        <ScrollView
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
          {current !== null && current.docs !== null && current.error !== null ? (
            <View style={styles.notice}>
              <RefreshNotice onRetry={onRefresh} testID="knowledge-docs-refresh-failed" />
            </View>
          ) : null}
          {body}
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
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: { ...typeScale.body, flex: 1 },
});
