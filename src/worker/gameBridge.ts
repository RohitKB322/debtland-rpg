import { GameEngineHost } from './gameWorker.ts';
import type { EngineRpcMethods, RpcResponse } from './protocol.ts';

type ProgressListener = (done: number, total: number) => void;
type SaveStatusListener = (status: 'saving' | 'saved' | 'error') => void;

class GameBridgeClient {
  private worker: Worker | null = null;
  private fallbackHost: GameEngineHost | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private progressListeners = new Set<ProgressListener>();
  private saveStatusListeners = new Set<SaveStatusListener>();

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./gameWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (ev: MessageEvent<RpcResponse>) => {
          const msg = ev.data;
          if (msg.kind === 'progress') {
            this.progressListeners.forEach((cb) => cb(msg.done, msg.total));
            return;
          }
          if (msg.kind === 'saveStatus') {
            this.saveStatusListeners.forEach((cb) => cb(msg.status));
            return;
          }
          if (msg.kind === 'res') {
            const p = this.pending.get(msg.id);
            if (!p) return;
            this.pending.delete(msg.id);
            if (msg.ok) p.resolve(msg.data);
            else p.reject(new Error(msg.error));
          }
        };
      } catch {
        this.worker = null;
      }
    }
    if (!this.worker) {
      this.fallbackHost = new GameEngineHost({
        onProgress: (d, t) => this.progressListeners.forEach((cb) => cb(d, t)),
        onSaveStatus: (s) => this.saveStatusListeners.forEach((cb) => cb(s)),
      });
    }
  }

  onProgress(cb: ProgressListener): () => void {
    this.progressListeners.add(cb);
    return () => this.progressListeners.delete(cb);
  }

  onSaveStatus(cb: SaveStatusListener): () => void {
    this.saveStatusListeners.add(cb);
    return () => this.saveStatusListeners.delete(cb);
  }

  call<K extends keyof EngineRpcMethods>(
    method: K,
    ...args: Parameters<EngineRpcMethods[K]>
  ): ReturnType<EngineRpcMethods[K]> {
    if (this.worker) {
      const id = this.nextId++;
      return new Promise((resolve, reject) => {
        this.pending.set(id, {
          resolve: resolve as (v: unknown) => void,
          reject,
        });
        this.worker!.postMessage({ id, method, args });
      }) as ReturnType<EngineRpcMethods[K]>;
    }
    const fn = this.fallbackHost![method] as (...a: unknown[]) => unknown;
    return fn.apply(this.fallbackHost, args) as ReturnType<EngineRpcMethods[K]>;
  }
}

export const gameBridge = new GameBridgeClient();
