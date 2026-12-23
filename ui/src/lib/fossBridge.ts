import initWasm, { foss_capabilities_json, foss_dispatch } from '../../../target/wasm-pkg/foss_wasm.js';

export type ApiResponse = Record<string, unknown> & {
  ok: boolean;
  error?: string;
  code?: string;
  desktop_only?: boolean;
};

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

let wasmInitPromise: Promise<void> | null = null;
let wasmReady = false;

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const winObj = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return Boolean(winObj.__TAURI_INTERNALS__ && typeof winObj.__TAURI_INTERNALS__.invoke === 'function');
}

export async function ensureWasmReady(): Promise<void> {
  if (wasmReady) {
    return;
  }
  if (!wasmInitPromise) {
    wasmInitPromise = initWasm()
      .then((): void => {
        wasmReady = true;
      })
      .catch((err: unknown): never => {
        wasmInitPromise = null;
        throw err;
      });
  }
  await wasmInitPromise;
}

export async function callApi(
  method: string,
  params: Record<string, unknown> = {},
): Promise<ApiResponse> {
  if (isTauriDesktop()) {
    const winObj = window as unknown as { __TAURI_INTERNALS__: TauriInternals };
    const rawJson = await winObj.__TAURI_INTERNALS__.invoke<string>('foss_api', {
      method,
      paramsJson: JSON.stringify(params),
    });
    return JSON.parse(rawJson) as ApiResponse;
  }

  await ensureWasmReady();
  const resJson = foss_dispatch(method, JSON.stringify(params));
  return JSON.parse(resJson) as ApiResponse;
}

export async function getWasmCapabilities(): Promise<Record<string, unknown>> {
  if (isTauriDesktop()) {
    return {
      ok: true,
      engine: 'tauri-native-plus-worker',
      desktop: true,
    };
  }
  await ensureWasmReady();
  return JSON.parse(foss_capabilities_json()) as Record<string, unknown>;
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise<string>((resolve: (value: string) => void, reject: (reason?: unknown) => void) => {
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
  setTimeout((): void => URL.revokeObjectURL(url), 1000);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let byteIdx = 0; byteIdx < bin.length; byteIdx += 1) {
    bytes[byteIdx] = bin.charCodeAt(byteIdx);
  }
  return bytes;
}
