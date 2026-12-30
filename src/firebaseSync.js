import { 
  collection, 
  onSnapshot, 
  doc, 
  setDoc, 
  deleteDoc, 
  getDocs, 
  query,
  where,
  runTransaction, 
  increment, 
  updateDoc, 
  getDoc,
  writeBatch,
  serverTimestamp,
  Timestamp
} from "firebase/firestore";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from "firebase/auth";
import { db, auth } from "./firebase.js";
import {
  saveCollectionToIndexedDb,
  loadCollectionFromIndexedDb,
  saveMasterCache,
  loadMasterCache,
  getLocalManifest,
  setLocalManifest
} from "./indexedDbCache.js";
import {
  estimateFirestoreDocBytes,
  FIRESTORE_SAFE_DOC_BYTES,
  stripEphemeralClientFields
} from "./clientEditUtils.js";

export {
  saveCollectionToIndexedDb,
  loadCollectionFromIndexedDb,
  saveMasterCache,
  loadMasterCache,
  getLocalManifest,
  setLocalManifest
};

// Nome das coleções sincronizadas
const COLLECTIONS = [
  'CLIENTES_CADASTRADOS',
  'Registro_Vendas',
  'CAD_LENTES',
  'CAD_ARMACOES',
  'CAD_ACESSORIOS',
  'CAD_BRINDES',
  'CONTAS_PAGAR',
  'CONTAS_RECEBER',
  'USUARIOS',
  'FLUXO_CAIXA',
  'TRANSFERENCIAS_ESTOQUE',
  'VOUCHERS',
  'COMUNICADOS_SISTEMA'
];

// 🛡️ Coleções operacionais críticas: um cache vazio NUNCA deve ser marcado como "carregado" por 7 dias
const CRITICAL_NON_EMPTY_COLLECTIONS = new Set([
  'CLIENTES_CADASTRADOS',
  'Registro_Vendas',
  'CAD_ARMACOES',
  'CAD_LENTES'
]);

// ──────────────────────────────────────────────────────────────────
// TELEMETRIA DE LEITURAS & CIRCUIT-BREAKER CONTRA ERROS/COTA FIRESTORE
// ──────────────────────────────────────────────────────────────────
const TAB_INSTANCE_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const FULL_RESYNC_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
const COLLECTION_SYNC_COOLDOWN_MS = 1500; // Evita bursts repetidos na mesma coleção
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutos em modo economia se atingir cota
const RECENT_DELETES_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const RECENT_DELETES_MAX = 100;

let quotaCircuitBreakerUntil = 0;
let recentDeletesCache = [];
let inMemoryLocalManifest = null;
const activeSyncedStates = new Set();

/**
 * 🛡️ Mantém o estado em memória de `subscribeToCollections` (e o IndexedDB) 100% sincronizado
 * imediatamente após qualquer escrita/exclusão local (`saveDocument`, `saveBatch`, `deleteDocument`).
 * Impede que `skippedSelfWrites` deixe `state[colName]` obsoleto e reverta edições de OS/clientes
 * no próximo Delta Sync!
 */
export const patchLocalSyncedCollection = (collectionName, op, docOrId) => {
  if (!collectionName || collectionName === '_METADATA') return;
  let safeDoc = docOrId;
  if (op === 'save' && docOrId && typeof docOrId === 'object') {
    safeDoc = { ...docOrId };
    delete safeDoc._serverUpdatedAt;
  }
  activeSyncedStates.forEach((entry) => {
    if (!entry || !entry.state || !Array.isArray(entry.state[collectionName])) return;
    if (op === 'save' && safeDoc && typeof safeDoc === 'object') {
      entry.state[collectionName] = mergeDeltaDocs(entry.state[collectionName], [safeDoc]);
      entry.loadedCollections?.add(collectionName);
      saveCollectionToIndexedDb(collectionName, entry.state[collectionName]).catch(() => {});
    } else if (op === 'delete' && docOrId) {
      entry.state[collectionName] = mergeDeltaDocs(entry.state[collectionName], [], [String(docOrId)]);
      saveCollectionToIndexedDb(collectionName, entry.state[collectionName]).catch(() => {});
    }
  });
};

const firestoreReadMetrics = {
  deltaReads: 0,
  fullReads: 0,
  manifestEvents: 0,
  cacheHits: 0,
  skippedSelfWrites: 0,
  readErrors: 0,
  lastErrorCode: null,
  lastErrorAt: null
};

export const getFirestoreReadMetrics = () => ({
  ...firestoreReadMetrics,
  totalDocReads: firestoreReadMetrics.deltaReads + firestoreReadMetrics.fullReads,
  quotaBlockedUntil: quotaCircuitBreakerUntil,
  circuitBreakerOpen: Date.now() < quotaCircuitBreakerUntil,
  tabId: TAB_INSTANCE_ID
});

export const resetFirestoreReadMetrics = () => {
  firestoreReadMetrics.deltaReads = 0;
  firestoreReadMetrics.fullReads = 0;
  firestoreReadMetrics.manifestEvents = 0;
  firestoreReadMetrics.cacheHits = 0;
  firestoreReadMetrics.skippedSelfWrites = 0;
  firestoreReadMetrics.readErrors = 0;
  firestoreReadMetrics.lastErrorCode = null;
  firestoreReadMetrics.lastErrorAt = null;
};

export const isReadCircuitBreakerOpen = () => Date.now() < quotaCircuitBreakerUntil;

export const resetReadCircuitBreaker = () => {
  quotaCircuitBreakerUntil = 0;
};

export const isQuotaError = (err) => {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('quota')
  );
};

export const handleFirestoreReadError = (err, context = 'sync') => {
  firestoreReadMetrics.readErrors++;
  const code = String(err?.code || err?.name || 'unknown');
  firestoreReadMetrics.lastErrorCode = code;
  firestoreReadMetrics.lastErrorAt = new Date().toISOString();

  if (isQuotaError(err)) {
    quotaCircuitBreakerUntil = Date.now() + QUOTA_COOLDOWN_MS;
    console.warn(`[Firestore Quota] Cota de leituras atingida em ${context}. Ativando modo economia por 5 min (operando via cache local IndexedDB).`);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('yasmin-firestore-quota-warning', {
        detail: {
          code,
          context,
          blockedUntil: quotaCircuitBreakerUntil,
          message: 'Modo economia do banco ativado temporariamente — sistema operando normalmente pelo cache local.'
        }
      }));
    }
    return { isQuota: true, code };
  }

  console.warn(`[Firestore Read] Aviso em ${context} (mantendo cache local):`, err?.message || err);
  return { isQuota: false, code };
};

if (typeof window !== 'undefined') {
  window.__YASMIN_FIRESTORE_METRICS__ = getFirestoreReadMetrics;
}

// ──────────────────────────────────────────────────────────────────
// SISTEMA DE CONTROLE DE VERSÃO / MANIFESTO INCREMENTAL (DELTA SYNC)
// ──────────────────────────────────────────────────────────────────
let manifestDebounceTimer = null;
const pendingManifestUpdates = new Set();
let pendingDeletedEntries = [];
let knownCloudManifestState = {};

/**
 * Garante carimbo monotônico crescente mesmo quando o relógio do computador local
 * está atrasado em relação à nuvem (ex.: PC de loja com data/hora errada).
 */
export const computeMonotonicTimestamp = (localNowMs, knownCloudTsMs = 0) => {
  const localVal = Number(localNowMs || 0);
  const cloudVal = Number(knownCloudTsMs || 0);
  if (cloudVal > 0 && localVal <= cloudVal) {
    return cloudVal + 1;
  }
  return localVal || Date.now();
};

/**
 * Decide se uma coleção precisa rodar Delta Sync com base em revisão monotônica
 * no servidor (`_rev_*`), carimbo de tempo e detecção de rollback por relógio atrasado.
 */
export const shouldTriggerCollectionDelta = ({
  cloudTime = 0,
  localTime = 0,
  cloudRev = 0,
  localRev = 0
} = {}) => {
  const cRev = Number(cloudRev || 0);
  const lRev = Number(localRev || 0);
  if (cRev > lRev) return true;

  const cTime = Number(cloudTime || 0);
  const lTime = Number(localTime || 0);
  if (cTime > lTime) return true;

  // Detecta se um terminal antigo com relógio atrasado recuou o carimbo no manifesto
  if (cTime > 0 && lTime > 0 && cTime < lTime - 60000) return true;

  return false;
};

/**
 * Faz merge incremental (upsert por id) de documentos alterados no array em memória.
 */
export const mergeDeltaDocs = (existingDocs = [], deltaDocs = [], deletedIds = []) => {
  const map = new Map();
  const deletedSet = new Set((deletedIds || []).map(id => String(id)));

  (existingDocs || []).forEach(docItem => {
    if (!docItem) return;
    const key = String(docItem.id || docItem._id || '');
    if (key && !deletedSet.has(key)) {
      map.set(key, docItem);
    } else if (!key) {
      map.set(`__anon_${map.size}`, docItem);
    }
  });

  (deltaDocs || []).forEach(docItem => {
    if (!docItem) return;
    const key = String(docItem.id || docItem._id || '');
    if (key && !deletedSet.has(key)) {
      const existing = map.get(key);
      if (existing) {
        const existingMs = Number(existing._updatedAtMs || 0);
        const incomingMs = Number(docItem._updatedAtMs || 0);
        // Não permite que um eco/delta mais antigo reverta uma edição local mais recente
        if (existingMs > 0 && incomingMs > 0 && incomingMs < existingMs) {
          return;
        }
      }
      map.set(key, docItem);
    }
  });

  return Array.from(map.values());
};

/**
 * Atualiza o carimbo de data/hora da coleção alterada no documento de manifesto.
 * Também atualiza imediatamente o manifesto local desta aba para evitar eco (self-read)
 * e propaga exclusões recentes via `_recentDeletes` sem exigir full-scan em outros terminais.
 */
