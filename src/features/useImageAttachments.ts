import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { AgentsApi } from '@/core/api/agents';
import {
  exceedsUploadLimit,
  toTurnAttachment,
  type AttachSource,
  type PendingAttachment,
} from '@/core/api/attachments';
import { OctopApiError } from '@/core/api/errors';
import { scheduleUpload } from '@/core/api/upload-queue';
import type { TurnAttachment } from '@/core/api/types';
import { SettingsApi } from '@/core/api/settings';
import { useAuth } from '@/features/auth';
import { useI18n } from '@/i18n/I18nProvider';
import { pickDocuments } from '@/platform/document-picker';
import { openAppSettings } from '@/platform/linking';
import { MediaPickerError, pickImages, type PickedImage } from '@/platform/media-picker';
import { localFilePart, streamFilePart } from '@/platform/multipart';

interface PendingState {
  /** Chips belong to one expert + login generation; a switch hides them. */
  agentId: string;
  generation: number;
  items: PendingAttachment[];
}

let nextId = 0;

/**
 * Screen-level attachment flow: system photo / camera / Files pickers
 * (via platform wrappers), size-cap check, upload to the expert workspace,
 * chips for the composer. The composer itself stays presentational.
 */
export function useImageAttachments(agentId: string) {
  const { httpClient, sessionGeneration } = useAuth();
  const { t: strings } = useI18n();
  const [state, setState] = useState<PendingState>({
    agentId,
    generation: sessionGeneration,
    items: [],
  });
  // Hide chips from a previous expert/session without an effect setState.
  const pending =
    state.agentId === agentId && state.generation === sessionGeneration ? state.items : [];

  // Late uploads from a previous session or expert must not land in a new one.
  const scopeRef = useRef({ agentId, sessionGeneration });
  useEffect(() => {
    scopeRef.current = { agentId, sessionGeneration };
  }, [agentId, sessionGeneration]);

  // Picked files by chip id, so a failed upload can be sent again without
  // asking the user to pick the file a second time. The scope says which
  // expert + login the chip belongs to, so files of replaced chips are let go.
  const sourcesRef = useRef(
    new Map<string, { file: PickedImage; agentId: string; generation: number }>(),
  );

  const transfers = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const active = transfers.current;
    return () => {
      active.forEach(controller => controller.abort());
      active.clear();
    };
  }, [agentId, sessionGeneration]);

  const patch = useCallback(
    (targetAgent: string, generation: number, id: string, next: Partial<PendingAttachment>) => {
      setState(prev =>
        prev.agentId !== targetAgent || prev.generation !== generation
          ? prev
          : {
              ...prev,
              items: prev.items.map(item => (item.id === id ? { ...item, ...next } : item)),
            },
      );
    },
    [],
  );

  const alertProblem = useCallback(
    (message: string) => {
      Alert.alert(strings.attachments.errorTitle, message);
    },
    [strings.attachments.errorTitle],
  );

  const alertPermissionDenied = useCallback(() => {
    Alert.alert(strings.attachments.errorTitle, strings.attachments.permissionDenied, [
      { text: strings.common.cancel, style: 'cancel' },
      { text: strings.attachments.openSettings, onPress: () => openAppSettings() },
    ]);
  }, [
    strings.attachments.errorTitle,
    strings.attachments.openSettings,
    strings.attachments.permissionDenied,
    strings.common.cancel,
  ]);

  /** Uploads one picked file into its chip; returns the alert detail on failure. */
  const uploadOne = useCallback(
    async (
      scope: { agentId: string; sessionGeneration: number },
      id: string,
      file: PickedImage,
    ): Promise<string | null> => {
      const stale = () =>
        scopeRef.current.agentId !== scope.agentId ||
        scopeRef.current.sessionGeneration !== scope.sessionGeneration;
      if (transfers.current.has(id)) return null;
      const controller = new AbortController();
      transfers.current.set(id, controller);
      const { signal } = controller;
      try {
        const result = await scheduleUpload(file.byteSize, async large => {
          if (signal.aborted || stale() || !sourcesRef.current.has(id)) return null;
          const part = { uri: file.uri, name: file.filename, type: file.mimeType };
          return new AgentsApi(httpClient).upload(
            scope.agentId,
            large ? streamFilePart(part) : localFilePart(part),
            { signal },
          );
        });
        if (result && !signal.aborted && !stale()) {
          patch(scope.agentId, scope.sessionGeneration, id, {
            status: 'ready',
            attachment: toTurnAttachment(result, { localUri: file.uri }),
          });
        }
        return null;
      } catch (cause) {
        // A chip removed while it uploaded gets no alert.
        if (signal.aborted || stale() || !sourcesRef.current.has(id)) {
          return null;
        }
        patch(scope.agentId, scope.sessionGeneration, id, { status: 'failed' });
        return cause instanceof OctopApiError && cause.message
          ? `${file.filename}: ${cause.message}`
          : file.filename;
      } finally {
        if (transfers.current.get(id) === controller) transfers.current.delete(id);
      }
    },
    [httpClient, patch],
  );

  const pickAsync = useCallback(
    async (source: AttachSource) => {
      const startScope = { ...scopeRef.current };
      const stale = () =>
        scopeRef.current.agentId !== startScope.agentId ||
        scopeRef.current.sessionGeneration !== startScope.sessionGeneration;

      let picked;
      try {
        picked = source === 'files' ? await pickDocuments() : await pickImages(source);
      } catch (cause) {
        if (cause instanceof MediaPickerError && cause.code === 'denied') {
          alertPermissionDenied();
        } else {
          alertProblem(strings.attachments.unavailable);
        }
        return;
      }
      if (picked.length === 0 || stale()) {
        return;
      }

      const limitMb = await new SettingsApi(httpClient).getMaxUploadMb();
      if (stale()) {
        return;
      }
      const oversize = picked.filter(file => exceedsUploadLimit(file.byteSize, limitMb));
      if (oversize.length > 0) {
        alertProblem(
          strings.attachments.oversize(oversize.map(i => i.filename).join(', '), limitMb),
        );
      }
      const accepted = picked.filter(file => !oversize.includes(file));
      if (accepted.length === 0) {
        return;
      }

      const kind = source === 'files' ? 'file' : 'image';
      const items: PendingAttachment[] = accepted.map(file => {
        nextId += 1;
        return {
          id: `att-${nextId}`,
          uri: file.uri,
          filename: file.filename,
          kind: file.mimeType.startsWith('image/') ? 'image' : kind,
          status: 'uploading',
        };
      });
      setState(prev => ({
        agentId: startScope.agentId,
        generation: startScope.sessionGeneration,
        items:
          prev.agentId === startScope.agentId && prev.generation === startScope.sessionGeneration
            ? [...prev.items, ...items]
            : items,
      }));

      // Chips of another expert or login were just replaced; let their files go.
      for (const [id, source] of sourcesRef.current) {
        if (
          source.agentId !== startScope.agentId ||
          source.generation !== startScope.sessionGeneration
        ) {
          sourcesRef.current.delete(id);
        }
      }
      accepted.forEach((file, index) =>
        sourcesRef.current.set(items[index].id, {
          file,
          agentId: startScope.agentId,
          generation: startScope.sessionGeneration,
        }),
      );
      const failed = await Promise.all(
        accepted.map((file, index) => uploadOne(startScope, items[index].id, file)),
      );
      const details = failed.filter((detail): detail is string => detail !== null);
      if (details.length > 0) {
        alertProblem(strings.attachments.uploadFailed(details.join(', ')));
      }
    },
    [alertPermissionDenied, alertProblem, httpClient, strings.attachments, uploadOne],
  );

  /** Fire-and-forget for UI callbacks; problems surface as alerts. */
  const pick = useCallback(
    (source: AttachSource) => {
      void pickAsync(source);
    },
    [pickAsync],
  );

  /** Uploads a failed chip's file again; a no-op when the file is no longer held. */
  const retry = useCallback(
    (id: string) => {
      const source = sourcesRef.current.get(id);
      if (!source) {
        return;
      }
      const { file } = source;
      const scope = { ...scopeRef.current };
      patch(scope.agentId, scope.sessionGeneration, id, { status: 'uploading' });
      void uploadOne(scope, id, file).then(detail => {
        if (detail !== null) {
          alertProblem(strings.attachments.uploadFailed(detail));
        }
      });
    },
    [alertProblem, patch, strings.attachments, uploadOne],
  );

  const remove = useCallback((id: string) => {
    transfers.current.get(id)?.abort();
    sourcesRef.current.delete(id);
    setState(prev => ({ ...prev, items: prev.items.filter(item => item.id !== id) }));
  }, []);

  const clear = useCallback(() => {
    transfers.current.forEach(controller => controller.abort());
    sourcesRef.current.clear();
    setState(prev => ({ ...prev, items: [] }));
  }, []);

  /** Rehydrate already-uploaded attachments (draft handoff from the home
   * composer) as ready chips — no re-upload, they live in the workspace. */
  const seed = useCallback(
    (attachments: TurnAttachment[]) => {
      // Seeded chips replace every chip, and are already uploaded.
      transfers.current.forEach(controller => controller.abort());
      sourcesRef.current.clear();
      setState({
        agentId,
        generation: sessionGeneration,
        items: attachments.map(attachment => ({
          id: `seed-${(nextId += 1)}`,
          uri: attachment.local_uri ?? '',
          filename: attachment.filename ?? 'attachment',
          kind: attachment.type === 'image' ? ('image' as const) : ('file' as const),
          status: 'ready' as const,
          attachment,
        })),
      });
    },
    [agentId, sessionGeneration],
  );

  return { pending, pick, retry, remove, clear, seed };
}
