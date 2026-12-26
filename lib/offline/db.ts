// The phone's own storage for operators: work that is waiting to be sent, and copies of their jobs.

const NAME = "dharti-operator";
let opening: Promise<IDBDatabase> | undefined;

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open(): Promise<IDBDatabase> {
  opening ??= (() => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
      request.result.createObjectStore("kept");
    };
    return done(request);
  })().catch((error) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

type Store = "outbox" | "kept";

/** Runs one change and waits until it is really on the disk, so "Saved on phone" is always true. */
async function write<T>(store: Store, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(store, "readwrite", { durability: "strict" });
  const saved = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
  const [result] = await Promise.all([done(work(tx.objectStore(store))), saved]);
  return result;
}
const read = async <T>(store: Store, work: (s: IDBObjectStore) => IDBRequest<T>) =>
  done(work((await open()).transaction(store).objectStore(store)));

export const outbox = {
  all: <T>() => read<T[]>("outbox", (s) => s.getAll()),
  add: (entry: object) => write("outbox", (s) => s.add(entry)) as Promise<number>,
  put: (entry: object) => write("outbox", (s) => s.put(entry)),
  remove: (seq: number) => write("outbox", (s) => s.delete(seq)),
};

export const kept = {
  get: <T>(key: string) => read<T | undefined>("kept", (s) => s.get(key)),
  put: (key: string, value: unknown) => write("kept", (s) => s.put(value, key)),
  remove: (key: string) => write("kept", (s) => s.delete(key)),
  clear: () => write("kept", (s) => s.clear()),
};