export const touchCollectionManifest = (collectionName, options = {}) => {
  if (!collectionName || collectionName === '_METADATA') return;
  const nowImmediate = computeMonotonicTimestamp(Date.now(), knownCloudManifestState[collectionName]);
  pendingManifestUpdates.add(collectionName);

  if (options?.deletedDocId) {
    pendingDeletedEntries.push({
      col: collectionName,
      id: String(options.deletedDocId),
      ts: nowImmediate
    });
  }

  // Atualiza manifesto local imediatamente para evitar que a própria aba releia o que acabou de gravar
  if (inMemoryLocalManifest && typeof inMemoryLocalManifest === 'object') {
    inMemoryLocalManifest[collectionName] = Math.max(Number(inMemoryLocalManifest[collectionName] || 0), nowImmediate + 2000);
    if (options?.deletedDocId) {
      inMemoryLocalManifest._lastDeleteTs = Math.max(Number(inMemoryLocalManifest._lastDeleteTs || 0), nowImmediate + 2000);
    }
    setLocalManifest(inMemoryLocalManifest).catch(() => {});
  }

  if (manifestDebounceTimer) clearTimeout(manifestDebounceTimer);
  manifestDebounceTimer = setTimeout(async () => {
    if (!db || pendingManifestUpdates.size === 0) return;
    const rawNow = Date.now();
    const colsToFlush = Array.from(pendingManifestUpdates);
    pendingManifestUpdates.clear();

    const monotonicGlobal = computeMonotonicTimestamp(rawNow, knownCloudManifestState._lastUpdated);
    const updateObj = {
      _lastUpdated: monotonicGlobal,
      _serverTs: serverTimestamp(),
      _lastOriginTab: TAB_INSTANCE_ID
    };

    const nextColTimestamps = {};
    colsToFlush.forEach(col => {
      const colTs = computeMonotonicTimestamp(rawNow, Math.max(
        Number(knownCloudManifestState[col] || 0),
        Number(inMemoryLocalManifest?.[col] || 0)
      ));
      nextColTimestamps[col] = colTs;
      updateObj[col] = colTs;
      // Contador monotônico no servidor: imune a qualquer relógio atrasado ou adiantado!
      updateObj[`_rev_${col}`] = increment(1);
    });

    if (pendingDeletedEntries.length > 0) {
      const cutoff = monotonicGlobal - RECENT_DELETES_TTL_MS;
      const mergedDeletes = [...recentDeletesCache, ...pendingDeletedEntries]
        .filter(entry => entry && entry.col && entry.id && Number(entry.ts || 0) >= cutoff)
        .slice(-RECENT_DELETES_MAX);
      recentDeletesCache = mergedDeletes;
      pendingDeletedEntries = [];
      updateObj._recentDeletes = mergedDeletes;
    }

    // Sincroniza timestamp e revisão estimada no manifesto local desta aba para impedir self-echo
    try {
      const currentLocal = inMemoryLocalManifest || (await getLocalManifest());
      const nextLocal = { ...(currentLocal || {}) };
      colsToFlush.forEach(col => {
        nextLocal[col] = Math.max(Number(nextLocal[col] || 0), nextColTimestamps[col]);
        const baseRev = Math.max(
          Number(knownCloudManifestState[`_rev_${col}`] || 0),
          Number(nextLocal[`_rev_${col}`] || 0)
        );
        nextLocal[`_rev_${col}`] = baseRev + 1;
        knownCloudManifestState[col] = nextLocal[col];
        knownCloudManifestState[`_rev_${col}`] = nextLocal[`_rev_${col}`];
      });
      knownCloudManifestState._lastUpdated = monotonicGlobal;
      if (updateObj._recentDeletes) {
        nextLocal._lastDeleteTs = Math.max(Number(nextLocal._lastDeleteTs || 0), monotonicGlobal);
      }
      inMemoryLocalManifest = nextLocal;
      setLocalManifest(nextLocal).catch(() => {});
    } catch {}

    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    try {
      const manifestRef = doc(db, '_METADATA', 'sync_manifest');
      await setDoc(manifestRef, updateObj, { merge: true });
    } catch (e) {
      // Falha silenciosa para não impactar operações do usuário
    }
  }, 800);
};

/**
 * Normaliza lentes cadastradas:
 * Todas as lentes existentes no sistema são DIGITAIS por padrão (estoque infinito 999999),
 * a não ser que tenham sido explicitamente cadastradas ou alteradas para 'Física'.
 */
export const normalizeLentesAllDigital = (lentes = []) => {
  if (!Array.isArray(lentes)) return [];
  return lentes.map(item => {
    if (!item || typeof item !== 'object') return item;
    const rawTipo = String(item.TIPO_LENTE || item.tipo_lente || item.FORMATO || item.formato || '').trim().toLowerCase();
    const isExplicitFisica = rawTipo.includes('físic') || rawTipo.includes('fisic');
    if (!isExplicitFisica) {
      return {
        ...item,
        TIPO_LENTE: 'Digital',
        FORMATO: 'Digital',
        tipo_lente: 'Digital',
        formato: 'Digital',
        ESTOQUE: 999999,
        ...(item['EM ESTOQUE'] !== undefined ? { 'EM ESTOQUE': 999999 } : {}),
        ...(item['estoque'] !== undefined ? { estoque: 999999 } : {})
      };
    }
    return item;
  });
};

/**
 * Escuta todas as coleções do Firestore com otimização máxima de leituras (Delta Sync + Cache-First):
 * 1. Aguarda a hidratação completa do IndexedDB ANTES de abrir o manifesto (0 leituras no F5).
 * 2. Monitoramento de manifesto central (_METADATA/sync_manifest - apenas 1 leitura).
 * 3. Sincronização INCREMENTAL por `_updatedAtMs` / `updatedAt` (baixa apenas os 1–5 docs alterados, nunca a coleção inteira).
 * 4. Propaga exclusões via `_recentDeletes` sem full-scan e suprime eco da própria aba.
 * 5. Trava de concorrência por coleção (`inFlightSyncs`) + circuit-breaker em erro de cota + backoff exponencial (sem abrir 13 listeners).
 */
