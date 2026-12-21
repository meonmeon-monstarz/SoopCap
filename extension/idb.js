// IndexedDB (extension origin): 'kv' for the chosen folder handle, 'pending' for captures not saved yet (임시 보관함).
(function (root) {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('soopcap', 2);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('pending')) db.createObjectStore('pending', { keyPath: 'id' });
      };
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };
      r.onerror = () => { dbp = null; rej(r.error); };
    });
    return dbp;
  }
  function req(store, mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      const tx = db.transaction(store, mode);
      const q = fn(tx.objectStore(store));
      tx.oncomplete = () => res(q && q.result);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    }));
  }
  const idbGet = key => req('kv', 'readonly', s => s.get(key));
  const idbSet = (key, val) => req('kv', 'readwrite', s => s.put(val, key));
  const idbDel = key => req('kv', 'readwrite', s => s.delete(key));
  const pendingPut = item => req('pending', 'readwrite', s => s.put(item));
  const pendingGet = id => req('pending', 'readonly', s => s.get(id));
  const pendingDel = id => req('pending', 'readwrite', s => s.delete(id));
  const pendingList = () => req('pending', 'readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => y.created - x.created));
  const pendingCount = () => req('pending', 'readonly', s => s.count());
  root.SCdb = { idbGet, idbSet, idbDel, pendingPut, pendingGet, pendingDel, pendingList, pendingCount };
})(typeof self !== 'undefined' ? self : this);
