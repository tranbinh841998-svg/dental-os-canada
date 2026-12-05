import { handleAsNodeRequest } from 'cloudflare:node';
import { DurableObject } from 'cloudflare:workers';
import express from 'express';
import apiRouter from '../server/routes.ts';
import { withStoreContext, type DatabaseState, type StoreContext } from '../server/store.ts';

interface Storage {
  kv: {
    get<T>(key: string): T | undefined;
    put(key: string, value: number | Uint8Array): void;
    delete(key: string): boolean;
  };
  transactionSync<T>(run: () => T): T;
}

interface StagingEnv {
  SESSION_SECRET: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  CLINIC_STORE: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
}

const apiPort = 3000;
const partSize = 512 * 1024;

const api = express();
api.set('trust proxy', 1);
api.use(express.json({ limit: '15mb' }));
api.use(express.urlencoded({ extended: true, limit: '15mb' }));
api.use('/api', apiRouter);
api.listen(apiPort);

function readBytes(storage: Storage, key: string): Uint8Array | undefined {
  const size = storage.kv.get<number>(key);
  if (size === undefined) return undefined;
  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < size; offset += partSize) {
    const part = storage.kv.get<Uint8Array>(`${key}:${offset}`);
    if (!part || part.byteLength !== Math.min(partSize, size - offset)) {
      throw new Error('Incomplete staging storage record.');
    }
    bytes.set(part, offset);
  }
  return bytes;
}

function writeBytes(storage: Storage, key: string, bytes: Uint8Array): void {
  storage.transactionSync(() => {
    const oldSize = storage.kv.get<number>(key) ?? 0;
    let offset = 0;
    for (; offset < bytes.byteLength; offset += partSize) {
      storage.kv.put(`${key}:${offset}`, bytes.slice(offset, offset + partSize));
    }
    for (; offset < oldSize; offset += partSize) {
      storage.kv.delete(`${key}:${offset}`);
    }
    storage.kv.put(key, bytes.byteLength);
  });
}

export class ClinicStore extends DurableObject {
  private readonly context: StoreContext;

  constructor(state: { storage: Storage }, env: StagingEnv) {
    super(state, env);
    const { storage } = state;
    this.context = {
      backend: {
        readState: () => {
          const snapshot = readBytes(storage, 'clinic-state');
          return snapshot && JSON.parse(new TextDecoder().decode(snapshot)) as DatabaseState;
        },
        writeState: (state) => writeBytes(storage, 'clinic-state', new TextEncoder().encode(JSON.stringify(state))),
        readAttachment: (key) => readBytes(storage, `attachment:${key}`),
        writeAttachment: (key, data) => writeBytes(storage, `attachment:${key}`, data),
      },
    };
  }

  fetch(request: Request): Promise<Response> {
    return withStoreContext(this.context, () => handleAsNodeRequest(apiPort, request));
  }
}

export default {
  fetch(request: Request, env: StagingEnv): Promise<Response> | Response {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api' && !pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (!env.SESSION_SECRET?.trim() || env.SESSION_SECRET.trim().length < 32) {
      return Response.json({ error: 'Staging has not been configured.' }, { status: 503 });
    }
    return env.CLINIC_STORE.getByName('staging').fetch(request);
  },
};