export const subscribeToCollections = (onDataUpdate, currentUser = null) => {
  if (!db) return () => {};

  const unsubscribes = [];
  const state = {};
  const loadedCollections = new Set();
  const inFlightSyncs = new Set();
  const forcedEmptyResyncTried = new Set();
  const lastSyncAttemptMs = {};
  let isSubscribed = true;
  let retryTimer = null;
  let retryAttempt = 0;

  // Filtragem inteligente por perfil:
  // Vendedores no PDV não precisam assinar CONTAS_PAGAR nem TRANSFERENCIAS_ESTOQUE
  const isVendor = String(currentUser?.role || '').trim().toLowerCase() === 'vendedor';
  const targetCollections = isVendor
    ? COLLECTIONS.filter(c => c !== 'CONTAS_PAGAR' && c !== 'TRANSFERENCIAS_ESTOQUE')
    : COLLECTIONS;

  targetCollections.forEach(colName => {
    state[colName] = [];
  });

  const syncedStateEntry = { state, loadedCollections };
  activeSyncedStates.add(syncedStateEntry);

  // 🛡️ Versão do esquema de manifesto: v4 ativa Delta Sync por relógio do servidor (_serverUpdatedAt + _rev_*) imune a relógio local errado
  const MANIFEST_SCHEMA_VERSION = 'v4_server_clock_delta';

  const fetchCollectionDeltaOrFull = async (colName, localTime, forceFull = false, localServerMs = 0) => {
    if (!isSubscribed || isReadCircuitBreakerOpen()) return { changed: false, skipped: true };
    if (inFlightSyncs.has(colName)) return { changed: false, skipped: true };

    const nowMs = Date.now();
    if (!forceFull && lastSyncAttemptMs[colName] && (nowMs - lastSyncAttemptMs[colName]) < COLLECTION_SYNC_COOLDOWN_MS) {
      return { changed: false, skipped: true };
    }

    inFlightSyncs.add(colName);
    lastSyncAttemptMs[colName] = nowMs;

    try {
      const canUseDelta = !forceFull && loadedCollections.has(colName) && (localTime > 0 || localServerMs > 0) && (localTime === 0 || (nowMs - localTime) < FULL_RESYNC_MAX_AGE_MS);

      if (canUseDelta) {
        const sinceMs = Math.max(0, localTime - 15000); // 15s de margem contra pequeno drift
        const deltaDocsMap = new Map();

        // Query 1 (Principal — Imune a relógio errado no PC): usa `_serverUpdatedAt` carimbado pelo servidor Google Cloud
        if (localServerMs > 0 && typeof Timestamp?.fromMillis === 'function') {
          try {
            const sinceServerTs = Timestamp.fromMillis(Math.max(0, localServerMs - 15000));
            const qSrv = query(collection(db, colName), where('_serverUpdatedAt', '>', sinceServerTs));
            const snapSrv = await withTimeout(getDocs(qSrv), 6000, `Timeout delta sync (_serverUpdatedAt) em ${colName}`);
            snapSrv.forEach(d => deltaDocsMap.set(d.id, { id: d.id, ...d.data() }));
            firestoreReadMetrics.deltaReads += snapSrv.size;
          } catch {}
        }

        // Query 2 (Compatibilidade): documentos gravados com carimbo numérico `_updatedAtMs`
        if (localTime > 0) {
          const qMs = query(collection(db, colName), where('_updatedAtMs', '>', sinceMs));
          const snapMs = await withTimeout(getDocs(qMs), 6000, `Timeout delta sync (_updatedAtMs) em ${colName}`);
          snapMs.forEach(d => deltaDocsMap.set(d.id, { id: d.id, ...d.data() }));
          firestoreReadMetrics.deltaReads += snapMs.size;
        }

        // Query 3 (Compatibilidade com abas antigas): se nada veio acima, checa `updatedAt` ISO
        if (deltaDocsMap.size === 0 && localTime > 0) {
          try {
            const sinceIso = new Date(sinceMs).toISOString();
            const qIso = query(collection(db, colName), where('updatedAt', '>', sinceIso));
            const snapIso = await withTimeout(getDocs(qIso), 5000, `Timeout delta sync (updatedAt) em ${colName}`);
            snapIso.forEach(d => deltaDocsMap.set(d.id, { id: d.id, ...d.data() }));
            firestoreReadMetrics.deltaReads += snapIso.size;
          } catch {}
        }

        if (deltaDocsMap.size > 0) {
          let deltaDocs = Array.from(deltaDocsMap.values());
          if (colName === 'CAD_LENTES') deltaDocs = normalizeLentesAllDigital(deltaDocs);
          const merged = mergeDeltaDocs(state[colName], deltaDocs);
          state[colName] = merged;
          loadedCollections.add(colName);
          saveCollectionToIndexedDb(colName, merged).catch(() => {});
          if (isSubscribed) onDataUpdate({ ...state }, colName);
          return { changed: true, mode: 'delta', count: deltaDocs.length };
        }

        return { changed: false, mode: 'delta_empty', count: 0 };
      }

      // Carga completa inicial (apenas quando navegador ainda não tem cache local da coleção ou expirou > 7 dias)
      const snap = await withTimeout(getDocs(collection(db, colName)), 10000, `Timeout carga inicial em ${colName}`);
      let docs = [];
      snap.forEach(d => docs.push({ id: d.id, ...d.data() }));
      firestoreReadMetrics.fullReads += docs.length;
      if (colName === 'CAD_LENTES') docs = normalizeLentesAllDigital(docs);
      state[colName] = docs;
      loadedCollections.add(colName);
      saveCollectionToIndexedDb(colName, docs).catch(() => {});
      if (isSubscribed) onDataUpdate({ ...state }, colName);
      return { changed: true, mode: 'full', count: docs.length };
    } catch (fetchErr) {
      handleFirestoreReadError(fetchErr, `sync:${colName}`);
      return { changed: false, error: fetchErr };
    } finally {
      inFlightSyncs.delete(colName);
    }
  };

  const attachManifestListener = () => {
    if (!isSubscribed || !db) return;

    try {
      const manifestRef = doc(db, '_METADATA', 'sync_manifest');
      const manifestUnsub = onSnapshot(manifestRef, async (manifestSnap) => {
        if (!isSubscribed) return;
        // Ignora eco otimista local antes da confirmação do servidor
        if (manifestSnap.metadata?.hasPendingWrites) return;

        retryAttempt = 0;
        firestoreReadMetrics.manifestEvents++;

        if (isReadCircuitBreakerOpen()) return;

        if (!manifestSnap.exists()) {
          const initManifest = { _lastUpdated: Date.now(), _schemaVersion: MANIFEST_SCHEMA_VERSION };
          for (const colName of targetCollections) {
            if (!isSubscribed || isReadCircuitBreakerOpen()) break;
            const res = await fetchCollectionDeltaOrFull(colName, 0, true);
            if (!res.error) {
              initManifest[colName] = Date.now();
            }
          }
          inMemoryLocalManifest = initManifest;
          setLocalManifest(initManifest).catch(() => {});
          setDoc(manifestRef, initManifest, { merge: true }).catch(() => {});
          return;
        }

        const cloudManifest = manifestSnap.data() || {};
        knownCloudManifestState = { ...knownCloudManifestState, ...cloudManifest };
        const cloudServerMs = typeof cloudManifest._serverTs?.toMillis === 'function'
          ? cloudManifest._serverTs.toMillis()
          : (typeof cloudManifest._serverTs?.seconds === 'number' ? cloudManifest._serverTs.seconds * 1000 : 0);

        if (Array.isArray(cloudManifest._recentDeletes)) {
          recentDeletesCache = cloudManifest._recentDeletes;
        }

        const localManifest = inMemoryLocalManifest || (await getLocalManifest()) || {};
        const updatedLocalManifest = { ...localManifest };
        const isSchemaOutdated = localManifest._schemaVersion !== MANIFEST_SCHEMA_VERSION;
        let manifestModified = false;

        // 1. Propagar exclusões recentes via `_recentDeletes` sem precisar baixar coleções inteiras (0 leituras!)
        const lastDeleteTs = Number(localManifest._lastDeleteTs || 0);
        let maxDeleteTs = lastDeleteTs;
        if (Array.isArray(cloudManifest._recentDeletes) && cloudManifest._recentDeletes.length > 0) {
          const deletesByCol = {};
          cloudManifest._recentDeletes.forEach(entry => {
            if (!entry || !entry.col || !entry.id) return;
            const ts = Number(entry.ts || 0);
            if (ts > lastDeleteTs) {
              if (!deletesByCol[entry.col]) deletesByCol[entry.col] = [];
              deletesByCol[entry.col].push(String(entry.id));
              if (ts > maxDeleteTs) maxDeleteTs = ts;
            }
          });

          Object.keys(deletesByCol).forEach(colName => {
            if (!targetCollections.includes(colName) || !Array.isArray(state[colName])) return;
            const beforeLen = state[colName].length;
            const nextList = mergeDeltaDocs(state[colName], [], deletesByCol[colName]);
            if (nextList.length !== beforeLen) {
              state[colName] = nextList;
              saveCollectionToIndexedDb(colName, nextList).catch(() => {});
              if (isSubscribed) onDataUpdate({ ...state }, colName);
            }
          });

          if (maxDeleteTs > lastDeleteTs) {
            updatedLocalManifest._lastDeleteTs = maxDeleteTs;
            manifestModified = true;
          }
        }

        // 2. Verificar apenas coleções que realmente precisam de atualização
        const isSelfOrigin = cloudManifest._lastOriginTab && cloudManifest._lastOriginTab === TAB_INSTANCE_ID;

        for (const colName of targetCollections) {
          if (!isSubscribed || isReadCircuitBreakerOpen()) break;

          const cloudTime = Number(cloudManifest[colName] || 0);
          const localTime = Number(localManifest[colName] || 0);
          const cloudRev = Number(cloudManifest[`_rev_${colName}`] || 0);
          const localRev = Number(localManifest[`_rev_${colName}`] || 0);
          const localServerMs = Number(localManifest[`_srv_${colName}`] || 0);
          const isLoaded = loadedCollections.has(colName);
          const isCriticalEmpty = CRITICAL_NON_EMPTY_COLLECTIONS.has(colName) && (state[colName]?.length || 0) === 0 && !forcedEmptyResyncTried.has(colName);

          const needsFull = !isLoaded || localTime === 0 || isSchemaOutdated || isCriticalEmpty || (Date.now() - localTime > FULL_RESYNC_MAX_AGE_MS);
          const needsDelta = !needsFull && shouldTriggerCollectionDelta({ cloudTime, localTime, cloudRev, localRev });

          if (isCriticalEmpty && needsFull) {
            forcedEmptyResyncTried.add(colName);
          }

          if (!needsFull && !needsDelta) {
            firestoreReadMetrics.cacheHits++;
            continue;
          }

          if (
            needsDelta &&
            isSelfOrigin &&
            cloudTime <= Number(inMemoryLocalManifest?.[colName] || 0) &&
            cloudRev <= Number(inMemoryLocalManifest?.[`_rev_${colName}`] || 0)
          ) {
            firestoreReadMetrics.skippedSelfWrites++;
            continue;
          }

          const res = await fetchCollectionDeltaOrFull(colName, localTime, needsFull, localServerMs);
          if (!res.error && !res.skipped) {
            // Se era delta e não encontrou nenhum doc (ex: outro terminal antigo com relógio atrasado gravou sem _serverUpdatedAt),
            // para coleções operacionais (<= 500 itens: clientes, vendas, receber, caixa, vouchers) faz 1 refresh seguro;
            // catálogos grandes (armações 1500+, lentes 1100+) permanecem em delta sem explodir cota.
            if (res.mode === 'delta_empty' && !isSelfOrigin && (state[colName]?.length || 0) <= 500 && (!updatedLocalManifest._lastDeleteTs || cloudTime > updatedLocalManifest._lastDeleteTs || cloudRev > localRev)) {
              const fallbackRes = await fetchCollectionDeltaOrFull(colName, 0, true, 0);
              if (!fallbackRes.error) {
                updatedLocalManifest[colName] = cloudTime > 0 ? Math.max(cloudTime, localTime) : Date.now();
                if (cloudRev > 0) updatedLocalManifest[`_rev_${colName}`] = cloudRev;
                if (cloudServerMs > 0) updatedLocalManifest[`_srv_${colName}`] = cloudServerMs;
                manifestModified = true;
              }
            } else {
              updatedLocalManifest[colName] = cloudTime > 0 ? Math.max(cloudTime, localTime) : Math.max(localTime, Date.now());
              if (cloudRev > 0) updatedLocalManifest[`_rev_${colName}`] = cloudRev;
              if (cloudServerMs > 0) updatedLocalManifest[`_srv_${colName}`] = cloudServerMs;
              manifestModified = true;
            }
          }
        }

        if (manifestModified || isSchemaOutdated) {
          updatedLocalManifest._schemaVersion = MANIFEST_SCHEMA_VERSION;
          inMemoryLocalManifest = updatedLocalManifest;
          setLocalManifest(updatedLocalManifest).catch(() => {});
        }
      }, (manifestErr) => {
        // 🛡️ NÃO abre 13 listeners completos em caso de erro! Usa backoff exponencial e preserva o cache local IndexedDB.
        const errInfo = handleFirestoreReadError(manifestErr, '_METADATA/sync_manifest');
        if (!isSubscribed) return;

        retryAttempt = Math.min(retryAttempt + 1, 5);
        const backoffMs = errInfo.isQuota
          ? QUOTA_COOLDOWN_MS
          : Math.min(300000, 5000 * Math.pow(3, retryAttempt - 1)); // 5s, 15s, 45s, 135s, 300s

        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          if (isSubscribed) {
            try { manifestUnsub(); } catch {}
            attachManifestListener();
          }
        }, backoffMs);
      });

      if (manifestUnsub) unsubscribes.push(manifestUnsub);
    } catch (err) {
      handleFirestoreReadError(err, 'setup_manifest');
    }
  };

  // 1. Aguarda carregamento completo do Cache Local (IndexedDB / localStorage) ANTES de abrir o manifesto -> 0 LEITURAS no F5!
  (async () => {
    try {
      const [cachedData, localManifest] = await Promise.all([
        loadMasterCache().catch(() => ({})),
        getLocalManifest().catch(() => ({}))
      ]);

      inMemoryLocalManifest = localManifest || {};

      if (cachedData && typeof cachedData === 'object') {
        let hasAnyItem = false;
        targetCollections.forEach(colName => {
          const cachedList = cachedData[colName];
          const hasSavedTimestamp = Number(inMemoryLocalManifest?.[colName] || 0) > 0;
          const isCritical = CRITICAL_NON_EMPTY_COLLECTIONS.has(colName);
          if (Array.isArray(cachedList) && (cachedList.length > 0 || (!isCritical && hasSavedTimestamp))) {
            state[colName] = colName === 'CAD_LENTES' ? normalizeLentesAllDigital(cachedList) : cachedList;
            loadedCollections.add(colName);
            if (cachedList.length > 0) hasAnyItem = true;
          }
        });
        if (hasAnyItem && isSubscribed) {
          onDataUpdate({ ...state }, null);
        }
      }
    } catch (cacheErr) {
      console.warn('[Sync] Aviso ao carregar cache local inicial:', cacheErr);
    } finally {
      if (isSubscribed) {
        attachManifestListener();
      }
    }
  })();

  return () => {
    isSubscribed = false;
    activeSyncedStates.delete(syncedStateEntry);
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    unsubscribes.forEach(unsub => {
      try { unsub(); } catch {}
    });
  };
};

/**
 * 🔄 Ressincronização manual segura (1 clique) para recuperar navegadores com cache vazio ou desatualizado.
 * Respeita o circuit-breaker de cota e atualiza IndexedDB, estado em memória e manifesto local.
 */
