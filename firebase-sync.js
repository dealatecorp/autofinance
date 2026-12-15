(function () {
  const firebaseConfig = {
    apiKey: 'AIzaSyBhS2AJoqn5c54vV_iTZ7Jg4WngawcYkrc',
    authDomain: 'profitplus-auto-finance.firebaseapp.com',
    projectId: 'profitplus-auto-finance',
    storageBucket: 'profitplus-auto-finance.firebasestorage.app',
    messagingSenderId: '622920559321',
    appId: '1:622920559321:web:8af2444e18f8a508b52cc8',
  };

  const COLLECTIONS = [
    { key: 'customers', name: 'customers', idField: 'code' },
    { key: 'transactions', name: 'transactions', idField: 'id' },
    { key: 'vouchers', name: 'vouchers', idField: 'id' },
    { key: 'branches', name: 'branches', idField: 'id' },
    { key: 'lines', name: 'lines', idField: 'id' },
    { key: 'books', name: 'books', idField: 'id' },
    { key: 'employees', name: 'employees', idField: 'id' },
    { key: 'vehicleEvents', name: 'vehicleEvents', idField: 'id' },
  ];

  const META_DOC = { collection: 'appMeta', docId: 'settings' };
  const MAX_BATCH_OPS = 450;

  let app = null;
  let auth = null;
  let db = null;
  let readyPromise = null;
  let lastSyncedSnapshot = null;
  let applyingRemote = false;
  let unsubscribers = [];
  let pendingSyncTimer = null;

  function setStatus(text, state = 'online') {
    const el = document.querySelector('#cloud-sync-status');
    if (!el) return;
    const dotClass = state === 'offline' ? 'online-dot offline' : 'online-dot';
    el.innerHTML = `<i class="${dotClass}"></i> ${text}`;
  }

  function stripUndefined(obj) {
    if (Array.isArray(obj)) return obj.map(stripUndefined);
    if (obj && typeof obj === 'object') {
      const clean = {};
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) clean[k] = stripUndefined(v);
      }
      return clean;
    }
    return obj;
  }

  function docIdFor(item, idField, fallbackIndex) {
    const raw = item && item[idField] ? String(item[idField]) : `item-${fallbackIndex}`;
    return raw.replace(/\//g, '_');
  }

  function snapshotToMap(items, idField) {
    const map = new Map();
    (items || []).forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      const id = docIdFor(item, idField, index);
      map.set(id, stripUndefined(item));
    });
    return map;
  }

  async function commitOps(ops) {
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
      const batch = db.batch();
      const slice = ops.slice(i, i + MAX_BATCH_OPS);
      for (const op of slice) {
        if (op.type === 'set') batch.set(op.ref, op.data);
        else if (op.type === 'delete') batch.delete(op.ref);
      }
      await batch.commit();
    }
  }

  async function ensureAuth() {
    if (!auth) return null;
    if (auth.currentUser) return auth.currentUser;
    const cred = await auth.signInAnonymously();
    return cred.user;
  }

  async function fetchCloudStore(seedTemplate) {
    const next = structuredClone(seedTemplate);
    const metaSnap = await db.collection(META_DOC.collection).doc(META_DOC.docId).get();
    const hasMeta = metaSnap.exists;
    if (hasMeta) {
      const meta = metaSnap.data() || {};
      if (typeof meta.nextCode === 'number') next.nextCode = meta.nextCode;
      if (typeof meta.nextReceipt === 'number') next.nextReceipt = meta.nextReceipt;
      if (typeof meta.nextVoucher === 'number') next.nextVoucher = meta.nextVoucher;
      if (Array.isArray(meta.godowns)) next.godowns = meta.godowns;
    }

    let totalDocs = 0;
    for (const col of COLLECTIONS) {
      const snap = await db.collection(col.name).get();
      if (!snap.empty || hasMeta) {
        next[col.key] = snap.docs.map((d) => d.data());
        totalDocs += snap.size;
      }
    }

    return { exists: hasMeta || totalDocs > 0, store: next };
  }

  function buildMetaPayload(storeData) {
    return stripUndefined({
      nextCode: Number(storeData.nextCode) || 1043,
      nextReceipt: Number(storeData.nextReceipt) || 588,
      nextVoucher: Number(storeData.nextVoucher) || 1,
      godowns: Array.isArray(storeData.godowns) ? storeData.godowns : [],
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  }

  async function diffAndWrite(prevStore, nextStore) {
    const ops = [];
    for (const col of COLLECTIONS) {
      const prevMap = snapshotToMap(prevStore?.[col.key], col.idField);
      const nextMap = snapshotToMap(nextStore?.[col.key], col.idField);

      for (const [id, data] of nextMap.entries()) {
        const prevData = prevMap.get(id);
        if (!prevData || JSON.stringify(prevData) !== JSON.stringify(data)) {
          ops.push({ type: 'set', ref: db.collection(col.name).doc(id), data });
        }
      }
      for (const id of prevMap.keys()) {
        if (!nextMap.has(id)) {
          ops.push({ type: 'delete', ref: db.collection(col.name).doc(id) });
        }
      }
    }

    const prevMeta = prevStore
      ? {
          nextCode: prevStore.nextCode,
          nextReceipt: prevStore.nextReceipt,
          nextVoucher: prevStore.nextVoucher,
          godowns: prevStore.godowns,
        }
      : null;
    const nextMeta = {
      nextCode: nextStore.nextCode,
      nextReceipt: nextStore.nextReceipt,
      nextVoucher: nextStore.nextVoucher,
      godowns: nextStore.godowns,
    };
    if (!prevMeta || JSON.stringify(prevMeta) !== JSON.stringify(nextMeta)) {
      ops.push({
        type: 'set',
        ref: db.collection(META_DOC.collection).doc(META_DOC.docId),
        data: buildMetaPayload(nextStore),
      });
    }

    if (ops.length === 0) return;
    setStatus('Syncing to Firebase…');
    await commitOps(ops);
    lastSyncedSnapshot = structuredClone(nextStore);
    setStatus('Synced with Firebase');
  }

  function startRealtimeListeners(getStore, applyRemoteStore) {
    stopRealtimeListeners();

    let debounceTimer = null;
    const scheduleRefresh = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        if (!lastSyncedSnapshot) return;
        try {
          const current = getStore();
          const { exists, store: remote } = await fetchCloudStore(current);
          if (!exists) return;
          if (JSON.stringify(remote) !== JSON.stringify(current)) {
            applyingRemote = true;
            lastSyncedSnapshot = structuredClone(remote);
            applyRemoteStore(remote);
            applyingRemote = false;
            setStatus('Synced with Firebase');
          }
        } catch (err) {
          applyingRemote = false;
          console.warn('[Firebase] Realtime refresh error:', err);
        }
      }, 250);
    };

    for (const col of COLLECTIONS) {
      const unsub = db.collection(col.name).onSnapshot(
        (snap) => {
          if (!snap.metadata.hasPendingWrites && !snap.metadata.fromCache) {
            scheduleRefresh();
          }
        },
        (err) => {
          console.warn(`[Firebase] Listener error (${col.name}):`, err);
        }
      );
      unsubscribers.push(unsub);
    }

    const metaUnsub = db
      .collection(META_DOC.collection)
      .doc(META_DOC.docId)
      .onSnapshot(
        (snap) => {
          if (!snap.metadata.hasPendingWrites && !snap.metadata.fromCache) {
            scheduleRefresh();
          }
        },
        (err) => {
          console.warn('[Firebase] Listener error (appMeta):', err);
        }
      );
    unsubscribers.push(metaUnsub);
  }

  function stopRealtimeListeners() {
    unsubscribers.forEach((unsub) => {
      try { unsub(); } catch {}
    });
    unsubscribers = [];
  }

  async function init(getStore, applyRemoteStore) {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      if (typeof firebase === 'undefined') {
        setStatus('All changes saved locally (Firebase SDK missing)', 'offline');
        return false;
      }
      try {
        app = firebase.apps?.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
        auth = firebase.auth();
        db = firebase.firestore();
        try {
          await db.enablePersistence({ synchronizeTabs: true });
        } catch (persistErr) {
          if (persistErr?.code !== 'failed-precondition' && persistErr?.code !== 'unimplemented') {
            console.warn('[Firebase] Persistence setup note:', persistErr);
          }
        }

        setStatus('Connecting to Firebase…');
        await ensureAuth();

        const localStore = getStore();
        const { exists, store: remoteStore } = await fetchCloudStore(localStore);
        if (!exists) {
          await diffAndWrite(null, localStore);
        } else {
          lastSyncedSnapshot = structuredClone(remoteStore);
          if (JSON.stringify(remoteStore) !== JSON.stringify(localStore)) {
            applyingRemote = true;
            applyRemoteStore(remoteStore);
            applyingRemote = false;
          }
        }

        startRealtimeListeners(getStore, applyRemoteStore);
        setStatus('Synced with Firebase');
        return true;
      } catch (err) {
        applyingRemote = false;
        console.warn('[Firebase] Falling back to local storage:', err);
        setStatus('Offline · Saved locally (Firebase unavailable)', 'offline');
        return false;
      }
    })();
    return readyPromise;
  }

  function syncStore(nextStore) {
    if (applyingRemote || !db || !auth?.currentUser) return;
    const prev = lastSyncedSnapshot;
    const copy = structuredClone(nextStore);
    clearTimeout(pendingSyncTimer);
    pendingSyncTimer = setTimeout(async () => {
      try {
        await diffAndWrite(prev, copy);
      } catch (err) {
        console.warn('[Firebase] Sync error:', err);
        setStatus('Saved locally · Cloud sync pending', 'offline');
      }
    }, 150);
  }

  window.profitPlusFirebase = {
    init,
    syncStore,
    isConnected: () => Boolean(db && auth?.currentUser),
  };
})();

