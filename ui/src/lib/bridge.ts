export interface ApiResponse {
  ok: boolean;
  error?: string;
  desktop_only?: boolean;
  [key: string]: unknown;
}

type WasmModule = {
  default: () => Promise<unknown>;
  foss_dispatch: (method: string, paramsJson: string) => string;
};

let wasmReadyPromise: Promise<WasmModule | null> | null = null;

export function isTauriDesktop(): boolean {
  const winObj = window as unknown as { __TAURI_INTERNALS__?: unknown };
  return Boolean(winObj.__TAURI_INTERNALS__);
}

async function initWasmModule(): Promise<WasmModule | null> {
  try {
    const mod = (await import('../../build/wasm-pkg/foss_wasm.js')) as unknown as WasmModule;
    await mod.default();
    return mod;
  } catch {
    return null;
  }
}

export async function ensureWasmReady(): Promise<WasmModule | null> {
  if (isTauriDesktop()) return null;
  if (!wasmReadyPromise) {
    document.documentElement.setAttribute('data-pending', 'true');
    wasmReadyPromise = initWasmModule().finally((): void => {
      document.documentElement.removeAttribute('data-pending');
    });
  }
  return wasmReadyPromise;
}

export async function callApi(method: string, params: Record<string, unknown> = {}): Promise<ApiResponse> {
  // Dispatch synchronously to Tauri or WASM core with pending indicator.
  const setLoading = (loading: boolean): void => {
    if (loading) {
      document.documentElement.setAttribute('data-pending', 'true');
    } else {
      document.documentElement.removeAttribute('data-pending');
    }
  };
  setLoading(true);
  try {
    if (isTauriDesktop()) {
      const winObj = window as unknown as {
        __TAURI_INTERNALS__: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<ApiResponse> };
      };
      return await winObj.__TAURI_INTERNALS__.invoke('foss_call', { method, params });
    }
    const wasm = await ensureWasmReady();
    if (!wasm) {
      return { ok: false, error: 'WASM core unavailable. Rebuild with wasm-pack or open the Tauri desktop app.' };
    }
    const raw = wasm.foss_dispatch(method, JSON.stringify(params));
    return JSON.parse(raw) as ApiResponse;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    setLoading(false);
  }
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let idx = 0; idx < bytes.length; idx += chunk) {
    binary += String.fromCharCode(...bytes.subarray(idx, idx + chunk));
  }
  return btoa(binary);
}

export function deriveOutputName(inputName: string | undefined, suffix: string, nextExt: string): string {
  const cleanExt = nextExt.replace(/^\./, '');
  if (!inputName || !inputName.trim()) {
    return `foss_export_${suffix}.${cleanExt}`;
  }
  const dot = inputName.lastIndexOf('.');
  const stem = dot > 0 ? inputName.slice(0, dot) : inputName;
  return `${stem}_${suffix}.${cleanExt}`;
}

interface AndroidBridgeWindow extends Window {
  FOSSAndroid?: {
    saveFile?: (filename: string, base64Data: string) => void;
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let idx = 0; idx < bytes.length; idx += chunk) {
    binary += String.fromCharCode(...bytes.subarray(idx, idx + chunk));
  }
  return btoa(binary);
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const androidBridge = (window as AndroidBridgeWindow).FOSSAndroid;
  if (androidBridge?.saveFile) {
    void blob.arrayBuffer().then((buf) => {
      androidBridge.saveFile?.(filename, bytesToBase64(new Uint8Array(buf)));
    });
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  const revoke = (): void => {
    URL.revokeObjectURL(url);
  };
  window.setTimeout(revoke, 1000);
}

export function downloadTextFile(filename: string, content: string, mime: string = 'text/plain;charset=utf-8'): void {
  triggerBlobDownload(filename, new Blob([content], { type: mime }));
}

export function downloadBase64File(filename: string, b64: string, mime: string = 'application/octet-stream'): void {
  const androidBridge = (window as AndroidBridgeWindow).FOSSAndroid;
  if (androidBridge?.saveFile) {
    androidBridge.saveFile(filename, b64);
    return;
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let idx = 0; idx < bin.length; idx++) {
    bytes[idx] = bin.charCodeAt(idx);
  }
  triggerBlobDownload(filename, new Blob([bytes], { type: mime }));
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to temporary textarea copy when clipboard API permission is blocked.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'true');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
