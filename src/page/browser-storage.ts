type SavedStore = { name: string; keyPath: string | string[] | null; autoIncrement: boolean; indexes: { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }[]; records: { key: unknown; value: unknown }[] };
type SavedDatabase = { name: string; version: number; stores: SavedStore[] };
export type PageStorage = { storage: Record<string, string>; sessionStorage: Record<string, string>; databases: SavedDatabase[]; skipped: number };

export async function readPageStorage(): Promise<PageStorage> {
  let skipped = 0;
  const settle = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  function encode(value: unknown): unknown {
    if (value === undefined) return { $type: "undefined" };
    if (value === null || ["string", "boolean"].includes(typeof value)) return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (value instanceof Date) return { $type: "date", time: value.getTime() };
    if (Array.isArray(value)) return value.map(encode);
    const prototype = typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Cannot be stored");
    return Object.fromEntries(Object.entries(value as object).map(([key, content]) => [key, encode(content)]));
  }
  async function readStore(store: IDBObjectStore): Promise<SavedStore> {
    const [keys, values] = await Promise.all([settle(store.getAllKeys()), settle(store.getAll())]);
    const records = keys.flatMap((key, index) => {
      try {
        return [{ key: encode(key), value: encode(values[index]) }];
      } catch {
        skipped++;
        return [];
      }
    });
    const indexes = [...store.indexNames].map((name) => store.index(name)).map(({ name, keyPath, unique, multiEntry }) => ({ name, keyPath, unique, multiEntry }));
    return { name: store.name, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes, records };
  }
  const databases: SavedDatabase[] = [];
  for (const { name } of await indexedDB.databases()) {
    const database = await settle(indexedDB.open(name!));
    try {
      const names = [...database.objectStoreNames];
      const transaction = names.length ? database.transaction(names) : undefined;
      databases.push({ name: name!, version: database.version, stores: await Promise.all(names.map((store) => readStore(transaction!.objectStore(store)))) });
    } finally {
      database.close();
    }
  }
  return { storage: { ...localStorage }, sessionStorage: { ...sessionStorage }, databases, skipped };
}

export async function writePageStorage({ storage, sessionStorage: tabStorage, databases }: PageStorage): Promise<void> {
  function decode(value: any): any {
    if (value === null || typeof value !== "object") return value;
    if (value.$type === "undefined") return undefined;
    if (value.$type === "date") return new Date(value.time);
    if (Array.isArray(value)) return value.map(decode);
    return Object.fromEntries(Object.entries(value).map(([key, content]) => [key, decode(content)]));
  }
  const finish = (request: IDBOpenDBRequest) => new Promise<void>((resolve, reject) => {
    request.onsuccess = () => {
      request.result?.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("The storage of the page is in use"));
  });
  Object.entries(storage).forEach(([key, value]) => localStorage.setItem(key, value));
  Object.entries(tabStorage ?? {}).forEach(([key, value]) => sessionStorage.setItem(key, value));
  for (const { name, version, stores } of databases ?? []) {
    await finish(indexedDB.deleteDatabase(name));
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      for (const { name: storeName, keyPath, autoIncrement, indexes, records } of stores) {
        const store = request.result.createObjectStore(storeName, { keyPath, autoIncrement });
        indexes.forEach(({ name: indexName, keyPath: indexPath, unique, multiEntry }) => store.createIndex(indexName, indexPath, { unique, multiEntry }));
        records.forEach(({ key, value }) => (keyPath === null ? store.put(decode(value), decode(key)) : store.put(decode(value))));
      }
    };
    await finish(request);
  }
}