export const forceResyncCollections = async (colNames = [], onDataUpdate = null) => {
  if (!db) return { ok: false, error: 'db_not_initialized' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'offline' };
  }
  if (isReadCircuitBreakerOpen()) {
    return { ok: false, error: 'quota_circuit_breaker' };
  }

  const targets = (Array.isArray(colNames) && colNames.length > 0 ? colNames : COLLECTIONS)
    .filter(c => c && c !== '_METADATA');

  const syncedData = {};
  const results = {};
  const currentLocal = inMemoryLocalManifest || (await getLocalManifest().catch(() => ({}))) || {};
  const nextLocal = { ...currentLocal };

  for (const colName of targets) {
    if (isReadCircuitBreakerOpen()) {
      results[colName] = { ok: false, error: 'quota_circuit_breaker' };
      break;
    }
    try {
      const snap = await withTimeout(getDocs(collection(db, colName)), 12000, `Timeout forceResync em ${colName}`);
      let docs = [];
      snap.forEach(d => docs.push({ id: d.id, ...d.data() }));
      firestoreReadMetrics.fullReads += docs.length;
      if (colName === 'CAD_LENTES') docs = normalizeLentesAllDigital(docs);

      syncedData[colName] = docs;
      results[colName] = { ok: true, count: docs.length };

      saveCollectionToIndexedDb(colName, docs).catch(() => {});
      activeSyncedStates.forEach(entry => {
        if (entry && entry.state) {
          entry.state[colName] = docs;
          entry.loadedCollections?.add(colName);
        }
      });

      const knownTime = Number(knownCloudManifestState?.[colName] || 0);
      const knownRev = Number(knownCloudManifestState?.[`_rev_${colName}`] || 0);
      nextLocal[colName] = knownTime > 0 ? knownTime : Date.now();
      if (knownRev > 0) nextLocal[`_rev_${colName}`] = knownRev;

      if (typeof onDataUpdate === 'function') {
        onDataUpdate({ [colName]: docs }, colName);
      }
    } catch (err) {
      handleFirestoreReadError(err, `forceResync:${colName}`);
      results[colName] = { ok: false, error: err?.message || 'error' };
    }
  }

  inMemoryLocalManifest = nextLocal;
  setLocalManifest(nextLocal).catch(() => {});

  const anyOk = Object.values(results).some(r => r && r.ok);
  return { ok: anyOk, results, syncedData };
};

// ══════════════════════════════════════════════════════════════════
// 0. GERENCIADOR DE FILA OFFLINE & CONTINGÊNCIA (OFFLINE-FIRST)
// ══════════════════════════════════════════════════════════════════
export const OFFLINE_QUEUE_KEY = 'YASMIN_OFFLINE_SYNC_QUEUE';
export const OFFLINE_BACKUP_KEY = 'YASMIN_OFFLINE_DATA_BACKUP';
export const DEAD_LETTER_QUEUE_KEY = 'YASMIN_DEAD_LETTER_QUEUE';

// Limpeza preventiva de emergência no carregamento:
// Se houver backup com mais de 1.5MB no localStorage, remove-o para liberar espaço para o Firestore
if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
  try {
    const raw = localStorage.getItem(OFFLINE_BACKUP_KEY);
    if (raw && raw.length > 1500000) {
      localStorage.removeItem(OFFLINE_BACKUP_KEY);
      console.info('[Storage] Chave de backup pesada removida para desocupar cota do Firestore.');
    }
  } catch {}
}

export const getOfflineQueue = () => {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
};

export const enqueueOfflineOp = (type, collectionName, id, data) => {
  try {
    const queue = getOfflineQueue();
    let serializableData = data;
    if (data && typeof data === 'object' && '_serverUpdatedAt' in data) {
      serializableData = { ...data };
      delete serializableData._serverUpdatedAt;
    }
    const op = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      type, // 'save', 'delete', 'decrement_stock'
      collectionName,
      docId: String(id),
      data: serializableData
    };
    queue.push(op);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    notifySyncStatus(queue.length);
    return op;
  } catch (e) {
    console.warn('Erro ao enfileirar operação offline:', e);
  }
};

export const clearOfflineQueue = () => {
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    notifySyncStatus(0);
  } catch {}
};

export const notifySyncStatus = (pendingCount) => {
  if (typeof window !== 'undefined') {
    const isOnline = typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
    window.dispatchEvent(new CustomEvent('yasmin-sync-status', {
      detail: { pendingCount, isOnline }
    }));
  }
};

/**
 * Utilitário universal de timeout para promessas Firestore
 */
export const withTimeout = (promise, ms = 3500, errorMsg = 'Timeout de operação') => {
  if (!promise || typeof promise.then !== 'function') {
    return Promise.resolve(promise);
  }
  let timer;
  // Previne UnhandledPromiseRejection caso a promessa original falhe após o timeout
  if (typeof promise.catch === 'function') {
    promise.catch(() => {});
  }
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(errorMsg)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
};

// Mutex de concorrência para garantir que apenas uma rotina de sincronização execute por vez
export let isSyncingQueue = false;
export const getIsSyncingQueue = () => isSyncingQueue;

export const processOfflineQueue = async (options = {}) => {
  if (!db || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 0;

  const executeDrain = async () => {
    isSyncingQueue = true;
    try {
      const rawQueue = getOfflineQueue();
      const queue = rawQueue.filter(item => Boolean(item && item.id));
      if (queue.length === 0) {
        if (rawQueue.length > 0) {
          clearOfflineQueue();
        }
        notifySyncStatus(0);
        return 0;
      }

      const timeoutMs = options?.timeoutMs || 3500;
      const remaining = [];
      let processed = 0;

      for (const op of queue) {
        try {
          if (typeof options?.executor === 'function') {
            await withTimeout(
              options.executor(op),
              timeoutMs,
              `Timeout ao processar ${op.collectionName}/${op.docId}`
            );
            processed++;
          } else if (op.type === 'save') {
            const docRef = doc(db, op.collectionName, op.docId);
            const queueNowMs = computeMonotonicTimestamp(Date.now(), knownCloudManifestState[op.collectionName]);
            const queueNowIso = new Date(queueNowMs).toISOString();
            const rawQueueData = op.collectionName === 'CLIENTES_CADASTRADOS'
              ? stripEphemeralClientFields(op.data || {})
              : { ...(op.data || {}) };
            const savePayload = {
              ...rawQueueData,
              createdAt: rawQueueData.createdAt || rawQueueData.updatedAt || queueNowIso,
              _updatedAtMs: queueNowMs,
              _serverUpdatedAt: serverTimestamp(),
              updatedAt: queueNowIso
            };
            await withTimeout(
              setDoc(docRef, savePayload, { merge: true }),
              timeoutMs,
              `Timeout ao salvar ${op.collectionName}/${op.docId}`
            );
            touchCollectionManifest(op.collectionName);
            processed++;
          } else if (op.type === 'delete') {
            const docRef = doc(db, op.collectionName, op.docId);
            await withTimeout(
              deleteDoc(docRef),
              timeoutMs,
              `Timeout ao excluir ${op.collectionName}/${op.docId}`
            );
            touchCollectionManifest(op.collectionName, { deletedDocId: op.docId });
            processed++;
          } else if (op.type === 'decrement_stock') {
            const docRef = doc(db, op.collectionName, op.docId);
            await withTimeout(
              updateDoc(docRef, {
                ESTOQUE: increment(-op.data.quantity),
                updatedAt: new Date().toISOString(),
                _updatedAtMs: Date.now()
              }),
              timeoutMs,
              `Timeout ao atualizar estoque ${op.collectionName}/${op.docId}`
            );
            touchCollectionManifest(op.collectionName);
            processed++;
          } else if (op.type === 'increment_stock') {
            const docRef = doc(db, op.collectionName, op.docId);
            await withTimeout(
              updateDoc(docRef, {
                ESTOQUE: increment(op.data.quantity),
                updatedAt: new Date().toISOString(),
                _updatedAtMs: Date.now()
              }),
              timeoutMs,
              `Timeout ao incrementar estoque ${op.collectionName}/${op.docId}`
            );
            touchCollectionManifest(op.collectionName);
            processed++;
          } else {
            console.warn(`[Sync Offline] Tipo de operação não reconhecido descartado com segurança:`, op.type);
          }
        } catch (err) {
          console.warn(`[Sync Offline] Falha ao sincronizar item pendente ${op.collectionName}/${op.docId}:`, err?.message || err);
          const retryCount = (op.retryCount || 0) + 1;
          if (retryCount >= 3) {
            console.error(`[Sync Offline] Limite de 3 tentativas atingido para ${op.collectionName}/${op.docId}. Movendo para ${DEAD_LETTER_QUEUE_KEY}.`);
            try {
              const dlRaw = localStorage.getItem(DEAD_LETTER_QUEUE_KEY);
              const dlList = dlRaw ? JSON.parse(dlRaw) : [];
              dlList.push({
                ...op,
                retryCount,
                failedAt: new Date().toISOString(),
                error: err?.message || String(err)
              });
              localStorage.setItem(DEAD_LETTER_QUEUE_KEY, JSON.stringify(dlList));
            } catch (dlErr) {
              console.warn('Erro ao salvar item na fila morta:', dlErr);
            }
          } else {
            remaining.push({
              ...op,
              retryCount
            });
          }
        }
      }

      // Preserva quaisquer operações adicionadas concorrentemente à fila enquanto a sincronização ocorria
      const currentQueue = getOfflineQueue();
      const processedIds = new Set(queue.map(q => q.id).filter(Boolean));
      const concurrentlyAdded = currentQueue.filter(item => item?.id && !processedIds.has(item.id));
      const finalQueue = [...remaining.filter(item => Boolean(item && item.id)), ...concurrentlyAdded];

      try {
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(finalQueue));
      } catch (storageErr) {
        console.warn('Erro ao atualizar fila offline no localStorage, liberando snapshot para garantir espaço:', storageErr);
        try {
          localStorage.removeItem(OFFLINE_BACKUP_KEY);
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(finalQueue));
        } catch (retryErr) {
          console.error('Falha crítica ao persistir fila offline após limpeza de snapshot:', retryErr);
        }
      }
      notifySyncStatus(finalQueue.length);

      if (processed > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('yasmin-sync-finished', {
          detail: { processedCount: processed, remainingCount: finalQueue.length }
        }));
      }

      return processed;
    } finally {
      isSyncingQueue = false;
    }
  };

  // 🛡️ Web Locks API Mutex Multi-Aba: Garante que apenas 1 aba processe a fila por vez no navegador
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    try {
      return await navigator.locks.request('yasmin_offline_sync_lock', { ifAvailable: true }, async (lock) => {
        if (!lock) return 0;
        return await executeDrain();
      });
    } catch (lockErr) {
      console.warn('[Sync Offline] Falha ao solicitar Web Lock, usando fallback local:', lockErr);
      if (isSyncingQueue) return 0;
      return await executeDrain();
    }
  }

  // Fallback para ambientes sem Web Locks (Node.js, navegadores legados)
  if (isSyncingQueue) return 0;
  return await executeDrain();
};

export const saveOfflineSnapshot = (dataObj) => {
  if (!dataObj || typeof dataObj !== 'object') return;
  // Salva no IndexedDB de alta capacidade de forma assíncrona (100% dos dados completos, sem cortes)
  saveMasterCache(dataObj).catch(() => {});

  try {
    // Para o localStorage (backup secundário de emergência de 5MB):
    // Tenta salvar intacto sem jamais truncar o catálogo de armações, lentes ou produtos
    const serialized = JSON.stringify(dataObj);
    if (serialized.length < 2000000) {
      localStorage.setItem(OFFLINE_BACKUP_KEY, serialized);
    } else {
      // Se exceder a cota de 2MB do localStorage, remove o backup compactado para não poluir
      // nem truncar o estado da aplicação. O IndexedDB mantém 100% dos registros.
      localStorage.removeItem(OFFLINE_BACKUP_KEY);
    }
  } catch (e) {
    try {
      localStorage.removeItem(OFFLINE_BACKUP_KEY);
    } catch {}
  }
};

