// 이 브라우저 프로필에만 남는 IndexedDB. 서버 렌더에서는 열지 않습니다.

export const LOCAL_DB = "inspection";

let opening: Promise<IDBDatabase> | null = null;
let current: IDBDatabase | null = null;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("저장소 요청이 실패했습니다."));
  });
}

function createStores(db: IDBDatabase) {
  if (!db.objectStoreNames.contains("rounds")) db.createObjectStore("rounds", { keyPath: "id" });
  if (!db.objectStoreNames.contains("batches")) {
    const store = db.createObjectStore("batches", { keyPath: "id" });
    store.createIndex("round_id", "round_id", { unique: false });
  }
  if (!db.objectStoreNames.contains("targets")) {
    const store = db.createObjectStore("targets", { keyPath: "id" });
    store.createIndex("round_id", "round_id", { unique: false });
  }
  if (!db.objectStoreNames.contains("results")) {
    const store = db.createObjectStore("results", { keyPath: "id" });
    store.createIndex("round_id", "round_id", { unique: false });
    store.createIndex("round_target_id", "round_target_id", { unique: true });
  }
  if (!db.objectStoreNames.contains("photos")) {
    const store = db.createObjectStore("photos", { keyPath: "id" });
    store.createIndex("round_id", "round_id", { unique: false });
    store.createIndex("result_id", "result_id", { unique: false });
  }
  if (!db.objectStoreNames.contains("checklists")) db.createObjectStore("checklists", { keyPath: "round_id" });
  if (!db.objectStoreNames.contains("geocache")) db.createObjectStore("geocache", { keyPath: "address_clean" });
}

export function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("이 브라우저에는 로컬 저장 공간이 없습니다."));
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(LOCAL_DB, 1);
      req.onupgradeneeded = () => createStores(req.result);
      req.onsuccess = () => {
        current = req.result;
        current.onversionchange = () => current?.close();
        resolve(current);
      };
      req.onerror = () => {
        opening = null;
        reject(req.error ?? new Error("로컬 저장 공간을 열지 못했습니다."));
      };
    });
  }
  return opening;
}

export async function resetLocalDb() {
  const db = current;
  current = null;
  opening = null;
  db?.close();
}

export function withTx<T>(names: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(names, mode);
    let settled = false;
    let value: T;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      try { tx.abort(); } catch { /* 이미 끝난 거래 */ }
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    tx.onabort = () => fail(tx.error ?? new Error("저장이 취소되었습니다."));
    tx.onerror = () => fail(tx.error ?? new Error("저장하지 못했습니다."));
    fn(tx).then((next) => { value = next; }, fail);
  }));
}

export function txGetAll<T>(tx: IDBTransaction, name: string, index: string, key: IDBValidKey): Promise<T[]> {
  return request(tx.objectStore(name).index(index).getAll(key));
}

export function txPut(tx: IDBTransaction, name: string, value: unknown): Promise<IDBValidKey> {
  return request(tx.objectStore(name).put(value));
}

export function txDelete(tx: IDBTransaction, name: string, key: IDBValidKey): Promise<undefined> {
  return request(tx.objectStore(name).delete(key));
}

export async function getOne<T>(name: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return request<T | undefined>(db.transaction(name, "readonly").objectStore(name).get(key));
}

export async function putOne(name: string, value: unknown): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(name, "readwrite");
    tx.objectStore(name).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("저장하지 못했습니다."));
  });
}

export async function allByIndex<T>(name: string, index: string, key: IDBValidKey): Promise<T[]> {
  const db = await openDb();
  return request(db.transaction(name, "readonly").objectStore(name).index(index).getAll(key));
}

export async function allOf<T>(name: string): Promise<T[]> {
  const db = await openDb();
  return request(db.transaction(name, "readonly").objectStore(name).getAll());
}
