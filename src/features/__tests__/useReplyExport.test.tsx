import { act } from 'react';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import { useReplyExport } from '@/features/useReplyExport';
import { saveLocalFileToDirectory, shareLocalFile } from '@/platform/file-actions';
import { deletePdfFile, renderHtmlToPdf } from '@/platform/pdf-export';
import { shareText } from '@/platform/share';

jest.mock('@/i18n/I18nProvider', () => ({
  useI18n: () => ({
    locale: 'zh-CN',
    t: jest.requireActual<typeof import('@/i18n/strings')>('@/i18n/strings').dictFor('zh'),
  }),
}));

jest.mock('@/platform/announce', () => ({ announce: jest.fn() }));
jest.mock('@/platform/haptics', () => ({
  haptics: { selection: jest.fn(), notify: jest.fn() },
}));
jest.mock('@/platform/share', () => ({ shareText: jest.fn() }));
jest.mock('@/platform/file-actions', () => ({
  canShareFile: () => true,
  canSaveFileToDirectory: () => true,
  shareLocalFile: jest.fn(),
  saveLocalFileToDirectory: jest.fn(),
}));
jest.mock('@/platform/pdf-export', () => ({
  canExportPdf: () => true,
  renderHtmlToPdf: jest.fn(),
  deletePdfFile: jest.fn(),
}));

const renderPdfMock = renderHtmlToPdf as jest.MockedFunction<typeof renderHtmlToPdf>;
const shareLocalMock = shareLocalFile as jest.MockedFunction<typeof shareLocalFile>;
const saveLocalMock = saveLocalFileToDirectory as jest.MockedFunction<
  typeof saveLocalFileToDirectory
>;
const shareTextMock = shareText as jest.MockedFunction<typeof shareText>;
const deletePdfMock = deletePdfFile as jest.MockedFunction<typeof deletePdfFile>;

describe('useReplyExport lifecycle and isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function mountHook(initialGen = 1) {
    let latest!: ReturnType<typeof useReplyExport>;
    const flashNotice = jest.fn();
    function Harness({ gen }: { gen: number }) {
      latest = useReplyExport({
        threadTitle: '随访记录',
        sessionGeneration: gen,
        flashNotice,
      });
      return null;
    }
    const root = createRoot();
    act(() => {
      root.render(<Harness gen={initialGen} />);
    });
    return {
      get: () => latest,
      rerender: (gen: number) => act(() => root.render(<Harness gen={gen} />)),
      unmount: () => act(() => root.unmount()),
    };
  }

  it('ignores late PDF completion after unmount and cleans up temp PDF without opening share sheet', async () => {
    let resolveRender!: (value: {
      uri: string;
      fileName: string;
      mimeType: string;
      size: number;
    }) => void;
    renderPdfMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRender = resolve;
        }),
    );

    const mounted = mountHook(1);
    act(() => {
      mounted.get().openShare({ id: 't1', text: '# 报告\n\n正文' });
    });
    const pdfItem = mounted.get().menuItems.find(item => item.testID === 'reply-share-pdf');
    expect(pdfItem).toBeDefined();

    act(() => {
      pdfItem?.onPress();
      mounted.get().closeMenu();
      mounted.get().onMenuDismissed();
    });

    // Unmount before PDF rendering finishes (e.g. logout or back navigation).
    mounted.unmount();

    await act(async () => {
      resolveRender({
        uri: 'file:///cache/pdf-exports/1/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
        size: 1024,
      });
      await Promise.resolve();
    });

    expect(shareLocalMock).not.toHaveBeenCalled();
    expect(saveLocalMock).not.toHaveBeenCalled();
    expect(deletePdfMock).toHaveBeenCalledWith('file:///cache/pdf-exports/1/report.pdf');
  });

  it('ignores late PDF completion after sessionGeneration changes', async () => {
    let resolveRender!: (value: {
      uri: string;
      fileName: string;
      mimeType: string;
      size: number;
    }) => void;
    renderPdfMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRender = resolve;
        }),
    );

    const mounted = mountHook(1);
    act(() => {
      mounted.get().openShare({ id: 't1', text: '# 报告' });
    });
    const saveItem = mounted.get().menuItems.find(item => item.testID === 'reply-save-pdf');

    act(() => {
      saveItem?.onPress();
      mounted.get().closeMenu();
      mounted.get().onMenuDismissed();
    });

    mounted.rerender(2);

    await act(async () => {
      resolveRender({
        uri: 'file:///cache/pdf-exports/2/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
        size: 1024,
      });
      await Promise.resolve();
    });

    expect(saveLocalMock).not.toHaveBeenCalled();
    expect(deletePdfMock).toHaveBeenCalledWith('file:///cache/pdf-exports/2/report.pdf');
    mounted.unmount();
  });

  it('alerts when plain-text sharing fails', async () => {
    shareTextMock.mockResolvedValue(false);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const mounted = mountHook(1);
    act(() => {
      mounted.get().openShare({ id: 't1', text: '测试回复' });
    });
    const textItem = mounted.get().menuItems.find(item => item.testID === 'reply-share-text');

    await act(async () => {
      textItem?.onPress();
      mounted.get().closeMenu();
      mounted.get().onMenuDismissed();
      await Promise.resolve();
    });

    expect(shareTextMock).toHaveBeenCalledWith('测试回复');
    expect(alertSpy).toHaveBeenCalled();
    alertSpy.mockRestore();
    mounted.unmount();
  });

  it('cleans up temp PDF when shareLocalFile returns cancelled after unmount', async () => {
    renderPdfMock.mockResolvedValue({
      uri: 'file:///cache/pdf-exports/3/report.pdf',
      fileName: 'report.pdf',
      mimeType: 'application/pdf',
      size: 1024,
    });
    let resolveShare!: (value: 'done' | 'cancelled') => void;
    shareLocalMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveShare = resolve;
        }),
    );

    const mounted = mountHook(1);
    act(() => {
      mounted.get().openShare({ id: 't1', text: '# 报告' });
    });
    const pdfItem = mounted.get().menuItems.find(item => item.testID === 'reply-share-pdf');

    act(() => {
      pdfItem?.onPress();
      mounted.get().closeMenu();
      mounted.get().onMenuDismissed();
    });

    await act(async () => {
      await Promise.resolve();
    });
    mounted.unmount();

    await act(async () => {
      resolveShare('cancelled');
      await Promise.resolve();
    });

    expect(deletePdfMock).toHaveBeenCalledWith('file:///cache/pdf-exports/3/report.pdf');
  });
});
