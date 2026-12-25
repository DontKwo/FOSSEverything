// Background Web Worker loader for optional foss-wasm accelerator.
// Resolves at runtime only if ./wasm/foss_wasm.js exists; never blocks initial UI startup.

interface WorkerMsg {
  id: number;
  method: string;
  paramsJson: string;
  baseUrl: string;
}

type WasmMod = {
  default: (moduleOrPath?: string) => Promise<unknown>;
  foss_dispatch: (method: string, paramsJson: string) => string;
};

let wasmModPromise: Promise<WasmMod | null> | null = null;

function loadOptionalWasm(baseUrl: string): Promise<WasmMod | null> {
  if (!wasmModPromise) {
    wasmModPromise = (async (): Promise<WasmMod | null> => {
      try {
        const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const jsUrl = `${cleanBase}wasm/foss_wasm.js`;
        const wasmUrl = `${cleanBase}wasm/foss_wasm_bg.wasm`;
        const mod = (await import(/* @vite-ignore */ jsUrl)) as WasmMod;
        await mod.default(wasmUrl);
        return mod;
      } catch {
        return null;
      }
    })();
  }
  return wasmModPromise;
}

self.onmessage = async (ev: MessageEvent<WorkerMsg>): Promise<void> => {
  const { id, method, paramsJson, baseUrl } = ev.data;
  try {
    const mod = await loadOptionalWasm(baseUrl);
    if (!mod) {
      self.postMessage({ id, available: false });
      return;
    }
    const raw = mod.foss_dispatch(method, paramsJson);
    self.postMessage({ id, available: true, raw });
  } catch (err) {
    self.postMessage({
      id,
      available: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
