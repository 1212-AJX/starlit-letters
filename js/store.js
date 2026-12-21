// Local-only photo vault. IndexedDB blobs survive reloads; nothing is ever
// uploaded. Errors are surfaced to the caller so the UI can explain a full or
// unavailable storage rather than silently dropping a memory.
const DB_NAME = "starlit-letters";
const STORE = "photos";

let dbPromise = null;

function openDb() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("此浏览器不支持 IndexedDB"));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("无法打开本地相册"));
    req.onblocked = () => reject(new Error("本地相册被另一个页面占用"));
  });
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let req;
    try {
      req = fn(tx.objectStore(STORE));
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error || new Error("本地相册写入失败"));
    tx.onabort = () => reject(tx.error || new Error("本地相册操作被中止"));
  });
}

export async function savePhoto(record) {
  return run("readwrite", (store) => store.put(record));
}

export async function loadPhotos() {
  const rows = (await run("readonly", (store) => store.getAll())) || [];
  return rows.sort((a, b) => a.added - b.added);
}

export async function deletePhoto(id) {
  return run("readwrite", (store) => store.delete(id));
}

export async function clearPhotos() {
  return run("readwrite", (store) => store.clear());
}
