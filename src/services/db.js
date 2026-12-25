const DB_NAME = 'breadcheck-ledger'
const STORE = 'runs'

export function openLedger() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'runId' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function putRun(run) { const db = await openLedger(); return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(run);tx.oncomplete=()=>resolve(run);tx.onerror=()=>reject(tx.error)}) }
export async function getRuns() { const db = await openLedger(); return new Promise((resolve,reject)=>{const req=db.transaction(STORE).objectStore(STORE).getAll();req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.startTime-a.startTime));req.onerror=()=>reject(req.error)}) }
export async function deleteRun(runId) { const db = await openLedger(); return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(runId);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)}) }
export async function clearRuns() { const db = await openLedger(); return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)}) }