export const loadOfflineSnapshot = () => {
  try {
    const raw = localStorage.getItem(OFFLINE_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Se o backup salvo anteriormente estiver com a armação truncada em 100 itens (bug anterior),
    // purga a chave para obrigar o carregamento dos dados completos
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed['CAD_ARMACOES']) && parsed['CAD_ARMACOES'].length === 100) {
        localStorage.removeItem(OFFLINE_BACKUP_KEY);
        return null;
      }
    }
    return parsed;
  } catch (e) {
    return null;
  }
};

// Auto-processa quando o navegador detecta retorno de conexão
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    processOfflineQueue();
  });
}

/**
 * Salva ou atualiza um documento no Firestore (com suporte offline automático e timeout seguro)
 */
export const saveDocument = async (collectionName, dataObj, customId = null, options = {}) => {
  if (!dataObj) return options?.returnStatus ? { ok: false, synced: false, queued: false, error: 'Dados vazios' } : undefined;
  const id = String(customId || dataObj.id || dataObj['_id'] || (Date.now().toString() + Math.random().toString(36).substring(2, 9)));
  
  const nowMs = computeMonotonicTimestamp(Date.now(), knownCloudManifestState[collectionName]);
  const nowIso = new Date(nowMs).toISOString();
  const baseData = collectionName === 'CLIENTES_CADASTRADOS'
    ? stripEphemeralClientFields(dataObj)
    : { ...dataObj };
  const cleanData = {
    ...baseData,
    id,
    createdAt: baseData.createdAt || baseData.updatedAt || nowIso,
    updatedAt: nowIso,
    _updatedAtMs: nowMs,
    _serverUpdatedAt: serverTimestamp()
  };
  delete cleanData._id;
  Object.keys(cleanData).forEach(key => {
    if (cleanData[key] === undefined) cleanData[key] = null;
  });

  // 🛡️ Proteção contra o limite rígido de 1 MB por documento do Firestore (evita falha silenciosa com fotos/PDFs)
  const docBytes = estimateFirestoreDocBytes(cleanData);
  if (docBytes > FIRESTORE_SAFE_DOC_BYTES) {
    const sizeKb = Math.round(docBytes / 1024);
    const sizeErr = new Error(
      `O registro excedeu o limite seguro do banco de dados (${sizeKb} KB / máx. 950 KB). Reduza ou remova anexos muito pesados e tente salvar novamente.`
    );
    sizeErr.code = 'payload-too-large';
    if (options?.returnStatus) {
      return { ok: false, id, synced: false, queued: false, error: sizeErr.message, code: 'payload-too-large' };
    }
    throw sizeErr;
  }

  // 🛡️ Atualiza imediatamente o estado em memória do Delta Sync desta aba para que edições locais nunca sejam revertidas
  patchLocalSyncedCollection(collectionName, 'save', cleanData);

  const writeTimeoutMs = docBytes > 120 * 1024 ? 10000 : 8000;

  if (db && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const docRef = doc(db, collectionName, id);
      await withTimeout(setDoc(docRef, cleanData, { merge: true }), writeTimeoutMs, 'Timeout de escrita Firestore');
      touchCollectionManifest(collectionName);
      return options?.returnStatus ? { ok: true, id, synced: true, queued: false } : id;
    } catch (err) {
      const errMsg = String(err?.message || err || '');
      const isPayloadLimit = err?.code === 'invalid-argument' && /exceeds the maximum allowed size|maximum size/i.test(errMsg);
      if (isPayloadLimit) {
        const msg = 'O registro ultrapassou o limite de 1 MB do Firestore por causa dos anexos. Remova ou substitua por fotos menores e tente novamente.';
        if (options?.returnStatus) {
          return { ok: false, id, synced: false, queued: false, error: msg, code: 'payload-too-large' };
        }
        throw new Error(msg);
      }
      console.warn(`[Modo Offline] Documento ${collectionName}/${id} salvo no cache local e enfileirado:`, err);
      enqueueOfflineOp('save', collectionName, id, cleanData);
      return options?.returnStatus ? { ok: true, id, synced: false, queued: true, error: errMsg } : id;
    }
  } else {
    enqueueOfflineOp('save', collectionName, id, cleanData);
    return options?.returnStatus ? { ok: true, id, synced: false, queued: true } : id;
  }
};

/**
 * Salva múltiplos documentos em lote no Firestore usando writeBatch
 * Caso offline ou com falha, enfileira os itens na fila offline.
 * @param {Array<{collectionName: string, dataObj: object, customId?: string}>} items
 */
export const saveBatch = async (items = []) => {
  if (!Array.isArray(items) || items.length === 0) return [];

  const batchNowMs = computeMonotonicTimestamp(Date.now(), knownCloudManifestState._lastUpdated);
  const batchNowIso = new Date(batchNowMs).toISOString();
  const preparedItems = items.map(item => {
    const { collectionName, dataObj, customId } = item;
    const id = String(customId || dataObj?.id || dataObj?.['_id'] || (Date.now().toString() + Math.random().toString(36).substring(2, 9)));
    const baseData = collectionName === 'CLIENTES_CADASTRADOS'
      ? stripEphemeralClientFields(dataObj || {})
      : { ...(dataObj || {}) };
    const cleanData = {
      ...baseData,
      id,
      createdAt: baseData.createdAt || baseData.updatedAt || batchNowIso,
      updatedAt: batchNowIso,
      _updatedAtMs: batchNowMs,
      _serverUpdatedAt: serverTimestamp()
    };
    delete cleanData._id;
    Object.keys(cleanData).forEach(key => {
      if (cleanData[key] === undefined) cleanData[key] = null;
    });
    return { collectionName, id, cleanData };
  });

  // 🛡️ Atualiza imediatamente o estado em memória do Delta Sync desta aba para todos os itens do lote
  preparedItems.forEach(({ collectionName, cleanData }) => {
    patchLocalSyncedCollection(collectionName, 'save', cleanData);
  });

  if (db && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const BATCH_SIZE = 450;
      for (let i = 0; i < preparedItems.length; i += BATCH_SIZE) {
        const chunk = preparedItems.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach(({ collectionName, id, cleanData }) => {
          const docRef = doc(db, collectionName, id);
          batch.set(docRef, cleanData, { merge: true });
        });
        await withTimeout(batch.commit(), 5000, 'Timeout ao executar batch no Firestore');
      }
      const cols = new Set(preparedItems.map(p => p.collectionName));
      cols.forEach(c => touchCollectionManifest(c));
      return preparedItems.map(p => p.id);
    } catch (err) {
      console.warn(`[Batch Firestore] Falha ao gravar em lote, enfileirando offline:`, err);
      preparedItems.forEach(({ collectionName, id, cleanData }) => {
        enqueueOfflineOp('save', collectionName, id, cleanData);
      });
      return preparedItems.map(p => p.id);
    }
  } else {
    preparedItems.forEach(({ collectionName, id, cleanData }) => {
      enqueueOfflineOp('save', collectionName, id, cleanData);
    });
    return preparedItems.map(p => p.id);
  }
};

/**
 * Exclui um documento do Firestore (com suporte offline automático e timeout seguro)
 */
export const deleteDocument = async (collectionName, id) => {
  if (!id) return;
  const docId = String(id);
  patchLocalSyncedCollection(collectionName, 'delete', docId);
  if (db && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const docRef = doc(db, collectionName, docId);
      await withTimeout(deleteDoc(docRef), 3000, 'Timeout de exclusão Firestore');
      touchCollectionManifest(collectionName, { deletedDocId: docId });
    } catch (err) {
      console.warn(`[Modo Offline] Exclusão de ${collectionName}/${docId} registrada na fila offline:`, err);
      enqueueOfflineOp('delete', collectionName, docId, null);
    }
  } else {
    enqueueOfflineOp('delete', collectionName, docId, null);
  }
};

/**
 * Busca documento específico de um usuário pelo login de forma segura (sem vazar a coleção inteira)
 */
export const fetchUserDocument = async (username) => {
  if (!db || !username) return null;
  try {
    const cleanUser = String(username).toLowerCase().trim();
    const docRef = doc(db, 'USUARIOS', cleanUser);
    
    // Proteção com timeout de 3.5 segundos para garantir que o login não trave caso a rede esteja lenta
    const docSnap = await withTimeout(getDoc(docRef), 3500, 'Timeout ao buscar usuário').catch(() => null);
    
    if (docSnap && typeof docSnap.exists === 'function' && docSnap.exists()) {
      return { id: docSnap.id, ...docSnap.data() };
    }
    return null;
  } catch (err) {
    console.warn('Aviso ao buscar usuário para autenticação:', err);
    return null;
  }
};

/**
 * Salva e sincroniza a senha criptografada de um usuário diretamente no Firestore (banco de dados em nuvem)
 * e no armazenamento local (localStorage/cache).
 */
export const syncUserPasswordToFirestore = async (username, newHashedPassword, additionalUserData = {}) => {
  if (!username || !newHashedPassword) {
    throw new Error('Nome de usuário e hash de senha são obrigatórios.');
  }

  const cleanUser = String(username).toLowerCase().trim();
  const nowIso = new Date().toISOString();
  const effectiveCity = additionalUserData.city || additionalUserData.assignedStore || '';

  const userDoc = {
    ...additionalUserData,
    id: cleanUser,
    username: cleanUser,
    password: newHashedPassword,
    role: additionalUserData.role || 'vendedor',
    city: effectiveCity,
    assignedStore: effectiveCity,
    authorized: additionalUserData.authorized !== false,
    updatedAt: nowIso,
    _updatedAtMs: Date.now()
  };

  let savedInCloud = false;

  // 1. Salva diretamente no Firestore (coleção USUARIOS com ID = cleanUser) com timeout e fallback offline
  if (db && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const docRef = doc(db, 'USUARIOS', cleanUser);
      await withTimeout(setDoc(docRef, userDoc, { merge: true }), 3500, 'Timeout ao sincronizar credenciais');
      touchCollectionManifest('USUARIOS');
      savedInCloud = true;
      console.log(`[Firestore] ✅ Senha do usuário "${cleanUser}" gravada com sucesso no Firestore!`);
    } catch (err) {
      console.warn(`[Firestore Offline] Erro ao gravar diretamente no Firestore, adicionando à fila offline:`, err);
      enqueueOfflineOp('save', 'USUARIOS', cleanUser, userDoc);
    }
  } else {
    enqueueOfflineOp('save', 'USUARIOS', cleanUser, userDoc);
  }

  // 2. Se existia documento com outro ID para o mesmo usuário no Firestore, limpa a duplicata antiga
  if (additionalUserData.id && String(additionalUserData.id).toLowerCase().trim() !== cleanUser) {
    const oldId = String(additionalUserData.id);
    if (db) {
      try {
        await withTimeout(deleteDoc(doc(db, 'USUARIOS', oldId)), 3500, 'Timeout ao sincronizar credenciais');
      } catch (e) {
        console.warn(`[Firestore Offline] Erro/timeout ao deletar credencial antiga "${oldId}", enfileirando offline:`, e);
        enqueueOfflineOp('delete', 'USUARIOS', oldId);
      }
    } else {
      enqueueOfflineOp('delete', 'USUARIOS', oldId);
    }
  }

  // 3. Atualiza cache local no localStorage
  try {
    const localUsers = JSON.parse(localStorage.getItem('users') || '[]');
    let found = false;
    const updatedLocal = localUsers.map(u => {
      if (u.username && String(u.username).toLowerCase().trim() === cleanUser) {
        found = true;
        return { ...u, ...userDoc };
      }
      return u;
    });
    if (!found) {
      updatedLocal.push(userDoc);
    }
    localStorage.setItem('users', JSON.stringify(updatedLocal));
  } catch (e) {
    console.warn('Aviso ao sincronizar localStorage:', e);
  }

  return { success: true, savedInCloud, userDoc };
};

