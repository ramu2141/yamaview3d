import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

export interface SaveTextFileOptions {
  suggestedName: string;
  content: string;
  mimeType: string;
  description: string;
  extension: string;
}

export interface SaveBinaryFileOptions {
  suggestedName: string;
  data: Uint8Array;
  mimeType: string;
  description: string;
  extension: string;
}

interface FilePickerWritable {
  write: (data: string | BufferSource) => Promise<void>;
  close: () => Promise<void>;
}

interface FilePickerHandle {
  name?: string;
  createWritable: () => Promise<FilePickerWritable>;
}

type ShowSaveFilePickerFn = (options: {
  suggestedName?: string;
  types?: Array<{
    description: string;
    accept: Record<string, string[]>;
  }>;
}) => Promise<FilePickerHandle>;

/** Uint8Array を高速に Base64 文字列へエンコードする */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/** Tauri デスクトップウィンドウ上で動作しているかを判定する */
export function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * 外部URLをOSの既定ブラウザで安全に開く。
 * Tauri環境ではアプリ内画面遷移を防ぎ tauri-plugin-opener で外部ブラウザを起動する。
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (isTauriEnvironment()) {
    try {
      await openUrl(url);
      return;
    } catch (e) {
      console.warn('Failed to open URL via tauri-plugin-opener, falling back to window.open', e);
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

/**
 * テキストファイル（GPX等）を保存する。
 */
export async function saveTextFile(opts: SaveTextFileOptions): Promise<string | null> {
  const ext = opts.extension.startsWith('.') ? opts.extension : `.${opts.extension}`;
  const cleanExt = ext.slice(1);

  // 1. File System Access API (Windows WebView2 / Chrome / Edge)
  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    const picker = (window as unknown as { showSaveFilePicker?: ShowSaveFilePickerFn })
      .showSaveFilePicker;
    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName: opts.suggestedName,
          types: [
            {
              description: opts.description,
              accept: { [opts.mimeType]: [ext] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(opts.content);
        await writable.close();
        return handle.name || opts.suggestedName;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
      }
    }
  }

  // 2. Tauri ネイティブコマンド（Linux GTK FileChooserNative / Windows Downloads フォールバック）
  if (isTauriEnvironment()) {
    return invoke<string | null>('save_text_file', {
      defaultName: opts.suggestedName,
      filterName: opts.description,
      extension: cleanExt,
      content: opts.content,
    });
  }

  // 3. 標準ブラウザ用 Blob ダウンロード
  if (typeof document !== 'undefined') {
    const blob = new Blob([opts.content], { type: `${opts.mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = opts.suggestedName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return opts.suggestedName;
  }

  return null;
}

/**
 * バイナリファイル（ZIPバックアップ等）を保存する。
 */
export async function saveBinaryFile(opts: SaveBinaryFileOptions): Promise<string | null> {
  const ext = opts.extension.startsWith('.') ? opts.extension : `.${opts.extension}`;
  const cleanExt = ext.slice(1);

  // 1. File System Access API (Windows WebView2 / Chrome / Edge)
  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    const picker = (window as unknown as { showSaveFilePicker?: ShowSaveFilePickerFn })
      .showSaveFilePicker;
    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName: opts.suggestedName,
          types: [
            {
              description: opts.description,
              accept: { [opts.mimeType]: [ext] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(opts.data as unknown as BufferSource);
        await writable.close();
        return handle.name || opts.suggestedName;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
      }
    }
  }

  // 2. Tauri ネイティブコマンド（Base64転送）
  if (isTauriEnvironment()) {
    return invoke<string | null>('save_binary_file', {
      defaultName: opts.suggestedName,
      filterName: opts.description,
      extension: cleanExt,
      dataBase64: uint8ArrayToBase64(opts.data),
    });
  }

  // 3. 標準ブラウザ用 Blob ダウンロード
  if (typeof document !== 'undefined') {
    const blob = new Blob([opts.data as unknown as BlobPart], { type: opts.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = opts.suggestedName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return opts.suggestedName;
  }

  return null;
}
