// Solo altas sin adjuntos ni efectos sobre otros registros.
(function (CB) {
  'use strict';
  const allowed = new Set(['sleep', 'gas', 'tummy', 'health']);
  let opening;
  function database() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('elian-outbox', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('logs', { keyPath: 'id' }).createIndex('owner', 'owner');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => { opening = null; throw error; });
    return opening;
  }
  async function run(mode, operation) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('logs', mode);
      const request = operation(tx.objectStore('logs'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('No se pudo acceder a los pendientes'));
    });
  }
  const list = owner => run('readonly', store => store.index('owner').getAll(owner));
  async function enqueue(entry, owner, id) {
    if (!owner || !id || !allowed.has(entry.type)) throw new Error('Este registro necesita conexión');
    await run('readwrite', store => store.put({ id, entry, owner, queued: Date.now() }));
  }
  const flights = new Map();
  function flush(owner, send) {
    if (!flights.has(owner)) {
      const task = list(owner).then(async items => {
        for (const item of items.sort((a,b) => a.queued - b.queued)) {
          await send(item.entry, owner, item.id);
          await run('readwrite', store => store.delete(item.id));
        }
      }).finally(() => flights.delete(owner));
      flights.set(owner, task);
    }
    return flights.get(owner);
  }
  CB.outbox = { enqueue, flush, list, supports: type => allowed.has(type) };
})(window.CuidadoBebe);