/**
 * Compara profundamente duas listas de usuários para evitar re-renderizações e I/O desnecessários no localStorage.
 */
export const areUserListsEqual = (prevUsers, nextUsers) => {
  if (prevUsers === nextUsers) return true;
  if (!Array.isArray(prevUsers) || !Array.isArray(nextUsers)) return false;
  if (prevUsers.length !== nextUsers.length) return false;

  const sortFn = (a, b) => String(a?.username || '').localeCompare(String(b?.username || ''));
  const listA = [...prevUsers].sort(sortFn);
  const listB = [...nextUsers].sort(sortFn);

  const normalizeRole = (r) => {
    const s = String(r || 'vendedor').toLowerCase().trim();
    return (s === 'admin' || s === 'administrativo') ? 'administrativo' : s;
  };

  for (let i = 0; i < listA.length; i++) {
    const a = listA[i] || {};
    const b = listB[i] || {};

    const uA = String(a.username || '').toLowerCase().trim();
    const uB = String(b.username || '').toLowerCase().trim();
    if (uA !== uB) return false;
    if (String(a.password || '') !== String(b.password || '')) return false;
    if (normalizeRole(a.role) !== normalizeRole(b.role)) return false;
    const cityA = String(a.city || a.assignedStore || '').trim();
    const cityB = String(b.city || b.assignedStore || '').trim();
    if (cityA !== cityB) return false;
    if (Boolean(a.authorized) !== Boolean(b.authorized)) return false;
    if (String(a.updatedAt || '') !== String(b.updatedAt || '')) return false;
  }
  return true;
};

/**
 * Reconcilia usuários remotos com o estado local e a fila offline, garantindo:
 * 1. Não ressurreição de usuários deletados no Firestore.
 * 2. Preservação permanente da conta master 'wmusete'.
 * 3. Incorporação de operações pendentes na fila offline (type === 'save' e 'delete').
 * 4. Preservação de alterações locais com updatedAt mais recente.
 * 5. Não apagamento de hash de senhas existentes caso documento remoto venha sem senha.
 * 6. Sincronização unificada de city e assignedStore.
 */
export const reconcileUsers = (remoteUsers = [], prevUsers = [], offlineQueue = []) => {
  const userMap = new Map();

  const normalizeRole = (r) => {
    const s = String(r || 'vendedor').toLowerCase().trim();
    return (s === 'admin' || s === 'administrativo') ? 'administrativo' : s;
  };

  // 1. Popula com os usuários remotos oficiais
  (remoteUsers || []).forEach(r => {
    if (!r || !r.username) return;
    const key = String(r.username).toLowerCase().trim();
    const existingLocal = (prevUsers || []).find(u => u?.username && String(u.username).toLowerCase().trim() === key);
    if (existingLocal) {
      const remoteTime = r.updatedAt ? new Date(r.updatedAt).getTime() : 0;
      const localTime = existingLocal.updatedAt ? new Date(existingLocal.updatedAt).getTime() : 0;
      let mergedUser;
      if (localTime > remoteTime) {
        mergedUser = { ...r, ...existingLocal, id: key, username: key };
      } else {
        mergedUser = { ...existingLocal, ...r, id: key, username: key };
      }
      // Proteção de integridade: nunca perde o hash de senha se o snapshot remoto veio sem ele
      if (!mergedUser.password && existingLocal.password) {
        mergedUser.password = existingLocal.password;
      }
      // Proteção de integridade: unifica city e assignedStore
      const city = mergedUser.city || mergedUser.assignedStore || existingLocal.city || existingLocal.assignedStore || '';
      mergedUser.city = city;
      mergedUser.assignedStore = city;
      mergedUser.role = normalizeRole(mergedUser.role);
      userMap.set(key, mergedUser);
    } else {
      const city = r.city || r.assignedStore || '';
      userMap.set(key, { ...r, id: key, username: key, city, assignedStore: city, role: normalizeRole(r.role) });
    }
  });

  // 2. Garante a conta master permanente 'wmusete' (se ausente nos remotos)
  const masterKey = 'wmusete';
  if (!userMap.has(masterKey)) {
    const localMaster = (prevUsers || []).find(u => u?.username && String(u.username).toLowerCase().trim() === masterKey);
    if (localMaster) {
      userMap.set(masterKey, { ...localMaster, id: masterKey, username: masterKey, role: 'administrativo' });
    } else {
      userMap.set(masterKey, {
        id: masterKey,
        username: masterKey,
        role: 'administrativo',
        authorized: true,
        updatedAt: new Date().toISOString()
      });
    }
  }

  // 3. Mescla operações pendentes da fila offline
  (offlineQueue || []).forEach(op => {
    if (!op) return;
    const col = op.collectionName || op.collection;
    if (col !== 'USUARIOS') return;
    if (op.type === 'save' && op.data) {
      const username = op.data.username || op.docId || op.id;
      if (username) {
        const key = String(username).toLowerCase().trim();
        const existing = userMap.get(key);
        const city = op.data.city || op.data.assignedStore || existing?.city || '';
        userMap.set(key, { ...(existing || {}), ...op.data, id: key, username: key, city, assignedStore: city, role: normalizeRole(op.data.role || existing?.role) });
      }
    } else if (op.type === 'delete') {
      const targetId = op.docId || op.id;
      if (targetId) {
        const key = String(targetId).toLowerCase().trim();
        if (key !== masterKey) {
          userMap.delete(key);
        }
      }
    }
  });

  return Array.from(userMap.values());
};

// ══════════════════════════════════════════════════════════════════
// 1. TRANSAÇÕES ATÔMICAS DE ESTOQUE (CONCORRÊNCIA MULTILOJA)
// ══════════════════════════════════════════════════════════════════

/**
 * Baixa atômica de estoque no Firestore utilizando runTransaction
 * Evita concorrência e venda duplicada do mesmo produto por duas lojas/abas.
 */
