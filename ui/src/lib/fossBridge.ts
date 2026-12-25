import { showToast } from './stores';

export type ApiResponse = Record<string, unknown> & {
  ok: boolean;
  error?: string;
  code?: string;
  desktop_only?: boolean;
};

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

type BrowserDispatcher = (method: string, params: Record<string, unknown>) => Promise<ApiResponse | null>;

let browserDispatcherPromise: Promise<BrowserDispatcher> | null = null;
let workerInstance: Worker | null = null;
let workerDisabled = false;
let reqCounter = 0;
const pendingWorker = new Map<number, (val: { available: boolean; raw?: string }) => void>();

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const winObj = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return Boolean(winObj.__TAURI_INTERNALS__ && typeof winObj.__TAURI_INTERNALS__.invoke === 'function');
}

export function getRuntimeLabel(): string {
  return isTauriDesktop() ? 'Desktop Native + Python Worker' : 'Full Browser Engine (Offline Local)';
}

/** Lazily loads the browser dispatch table only when called off-desktop. */
async function getBrowserDispatcher(): Promise<BrowserDispatcher> {
  if (!browserDispatcherPromise) {
    browserDispatcherPromise = import('./browserEngine').then((mod) => mod.dispatchBrowserApi);
  }
  return browserDispatcherPromise;
}

/** Lazily probes optional background foss-wasm Web Worker if available, never blocking startup. */
export async function tryWasmWorker(
  method: string,
  params: Record<string, unknown>,
): Promise<ApiResponse | null> {
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || workerDisabled) {
    return null;
  }
  try {
    if (!workerInstance) {
      workerInstance = new Worker(new URL('./wasmWorker.ts', import.meta.url), { type: 'module' });
      workerInstance.onmessage = (ev: MessageEvent<{ id: number; available: boolean; raw?: string }>): void => {
        const resolveFn = pendingWorker.get(ev.data.id);
        if (resolveFn) {
          pendingWorker.delete(ev.data.id);
          resolveFn(ev.data);
        }
      };
      workerInstance.onerror = (): void => {
        workerDisabled = true;
      };
    }
    const id = ++reqCounter;
    const baseUrl = new URL('./', window.location.href).href;
    const res = await new Promise<{ available: boolean; raw?: string }>((resolve) => {
      pendingWorker.set(id, resolve);
      workerInstance?.postMessage({
        id,
        method,
        paramsJson: JSON.stringify(params),
        baseUrl,
      });
    });
    if (!res.available || !res.raw) {
      if (!res.available) workerDisabled = true;
      return null;
    }
    return JSON.parse(res.raw) as ApiResponse;
  } catch {
    workerDisabled = true;
    return null;
  }
}

export async function callApi(
  method: string,
  params: Record<string, unknown> = {},
  options: { silent?: boolean } = {},
): Promise<ApiResponse> {
  try {
    if (isTauriDesktop()) {
      const winObj = window as unknown as { __TAURI_INTERNALS__: TauriInternals };
      const rawJson = await winObj.__TAURI_INTERNALS__.invoke<string>('foss_api', {
        method,
        paramsJson: JSON.stringify(params),
      });
      const parsed = JSON.parse(rawJson) as ApiResponse;
      if (!parsed.ok && parsed.error && !options.silent) {
        showToast(parsed.error);
      }
      return parsed;
    }

    const dispatch = await getBrowserDispatcher();
    const browserRes = await dispatch(method, params);
    if (browserRes !== null) {
      if (!browserRes.ok && browserRes.error && !options.silent) {
        showToast(browserRes.error);
      }
      return browserRes;
    }

    const wasmRes = await tryWasmWorker(method, params);
    if (wasmRes !== null) {
      return wasmRes;
    }

    return {
      ok: false,
      desktop_only: true,
      code: 'DESKTOP_RUNTIME_REQUIRED',
      error: `Method '${method}' needs native OS access available in the Desktop build.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!options.silent) showToast(msg);
    return { ok: false, error: msg };
  }
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (): void => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = (): void => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function downloadBytes(bytes: Uint8Array, filename: string, mime: string = 'application/octet-stream'): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout((): void => URL.revokeObjectURL(url), 1200);
}

export function downloadText(content: string, filename: string, mime: string = 'text/plain;charset=utf-8'): void {
  downloadBytes(new TextEncoder().encode(content), filename, mime);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let byteIdx = 0; byteIdx < bin.length; byteIdx += 1) {
    bytes[byteIdx] = bin.charCodeAt(byteIdx);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    bin += String.fromCharCode(...slice);
  }
  return btoa(bin);
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
