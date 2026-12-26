/**
 * Offline cache for explicitly public, RLS-filtered listing reads.
 * Never cache Auth, Storage, RPC, payment, profile, or message requests here.
 * Entries are partitioned by the authenticated JWT subject and exact request URL.
 */
const DB_NAME = "fursati-offline-cache";
const STORE_NAME = "responses";
const DB_VERSION = 1;
const MAX_ENTRY_BYTES = 1024 * 1024;
const MAX_ENTRIES = 120;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHEABLE_TABLES = new Set([
  "public_job_listings",
  "job_categories",
  "job_seeker_requests"
]);

type CacheEntry = {
  key: string;
  userId: string;
  body: string;
  status: number;
  statusText: string;
  headers: [string, string][];
  savedAt: number;
  lastAccessedAt: number;
};

let databasePromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (databasePromise) return databasePromise;
  databasePromise = new Promise(resolve => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("lastAccessedAt", "lastAccessedAt");
          store.createIndex("userId", "userId");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return databasePromise;
}

function userIdFromRequest(request: Request, init?: RequestInit): string {
  const authorization = new Headers(init?.headers ?? request.headers).get("authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  try {
    const payload = token.split(".")[1];
    if (!payload) return "anonymous";
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
    const subject = (JSON.parse(decoded) as { sub?: unknown }).sub;
    return typeof subject === "string" && subject ? subject : "anonymous";
  } catch {
    return "anonymous";
  }
}

function cacheKey(userId: string, url: string): string {
  return `${userId}:${url}`;
}

function cacheable(request: Request, url: URL): boolean {
  if (request.method !== "GET") return false;
  if (!url.pathname.includes("/rest/v1/")) return false;
  const table = url.pathname.split("/rest/v1/")[1]?.split("/")[0] ?? "";
  if (!CACHEABLE_TABLES.has(table)) return false;
  if (!url.searchParams.has("select")) return false;
  return true;
}

async function readEntry(key: string): Promise<CacheEntry | null> {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);
      request.onsuccess = () => {
        const entry = request.result as CacheEntry | undefined;
        if (!entry) { resolve(null); return; }
        if (Date.now() - entry.savedAt > CACHE_TTL_MS) {
          store.delete(key);
          resolve(null);
          return;
        }
        entry.lastAccessedAt = Date.now();
        store.put(entry);
        resolve(entry);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeEntry(entry: CacheEntry): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  await pruneEntries(db);
}

async function pruneEntries(db: IDBDatabase): Promise<void> {
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();
      request.onsuccess = () => {
        const entries = (request.result as CacheEntry[])
          .sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
        for (const entry of entries.slice(MAX_ENTRIES)) store.delete(entry.key);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function responseFromEntry(entry: CacheEntry): Response {
  const headers = new Headers(entry.headers);
  headers.set("X-Fursati-Cache", "HIT");
  headers.set("X-Fursati-Cache-Saved-At", String(entry.savedAt));
  return new Response(entry.body, {
    status: entry.status,
    statusText: entry.statusText,
    headers
  });
}

/**
 * Use as Supabase global.fetch. Online responses refresh the local copy;
 * network failures and server errors can fall back to the last successful copy.
 */
export async function offlineAwareFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  if (!cacheable(request, url)) return fetch(input, init);

  const userId = userIdFromRequest(request, init);
  const key = cacheKey(userId, url.toString());
  const cached = await readEntry(key);

  try {
    const response = await fetch(input, init);
    if (response.ok) {
      const body = await response.clone().text();
      if (new Blob([body]).size <= MAX_ENTRY_BYTES) {
        await writeEntry({
          key,
          userId,
          body,
          status: response.status,
          statusText: response.statusText,
          headers: Array.from(response.headers.entries()),
          savedAt: Date.now(),
          lastAccessedAt: Date.now()
        });
      }
      return response;
    }
    if (cached && response.status >= 500) return responseFromEntry(cached);
    return response;
  } catch (error) {
    if (cached) return responseFromEntry(cached);
    throw error;
  }
}