export const decrementStockAtomically = async (collectionName, docId, quantity = 1, itemMeta = null) => {
  if (!db || !docId) {
    return { success: false, reason: 'db_or_id_missing' };
  }

  const id = String(docId);
  const docRef = doc(db, collectionName, id);
  const qtyToSubtract = Math.max(1, parseInt(quantity, 10) || 1);

  // 🛡️ LENTES NO ERP (Suporte Híbrido sem leituras remotas desnecessárias):
  // Verifica primeiro em memória (itemMeta) e no cache IndexedDB antes de consultar o Firestore (0 leituras para lentes digitais!).
  if (collectionName === 'CAD_LENTES') {
    const checkIsInfiniteLens = (d) => {
      if (!d || typeof d !== 'object') return true;
      const tipo = String(d.TIPO_LENTE || d.tipo_lente || d.FORMATO || d.formato || '').trim().toLowerCase();
      const isFisica = tipo.includes('físic') || tipo.includes('fisic');
      if (!isFisica) return true;
      const st = d.ESTOQUE !== undefined ? d.ESTOQUE : (d['EM ESTOQUE'] !== undefined ? d['EM ESTOQUE'] : d.estoque);
      return st === 'infinito' || st === 'Infinito' || st === 999999 || st === '999999' || st === '♾️' || String(st || '').toLowerCase().includes('infinito');
    };

    if (itemMeta && checkIsInfiniteLens(itemMeta)) {
      return { success: true, infiniteStock: true, previousStock: 'infinito', newStock: 'infinito' };
    }

    try {
      const cachedLenses = await loadCollectionFromIndexedDb('CAD_LENTES');
      const localMatch = Array.isArray(cachedLenses)
        ? cachedLenses.find(l => l && String(l.id || l._id) === id)
        : null;
      if (localMatch) {
        if (checkIsInfiniteLens(localMatch)) {
          return { success: true, infiniteStock: true, previousStock: 'infinito', newStock: 'infinito' };
        }
      } else if (!itemMeta) {
        // Sem metadados locais e sem flag de física: só consulta remoto se não estiver em modo economia
        if (isReadCircuitBreakerOpen()) {
          return { success: true, infiniteStock: true, previousStock: 'infinito', newStock: 'infinito' };
        }
        const snap = await withTimeout(getDoc(docRef), 2500, 'Timeout ao verificar lente');
        if (!snap.exists() || checkIsInfiniteLens(snap.data())) {
          return { success: true, infiniteStock: true, previousStock: 'infinito', newStock: 'infinito' };
        }
      }
    } catch {
      return { success: true, infiniteStock: true, previousStock: 'infinito', newStock: 'infinito' };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    console.warn(`[Modo Offline] Navegador offline detectado, enfileirando decremento direto de ${collectionName}/${id}`);
    enqueueOfflineOp('decrement_stock', collectionName, id, { quantity: qtyToSubtract });
    return { success: true, offlineQueue: true };
  }

  try {
    const txPromise = runTransaction(db, async (transaction) => {
      const docSnap = await transaction.get(docRef);
      if (!docSnap.exists()) {
        throw new Error(`Doc ${id} não existe no Firestore`);
      }

      const data = docSnap.data();
      const currentStock = parseInt(
        data.ESTOQUE !== undefined ? data.ESTOQUE : (data['EM ESTOQUE'] !== undefined ? data['EM ESTOQUE'] : (data.estoque || 0)),
        10
      ) || 0;

      if (currentStock < qtyToSubtract) {
        // 👓 Armações podem ser lançadas/vendidas mesmo sem estoque (encomenda / reposição), independente de admin ou vendedor
        if (collectionName === 'CAD_ARMACOES') {
          const newStock = 0;
          const updateData = {
            ESTOQUE: newStock,
            updatedAt: new Date().toISOString(),
            _updatedAtMs: Date.now()
          };
          if (data['EM ESTOQUE'] !== undefined) updateData['EM ESTOQUE'] = newStock;
          if (data['estoque'] !== undefined) updateData['estoque'] = newStock;
          transaction.update(docRef, updateData);
          return { success: true, allowedZeroStock: true, previousStock: currentStock, newStock: 0 };
        }

        // 👓 Lentes Físicas também podem ser concluídas com ajuste a zero
        if (collectionName === 'CAD_LENTES') {
          const newStock = 0;
          const updateData = {
            ESTOQUE: newStock,
            updatedAt: new Date().toISOString(),
            _updatedAtMs: Date.now()
          };
          if (data['EM ESTOQUE'] !== undefined) updateData['EM ESTOQUE'] = newStock;
          if (data['estoque'] !== undefined) updateData['estoque'] = newStock;
          transaction.update(docRef, updateData);
          return { success: true, allowedZeroStock: true, previousStock: currentStock, newStock: 0 };
        }

        const err = new Error(`Estoque insuficiente: atual (${currentStock}) menor que o solicitado (${qtyToSubtract})`);
        err.code = 'INSUFFICIENT_STOCK';
        err.currentStock = currentStock;
        throw err;
      }

      const newStock = Math.max(0, currentStock - qtyToSubtract);

      const updateData = {
        ESTOQUE: newStock,
        updatedAt: new Date().toISOString(),
        _updatedAtMs: Date.now()
      };

      if (data['EM ESTOQUE'] !== undefined) {
        updateData['EM ESTOQUE'] = newStock;
      }
      if (data['estoque'] !== undefined) {
        updateData['estoque'] = newStock;
      }

      transaction.update(docRef, updateData);
      return { success: true, previousStock: currentStock, newStock };
    });

    const transactionResult = await withTimeout(txPromise, 2500, 'Timeout de transação atômica Firestore');
    touchCollectionManifest(collectionName);
    return transactionResult;
  } catch (err) {
    if (err.code === 'INSUFFICIENT_STOCK') {
      console.warn(`Estoque insuficiente para ${collectionName}/${id}:`, err.message);
      return { success: false, reason: 'insufficient_stock', currentStock: err.currentStock, error: err };
    }

    console.warn(`Transação atômica falhou para ${collectionName}/${id}, aplicando fallback com increment():`, err);
    try {
      await withTimeout(
        updateDoc(docRef, {
          ESTOQUE: increment(-qtyToSubtract),
          updatedAt: new Date().toISOString(),
          _updatedAtMs: Date.now()
        }),
        2500,
        'Timeout no fallback de decremento de estoque Firestore'
      );
      touchCollectionManifest(collectionName);
      return { success: true, fallback: true };
    } catch (fallbackErr) {
      console.warn(`[Modo Offline] Fallback no Firestore falhou para ${collectionName}/${id}, registrando decremento na fila offline:`, fallbackErr);
      enqueueOfflineOp('decrement_stock', collectionName, id, { quantity: qtyToSubtract });
      return { success: true, offlineQueue: true };
    }
  }
};

/**
 * Incremento atômico de estoque no Firestore
 */
export const incrementStockAtomically = async (collectionName, docId, quantity = 1) => {
  if (!db || !docId) return { success: false };
  const id = String(docId);
  const docRef = doc(db, collectionName, id);
  const qtyToAdd = Math.max(1, parseInt(quantity, 10) || 1);

  try {
    const res = await runTransaction(db, async (transaction) => {
      const docSnap = await transaction.get(docRef);
      if (!docSnap.exists()) {
        throw new Error(`Doc ${id} não existe`);
      }
      const data = docSnap.data();
      const currentStock = parseInt(data.ESTOQUE ?? data['EM ESTOQUE'] ?? data.estoque ?? 0, 10);
      const newStock = currentStock + qtyToAdd;

      const updateData = {
        ESTOQUE: newStock,
        updatedAt: new Date().toISOString(),
        _updatedAtMs: Date.now()
      };
      if (data['EM ESTOQUE'] !== undefined) updateData['EM ESTOQUE'] = newStock;
      if (data['estoque'] !== undefined) updateData['estoque'] = newStock;

      transaction.update(docRef, updateData);
      return { success: true, previousStock: currentStock, newStock };
    });
    touchCollectionManifest(collectionName);
    return res;
  } catch (err) {
    try {
      await withTimeout(
        updateDoc(docRef, {
          ESTOQUE: increment(qtyToAdd),
          updatedAt: new Date().toISOString(),
          _updatedAtMs: Date.now()
        }),
        2500,
        'Timeout no fallback de incremento de estoque Firestore'
      );
      touchCollectionManifest(collectionName);
      return { success: true, fallback: true };
    } catch (e) {
      return { success: false, error: e };
    }
  }
};

/**
 * Transferência atômica entre dois itens de estoque (Origem -> Destino)
 */
export const transferStockAtomically = async (collectionName, originDocId, destDocId, quantity = 1) => {
  if (!db || !originDocId) return { success: false };
  const originRef = doc(db, collectionName, String(originDocId));
  const destRef = destDocId ? doc(db, collectionName, String(destDocId)) : null;
  const qty = Math.max(1, parseInt(quantity, 10) || 1);

  try {
    const txPromise = runTransaction(db, async (transaction) => {
      const originSnap = await transaction.get(originRef);
      if (!originSnap.exists()) throw new Error('Origem não encontrada');

      const originData = originSnap.data();
      const origStock = parseInt(originData.ESTOQUE ?? originData['EM ESTOQUE'] ?? originData.estoque ?? 0, 10);
      if (origStock < qty) {
        const err = new Error(`Estoque insuficiente na origem: ${origStock} < ${qty}`);
        err.code = 'INSUFFICIENT_STOCK';
        throw err;
      }
      const newOrigStock = origStock - qty;

      transaction.update(originRef, {
        ESTOQUE: newOrigStock,
        ...(originData['EM ESTOQUE'] !== undefined ? { 'EM ESTOQUE': newOrigStock } : {}),
        ...(originData.estoque !== undefined ? { estoque: newOrigStock } : {}),
        updatedAt: new Date().toISOString(),
        _updatedAtMs: Date.now()
      });

      if (destRef) {
        const destSnap = await transaction.get(destRef);
        if (destSnap.exists()) {
          const destData = destSnap.data();
          const destStock = parseInt(destData.ESTOQUE ?? destData['EM ESTOQUE'] ?? destData.estoque ?? 0, 10);
          const newDestStock = destStock + qty;

          transaction.update(destRef, {
            ESTOQUE: newDestStock,
            ...(destData['EM ESTOQUE'] !== undefined ? { 'EM ESTOQUE': newDestStock } : {}),
            ...(destData.estoque !== undefined ? { estoque: newDestStock } : {}),
            updatedAt: new Date().toISOString(),
            _updatedAtMs: Date.now()
          });
        }
      }
    });
    await withTimeout(txPromise, 3500, 'Timeout de transferência de estoque Firestore');
    touchCollectionManifest(collectionName);
    return { success: true };
  } catch (err) {
    console.error('Erro na transferência atômica:', err);
    return { success: false, error: err };
  }
};

// ══════════════════════════════════════════════════════════════════
// 2. CRIPTOGRAFIA & AUTENTICAÇÃO SEGURA (PBKDF2 / SHA-256 + AUTH)
// ══════════════════════════════════════════════════════════════════

/**
 * Gera hash criptográfico seguro (PBKDF2 / SHA-256 com salt) para a senha
 */
export const hashPassword = async (plainPassword, salt = null) => {
  if (!plainPassword) return '';
  const effectiveSalt = salt || Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map(b => b.toString(16).padStart(2, '0')).join('');

  try {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(plainPassword),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(effectiveSalt),
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      256
    );
    const hashHex = Array.from(new Uint8Array(derivedBits))
      .map(b => b.toString(16).padStart(2, '0')).join('');
    return `pbkdf2:${effectiveSalt}:${hashHex}`;
  } catch (err) {
    // Fallback padrão SHA-256 se PBKDF2 falhar em ambiente limitado
    const enc = new TextEncoder();
    const data = enc.encode(effectiveSalt + plainPassword);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashHex = Array.from(new Uint8Array(hashBuffer))
      .map(b => b.toString(16).padStart(2, '0')).join('');
    return `sha256:${effectiveSalt}:${hashHex}`;
  }
};

/**
 * Verifica se uma senha fornecida corresponde ao hash ou senha armazenada
 */
export const verifyPassword = async (plainPassword, storedPasswordOrHash) => {
  if (!plainPassword || !storedPasswordOrHash) return false;

  const plainStr = String(plainPassword).trim();
  const storedStr = String(storedPasswordOrHash).trim();

  // Se já está no formato seguro PBKDF2
  if (storedStr.startsWith('pbkdf2:')) {
    const parts = storedStr.split(':');
    if (parts.length === 3) {
      const salt = parts[1];
      const computed = await hashPassword(plainStr, salt);
      return computed === storedStr;
    }
  }

  // Se está no formato SHA-256
  if (storedStr.startsWith('sha256:')) {
    const parts = storedStr.split(':');
    if (parts.length === 3) {
      const salt = parts[1];
      const expectedHash = parts[2];
      const enc = new TextEncoder();
      const data = enc.encode(salt + plainStr);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashHex = Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, '0')).join('');
      return hashHex === expectedHash;
    }
  }

  // Compatibilidade com senhas legadas em texto puro (migração transparente)
  return plainStr === storedStr;
};

/**
 * Verifica se a senha já possui formato hash seguro
 */
export const isPasswordHashed = (password) => {
  return typeof password === 'string' && (password.startsWith('pbkdf2:') || password.startsWith('sha256:'));
};

/**
 * Autenticação com Firebase Auth (quando usuário usar email) ou fallback criptográfico
 */
export const loginWithFirebaseAuth = async (email, password) => {
  if (!auth) return { success: false, reason: 'auth_not_configured' };
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    return { success: true, user: userCredential.user };
  } catch (err) {
    return { success: false, error: err };
  }
};

export const registerWithFirebaseAuth = async (email, password) => {
  if (!auth) return { success: false, reason: 'auth_not_configured' };
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    return { success: true, user: userCredential.user };
  } catch (err) {
    return { success: false, error: err };
  }
};

// ══════════════════════════════════════════════════════════════════
// 3. VÍNCULO FINANCEIRO ESTRITO POR ID E CPF ÚNICO (ANTI-HOMÔNIMOS)
// ══════════════════════════════════════════════════════════════════

/**
 * Extrai o ID de cliente de um objeto (seja ele um cadastro de cliente ou um registro com chave estrangeira)
 */
