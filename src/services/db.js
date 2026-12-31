const DB_NAME = 'breadcheck-mvp'
const VERSION = 3

export function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('samples')) { const s = db.createObjectStore('samples', { keyPath: 'id' }); s.createIndex('itemId', 'itemId') }
      if (!db.objectStoreNames.contains('scans')) db.createObjectStore('scans', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' })
      if (!db.objectStoreNames.contains('builderRecords')) db.createObjectStore('builderRecords', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function all(store) { const db = await openDb(); return new Promise((resolve, reject) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) }) }
async function put(store, value) { const db = await openDb(); return new Promise((resolve, reject) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(value); t.oncomplete = () => resolve(value); t.onerror = () => reject(t.error) }) }
async function remove(store, id) { const db = await openDb(); return new Promise((resolve, reject) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = resolve; t.onerror = () => reject(t.error) }) }
export const getItems = () => all('items')
export const saveItem = item => put('items', item)
export const deleteItem = id => remove('items', id)
export const getSamples = () => all('samples')
export const saveSample = sample => put('samples', sample)
export const deleteSample = id => remove('samples', id)
export const getScans = () => all('scans').then(x => x.sort((a, b) => b.createdAt - a.createdAt))
export const saveScan = scan => put('scans', scan)
export const deleteScan = id => remove('scans', id)
export const getBuilderRecords = () => all('builderRecords').then(rows => rows.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)))
export const saveBuilderRecord = record => put('builderRecords', record)
export async function saveBuilderRecords(records) { const db = await openDb(); return new Promise((resolve, reject) => { const tx = db.transaction('builderRecords', 'readwrite'); records.forEach(record => tx.objectStore('builderRecords').put(record)); tx.oncomplete = () => resolve(records); tx.onerror = () => reject(tx.error) }) }
export const deleteBuilderRecord = id => remove('builderRecords', id)
export async function getSetting(key, fallback = null) { const rows = await all('settings'); return rows.find(x => x.key === key)?.value ?? fallback }
export const saveSetting = (key, value) => put('settings', { key, value })