export const extractClientId = (obj) => {
  if (!obj || typeof obj !== 'object') return null;
  // 1. Chave estrangeira explícita apontando para o cliente
  const fk = obj.CLIENTE_ID ?? obj.cliente_id ?? obj.CLIENT_ID ?? obj.clientId ?? obj.client_id;
  if (fk !== undefined && fk !== null && String(fk).trim() !== '') {
    return String(fk).trim();
  }
  // 2. Se for um objeto de cadastro de cliente (possui 'Nome Completo', ou não é transação/movimentação)
  const isTransaction = (
    obj.VALOR !== undefined ||
    obj['VALOR TOTAL'] !== undefined ||
    obj.VALOR_TOTAL !== undefined ||
    obj.VALOR_PARCELA !== undefined ||
    obj.DOCUMENTO !== undefined ||
    obj.FORMA_PAGTO !== undefined ||
    obj.formaPagamento !== undefined ||
    obj.TIPO_TRANSACAO !== undefined ||
    obj.DATA_VENCIMENTO !== undefined ||
    obj['DATA VENCIMENTO'] !== undefined ||
    obj.tipo === 'VENDA' ||
    obj.tipo === 'ABERTURA' ||
    obj.tipo === 'SANGRIA' ||
    obj.tipo === 'SUPRIMENTO' ||
    obj.tipo === 'FECHAMENTO'
  );
  if (!isTransaction) {
    const rawId = obj.id ?? obj._id;
    if (rawId !== undefined && rawId !== null && String(rawId).trim() !== '') {
      return String(rawId).trim();
    }
  }
  return null;
};

/**
 * Extrai o CPF/CNPJ limpo (apenas dígitos)
 */
export const extractCpf = (obj) => {
  if (!obj || typeof obj !== 'object') return '';
  const rawCpf = obj['CPF / CNPJ'] ?? obj['CPF'] ?? obj['CLIENTE_CPF'] ?? obj['cliente_cpf'] ?? obj['cpf'] ?? obj['Responsável CPF'] ?? '';
  return String(rawCpf || '').replace(/\D/g, '');
};

/**
 * Extrai o Nome do cliente
 */
export const extractClientName = (obj) => {
  if (!obj || typeof obj !== 'object') return '';
  const rawName = obj['Nome Completo'] ?? obj['NOME'] ?? obj['CLIENTE'] ?? obj['NOME CLIENTE'] ?? obj['NOME DO CLIENTE'] ?? obj['Cliente'] ?? obj['cliente'] ?? obj['nome'] ?? obj['PAGADOR'] ?? obj['PAGADOR_NOME'] ?? obj['BOLETO_PAGADOR_NOME'] ?? obj['PACIENTE'] ?? obj['RESPONSAVEL_NOME'] ?? obj['RESPONSAVEL'] ?? '';
  return String(rawName || '').trim().toLowerCase();
};

/**
 * 🔤 Normalizador universal de texto para buscas e comparação de nomes:
 * - Remove acentuação e diacríticos
 * - Converte para minúsculas
 * - Colapsa letras duplas consecutivas (ex: "mirella" -> "mirela", "isabella" -> "isabela", "rafaella" -> "rafaela")
 * - Remove espaços excedentes
 */
export const normalizeSearchText = (str) => {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Utilitário de comparação estrita entre cliente e registros financeiros / OS / Boletos
 * Impede que homônimos com o mesmo nome tenham parcelas misturadas, mas é resiliente
 * a variações fonéticas e ortográficas (ex: Mirela vs Mirella).
 */
export const isSameClient = (clientA, clientB) => {
  if (!clientA || !clientB) return false;
  if (typeof clientA !== 'object' || typeof clientB !== 'object') return false;

  const idA = extractClientId(clientA);
  const idB = extractClientId(clientB);

  // 1. Se AMBOS possuem ID de cliente identificado:
  if (idA && idB) {
    return idA.toLowerCase() === idB.toLowerCase();
  }

  // 2. Compara por CPF/CNPJ único (mínimo 7 dígitos)
  const cpfA = extractCpf(clientA);
  const cpfB = extractCpf(clientB);
  if (cpfA.length >= 7 && cpfB.length >= 7) {
    return cpfA === cpfB;
  }

  // 3. Compara por Telefone / WhatsApp limpo (mínimo 8 dígitos) quando disponível
  const telA = String(clientA['WhatsApp'] ?? clientA['TELEFONE'] ?? clientA['TELEFONE CLIENTE'] ?? clientA['Celular'] ?? '').replace(/\D/g, '');
  const telB = String(clientB['WhatsApp'] ?? clientB['TELEFONE'] ?? clientB['TELEFONE CLIENTE'] ?? clientB['Celular'] ?? '').replace(/\D/g, '');
  if (telA.length >= 8 && telB.length >= 8 && telA === telB) {
    return true;
  }

  // 4. Casamento por Nome Normalizado (com colapso de consoantes/vogais duplas e sem acentos)
  const nameA = extractClientName(clientA);
  const nameB = extractClientName(clientB);
  if (nameA && nameB) {
    const normA = normalizeSearchText(nameA);
    const normB = normalizeSearchText(nameB);
    if (normA && normB && (normA === normB || normA.includes(normB) || normB.includes(normA))) {
      return true;
    }
  }

  // 5. Casamento por Ordem de Serviço única compartilhada
  const osA = String(clientA['OS DA VENDA'] ?? clientA['OS'] ?? clientA['numeroOS'] ?? clientA['VENDA_OS'] ?? '').trim().toUpperCase();
  const osB = String(clientB['OS DA VENDA'] ?? clientB['OS'] ?? clientB['numeroOS'] ?? clientB['VENDA_OS'] ?? '').trim().toUpperCase();
  if (osA && osB && osA !== '—' && osB !== '—' && osA === osB) {
    return true;
  }

  return false;
};

/**
 * Identifica se um registro refere-se à cliente Stephanie Museti (ou variações de teste)
 */
export const isStephanieMuseti = (item) => {
  if (!item || typeof item !== 'object') return false;
  const name = String(
    item['Nome Completo'] ?? item['NOME'] ?? item['CLIENTE'] ?? item['NOME CLIENTE'] ?? 
    item['NOME DO CLIENTE'] ?? item['Nome'] ?? item['Cliente'] ?? item.cliente ?? item.nome ??
    item['CLIENTE_NOME'] ?? item['TITULAR'] ?? item['SACADO'] ?? item['PAGADOR'] ?? ''
  ).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

  const isSteph = name.includes('stephanie') || name.includes('stefanie') || name.includes('stephany') || name.includes('stefany');
  const isMuseti = name.includes('museti') || name.includes('musete') || name.includes('musseti') || name.includes('mussette');

  if (isSteph && isMuseti) return true;

  // Verifica também em DOCUMENTO, DESCRICAO, motivo ou detalhes para parcelas, caixa ou OSs avulsas
  const docOrDesc = String(
    item['DOCUMENTO'] ?? item['DESCRICAO'] ?? item['HISTORICO'] ?? item['OBSERVACOES'] ??
    item.motivo ?? item.MOTIVO ?? item.detalhes ?? item.DETALHES ?? ''
  ).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const docSteph = (docOrDesc.includes('stephanie') || docOrDesc.includes('stefanie') || docOrDesc.includes('stephany') || docOrDesc.includes('stefany')) &&
                   (docOrDesc.includes('museti') || docOrDesc.includes('musete') || docOrDesc.includes('musseti') || docOrDesc.includes('mussette'));
  return docSteph;
};

/**
 * Rotina de higienização segura e atômica da cliente Stephanie Museti:
 * 1. Remove quaisquer OS de teste em Registro_Vendas, BD MARKETING e FLUXO_CAIXA
 * 2. Remove duplicatas de parcelas pendentes em CONTAS_RECEBER
 * 3. Zera 'Valor Devido' para '0,00' e define status 'Em dia' em CLIENTES_CADASTRADOS
 */
export const sanitizeStephanieMusetiData = (currentData, getItemKeyFn = null) => {
  if (!currentData || typeof currentData !== 'object') {
    return { nextData: currentData, modified: false, deletedKeys: [], deletedItems: [] };
  }

  let modified = false;
  const nextData = { ...currentData };
  const deletedKeys = [];
  const deletedItems = [];

  // 1. Limpar OS e movimentos de teste em Registro_Vendas, BD MARKETING e FLUXO_CAIXA
  ['Registro_Vendas', 'BD MARKETING', 'FLUXO_CAIXA'].forEach(sheet => {
    if (Array.isArray(nextData[sheet])) {
      const remaining = [];
      nextData[sheet].forEach(row => {
        if (isStephanieMuseti(row)) {
          modified = true;
          const rowId = row.id || row._id;
          if (rowId) deletedItems.push({ sheet, id: rowId, row });
          if (getItemKeyFn) {
            const k = getItemKeyFn(row);
            if (k) deletedKeys.push(k);
          } else if (rowId) {
            deletedKeys.push(`id:${rowId}`);
          }
        } else {
          remaining.push(row);
        }
      });
      if (remaining.length !== nextData[sheet].length) {
        nextData[sheet] = remaining;
      }
    }
  });

  // 2. Limpar duplicatas de parcelas pendentes em CONTAS_RECEBER
  if (Array.isArray(nextData['CONTAS_RECEBER'])) {
    const remaining = [];
    nextData['CONTAS_RECEBER'].forEach(row => {
      if (isStephanieMuseti(row)) {
        modified = true;
        const rowId = row.id || row._id;
        if (rowId) deletedItems.push({ sheet: 'CONTAS_RECEBER', id: rowId, row });
        if (getItemKeyFn) {
          const k = getItemKeyFn(row);
          if (k) deletedKeys.push(k);
        } else if (rowId) {
          deletedKeys.push(`id:${rowId}`);
        }
      } else {
        remaining.push(row);
      }
    });
    if (remaining.length !== nextData['CONTAS_RECEBER'].length) {
      nextData['CONTAS_RECEBER'] = remaining;
    }
  }

  // 3. Zerar 'Valor Devido' para '0,00' e definir status 'Em dia' em CLIENTES_CADASTRADOS
  if (Array.isArray(nextData['CLIENTES_CADASTRADOS'])) {
    let clientsChanged = false;
    const updatedClients = nextData['CLIENTES_CADASTRADOS'].map(client => {
      if (isStephanieMuseti(client)) {
        const currentDevido = String(client['Valor Devido'] || client['VALOR_DEVIDO'] || '0,00').trim();
        const currentStatus = String(client['Status de Pagamento'] || client['STATUS_PAGAMENTO'] || 'Em dia').trim();
        if (currentDevido !== '0,00' || currentStatus !== 'Em dia') {
          clientsChanged = true;
          modified = true;
        }
        return {
          ...client,
          'Valor Devido': '0,00',
          'VALOR_DEVIDO': '0,00',
          'valorDevido': '0,00',
          'SALDO_DEVEDOR': '0,00',
          'Saldo Devedor': '0,00',
          'Status de Pagamento': 'Em dia',
          'STATUS_PAGAMENTO': 'Em dia',
          'statusPagamento': 'Em dia',
          'Status Financeiro': 'Em dia',
          'STATUS_FINANCEIRO': 'Em dia',
          'STATUS': 'Em dia'
        };
      }
      return client;
    });
    if (clientsChanged) {
      nextData['CLIENTES_CADASTRADOS'] = updatedClients;
    }
  }

  return { nextData, modified, deletedKeys, deletedItems };
};
