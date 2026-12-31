import { useEffect, useRef, useState } from 'react'
import { deleteItem, deleteSample, deleteScan, getItems, getSamples, getScans, saveItem, saveSample, saveScan } from './services/db'
import { quoteItem, loadPoeNinjaCategory, loadLeagues, loadWorkerCatalog, POE2_MARKET_CATEGORIES, MARKET_WORKER_URL } from './services/economy'
import { recognizeStash } from './services/scanner'
import DeveloperLibraryWorkshop from './components/DeveloperLibraryWorkshop'
import './styles.css'
import './crop.css'

const uid = () => crypto.randomUUID()
const readFile = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file) })
const blankItem = () => ({ id: uid(), name: '', category: 'Currency', variant: '', marketLink: { provider: 'poe.ninja', type: 'Currency', kind: 'exchange', marketName: '', itemId: '' }, settings: { enabled: true, includeInValuation: true }, createdAt: Date.now(), updatedAt: Date.now() })

export default function App() {
  const devWorkshopEnabled = import.meta.env.DEV && new URLSearchParams(window.location.search).get('dev') === '1'
  const [tab, setTab] = useState(() => devWorkshopEnabled ? 'workshop' : 'scanner'), [items, setItems] = useState([]), [samples, setSamples] = useState([]), [scans, setScans] = useState([]), [prices, setPrices] = useState({ league: 'Conquerors of Wraeclast', items: {}, categories: {}, divineRate: 1, stale: true }), [leagues, setLeagues] = useState([]), [league, setLeague] = useState(() => { try { return localStorage.getItem('breadcheck-selected-league') || 'Conquerors of Wraeclast' } catch { return 'Conquerors of Wraeclast' } }), [marketLoading, setMarketLoading] = useState(false), [marketError, setMarketError] = useState(''), [toast, setToast] = useState('')
  useEffect(() => { Promise.all([getItems(), getSamples(), getScans(), loadLeagues()]).then(([i, s, h, l]) => { setItems(i); setSamples(s); setScans(h); setLeagues(l); if (!league && l[0]?.id) setLeague(l[0].id) }).catch(error => { flash('Browser storage or market service unavailable: ' + (error.message || 'unknown error')) }) }, [])
  useEffect(() => { if (!league) return; let cancelled = false; setMarketLoading(true); setMarketError(''); loadWorkerCatalog(league).then(data => { if (!cancelled) { setPrices(data); try { localStorage.setItem('breadcheck-selected-league', league) } catch {} } }).catch(error => { if (!cancelled) setMarketError(error.message || 'Could not load market data.') }).finally(() => { if (!cancelled) setMarketLoading(false) }); return () => { cancelled = true } }, [league])
  function flash(message) { setToast(message); setTimeout(() => setToast(''), 2600) }
  return <div className="app"><header><div className="brand"><span className="brand-mark">◈</span><div><h1>BREADCHECK</h1><span>POE2 STASH VALUATION</span></div></div><div className="header-controls"><label className="league-control">LEAGUE<select value={league} onChange={e => setLeague(e.target.value)} disabled={!leagues.length || marketLoading}>{leagues.length ? leagues.map(x => <option key={x.id} value={x.id}>{x.name}</option>) : <option value={league}>{league}</option>}</select></label><span className="status"><i/> {marketLoading ? 'SYNCING MARKET' : marketError ? 'MARKET ERROR' : prices.stale ? 'STALE MARKET' : 'LIVE MARKET'}</span></div></header><nav>{[['scanner','Scanner'],['library','Library'],['prices','Prices'],['history','History'],...(devWorkshopEnabled ? [['workshop','Library Workshop']] : [])].map(([id, label]) => <button className={tab === id ? 'nav-active' : ''} onClick={() => setTab(id)} key={id}>{label}</button>)}</nav><main>{marketError && <div className="market-global-error">Market data unavailable: {marketError}</div>}{tab === 'workshop' && devWorkshopEnabled && <DeveloperLibraryWorkshop league={league} />}{tab === 'scanner' && <Scanner items={items} samples={samples} prices={prices} onSaved={scan => { setScans([scan, ...scans]); flash('Scan saved to history.') }} />}{tab === 'library' && <Library items={items} samples={samples} prices={prices} setItems={setItems} setSamples={setSamples} flash={flash} />}{tab === 'prices' && <Prices items={items} prices={prices} setItems={setItems} refresh={async () => { try { const next = await loadWorkerCatalog(league); setPrices(next); flash('Live market data refreshed.') } catch (error) { flash(error.message || 'Market refresh failed.') } }} flash={flash} />}{tab === 'history' && <History scans={scans} setScans={setScans} flash={flash} />}</main>{toast && <div className="toast">{toast}</div>}<footer>INDEXEDDB · BROWSER LOCAL · NO PAID BACKEND</footer></div>
}

function Scanner({ items, samples = [], prices, onSaved }) {
  const input = useRef(), [image, setImage] = useState(null)
  const [grid, setGrid] = useState(null), [slots, setSlots] = useState([])
  const [notice, setNotice] = useState('Paste or upload a stash screenshot. BreadCheck will locate the stash grid automatically.')
  const [scanning, setScanning] = useState(false)
  async function ingest(file) {
    if (!file?.type.startsWith('image/')) return
    setImage(await readFile(file)); setSlots([]); setGrid(null)
    setNotice('Screenshot loaded. Detect the stash grid and match its occupied cells.')
  }
  useEffect(() => {
    const onPaste = e => {
      const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'))
      if (file) { e.preventDefault(); ingest(file) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])
  async function detect() {
    if (!image || scanning) return
    setScanning(true); setSlots([]); setGrid(null)
    setNotice('Detecting stash grid lines and comparing cell icons with the Library…')
    try {
      const result = await recognizeStash({ image, items, samples })
      setGrid({ ...result.grid, imageWidth: result.imageWidth, imageHeight: result.imageHeight })
      setSlots(result.slots.map(slot => ({ ...slot, guessItemId: slot.itemId, actualItemId: '' })))
      const identified = result.slots.filter(slot => slot.itemId).length
      setNotice(`Auto-grid found (${Math.round(result.grid.confidenceX * 100)}% vertical / ${Math.round(result.grid.confidenceY * 100)}% horizontal line confidence). ${result.slots.length} occupied cells · ${identified} matched · ${result.slots.length - identified} need review.${result.warning ? ` ${result.warning}` : ''}`)
      if (!result.slots.length) setNotice('Grid found, but no occupied cells were detected.')
    } catch (error) {
      setNotice(error.message || 'Grid detection or recognition failed.')
    } finally { setScanning(false) }
  }
  async function copyDebugReport() {
    const report = {
      format: 'breadcheck-recognition-debug-v1',
      createdAt: new Date().toISOString(),
      grid: grid ? { confidenceX: grid.confidenceX, confidenceY: grid.confidenceY } : null,
      cells: slots.map(s => ({
        slot: s.slot,
        guess: s.candidateName || s.matchName || items.find(i => i.id === s.guessItemId)?.name || null,
        guessItemId: s.guessItemId || null,
        acceptedByRecognizer: s.status === 'accepted',
        topScore: s.diagnosticScore ?? null,
        margin: s.candidateMargin ?? null,
        rankedCandidates: (s.topCandidates || []).map(c => ({ name: c.name, score: c.score })),
        actual: s.actualItemId === '__empty__' ? 'NOT_AN_ITEM' : items.find(i => i.id === s.actualItemId)?.name || null,
        quantityEntered: s.qty || null
      }))
    }
    const output = JSON.stringify(report, null, 2)
    try {
      await navigator.clipboard.writeText(output)
      setNotice('Debug report copied. Paste it into the BreadCheck chat.')
    } catch {
      window.prompt('Copy this BreadCheck debug report:', output)
    }
  }
  function save() {
    const detections = slots.map(s => ({ ...s, item: items.find(i => i.id === s.itemId)?.name || 'Unknown item' }))
    const grouped = {}
    detections.forEach(d => {
      if (d.itemId && d.qty !== '') {
        const item = items.find(i => i.id === d.itemId), q = quoteItem(prices, item?.marketLink?.itemId || item?.marketLink?.marketName)
        grouped[d.itemId] ||= { itemId: d.itemId, name: item.name, quantity: 0, unitPrice: q.divineValue, priced: q.priced }
        grouped[d.itemId].quantity += Number(d.qty)
      }
    })
    onSaved({ id: uid(), createdAt: Date.now(), screenshot: image, grid, detections, aggregates: Object.values(grouped), priceSnapshot: prices })
  }
  const gridStyle = grid ? {
    left: `${grid.xLines[0] / grid.imageWidth * 100}%`,
    top: `${grid.yLines[0] / grid.imageHeight * 100}%`,
    width: `${(grid.xLines.at(-1) - grid.xLines[0]) / grid.imageWidth * 100}%`,
    height: `${(grid.yLines.at(-1) - grid.yLines[0]) / grid.imageHeight * 100}%`,
    gridTemplateColumns: 'repeat(12, 1fr)', gridTemplateRows: 'repeat(5, 1fr)'
  } : null
  return <section><div className="eyebrow">/ SCANNER</div><div className="panel"><div className="panel-head"><div><small>PASS 1 · AUTO GRID + ITEM IDENTITY</small><h2>Scan a stash screenshot</h2></div><span className="muted">Grid lines and cell positions are detected from each screenshot</span></div><div className="dropzone" onClick={() => !image && input.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); ingest(e.dataTransfer.files[0]) }}><input ref={input} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={e => ingest(e.target.files[0])} />{image ? <div className="scan-preview"><img src={image} alt="stash screenshot" /><div className="scan-grid-overlay" style={gridStyle}>{grid && Array.from({length:60},(_,i)=><span key={i}/>)}</div></div> : <><strong>Drop or click to upload a stash screenshot</strong><span>PNG, JPG, JPEG, WebP · clipboard paste is supported</span></>}</div><div className="toolbar scan-toolbar"><button className="primary" onClick={detect} disabled={!image || scanning}>{scanning ? 'ANALYSING…' : 'DETECT GRID + ITEMS'}</button><span className="notice-inline">{notice}</span></div>{slots.length > 0 && <div className="review"><div className="review-head">{slots.length} OCCUPIED CELLS · {slots.filter(s => s.itemId).length} IDENTIFIED · QUANTITY OCR NOT YET RUN</div><div className="debug-toolbar"><span>DEBUG LABELS · choose the actual item without changing the original guess.</span><button className="ghost small" onClick={copyDebugReport}>COPY DEBUG REPORT</button></div><table><thead><tr><th>SLOT</th><th>RECOGNIZER GUESS + RANKING</th><th>SCAN OVERRIDE</th><th>ACTUAL ITEM · DEBUG</th><th>QTY</th><th>IDENTITY</th></tr></thead><tbody>{slots.map(s => { const guess = items.find(i => i.id === s.guessItemId); return <tr key={s.id}><td>{s.slot}</td><td><strong>{s.candidateName || s.matchName || guess?.name || 'No guess'}</strong>{s.diagnosticScore > 0 && <small className="match-detail">TOP SCORE: {(s.diagnosticScore * 100).toFixed(0)}% · MARGIN {(s.candidateMargin * 100).toFixed(0)}%</small>}{s.topCandidates?.length > 0 && <small className="match-detail">RANKED: {s.topCandidates.map((c, i) => (i + 1) + '. ' + c.name + ' ' + (c.score * 100).toFixed(0) + '%').join(' · ')}</small>}</td><td><select value={s.itemId} onChange={e => setSlots(slots.map(x => x.id === s.id ? { ...x, itemId: e.target.value } : x))}><option value="">Unknown / select…</option>{items.filter(i => i.settings?.enabled !== false).map(i => <option value={i.id} key={i.id}>{i.name}{i.variant ? ' · ' + i.variant : ''}</option>)}</select></td><td><select className="debug-truth-select" value={s.actualItemId || ''} onChange={e => setSlots(slots.map(x => x.id === s.id ? { ...x, actualItemId: e.target.value } : x))}><option value="">Choose actual item…</option><option value="__empty__">Not an item / false detection</option>{items.filter(i => i.settings?.enabled !== false).map(i => <option value={i.id} key={i.id}>{i.name}{i.variant ? ' · ' + i.variant : ''}</option>)}</select></td><td><input className="cell-input" inputMode="numeric" value={s.qty} placeholder="OCR pending" onChange={e => setSlots(slots.map(x => x.id === s.id ? { ...x, qty: e.target.value.replace(/[^0-9]/g, '') } : x))} /></td><td>{s.itemId ? <span className="review-badge">{s.status === 'accepted' ? 'MATCHED' : 'REVIEW'}</span> : <span className="unknown">UNKNOWN</span>}</td></tr> })}</tbody></table><div className="debug-toolbar"><button className="ghost small" onClick={copyDebugReport}>COPY DEBUG REPORT</button><span>Paste the copied report back into the chat.</span></div><button className="primary" onClick={save}>SAVE SCAN</button></div>}</div></section>
}
function Library({ items, samples, prices, setItems, setSamples, flash }) {
  const [editing, setEditing] = useState(null), [query, setQuery] = useState(''), [category, setCategory] = useState('All'), [cropSource, setCropSource] = useState(null), [marketOptions, setMarketOptions] = useState([]), [marketLoading, setMarketLoading] = useState(false), [marketError, setMarketError] = useState(''), [ninjaSyncing, setNinjaSyncing] = useState(false), cropFile = useRef(), visible = items.filter(i => (!query || i.name.toLowerCase().includes(query.toLowerCase())) && (category === 'All' || i.category === category))
  async function syncNinjaLibrary() {
    if (!prices?.categories || ninjaSyncing) return
    setNinjaSyncing(true)
    try {
      const next = [...items]
      let added = 0, enriched = 0
      for (const [type, categoryData] of Object.entries(prices.categories)) {
        if (type === 'Runes') continue // Runes are intentionally excluded from the initial scanner catalogue.
        const categoryLabel = POE2_MARKET_CATEGORIES.find(x => x.type === type)?.label || type
        for (const market of categoryData.items || []) {
          if (!market.id || !market.name || !market.icon) continue
          const existingIndex = next.findIndex(item =>
            item.ninjaKey === `${type}:${market.id}` ||
            (item.marketLink?.type === type && item.marketLink?.itemId === String(market.id))
          )
          if (existingIndex >= 0) {
            const existing = next[existingIndex]
            if (!existing.ninjaIcon || existing.ninjaIcon !== market.icon) {
              next[existingIndex] = { ...existing, ninjaIcon: market.icon, ninjaKey: `${type}:${market.id}`, ninjaUpdatedAt: Date.now() }
              enriched++
            }
            continue
          }
          const id = `ninja-${type.toLowerCase()}-${String(market.id).replace(/[^a-z0-9-]/gi, '-')}`
          const collision = next.some(item => item.id === id)
          const item = {
            id: collision ? `${id}-${crypto.randomUUID()}` : id,
            name: market.name,
            category: categoryLabel,
            variant: market.variant || '',
            baseType: market.baseType || market.name,
            ninjaIcon: market.icon,
            ninjaKey: `${type}:${market.id}`,
            source: 'poe.ninja',
            romanNumeralGroup: market.variant ? `${type}:${market.baseType || market.name}` : null,
            marketLink: { provider: 'poe.ninja', type, kind: 'exchange', marketName: market.name, itemId: String(market.id), detailsId: market.detailsId || '', baseType: market.baseType || market.name },
            settings: { enabled: true, includeInValuation: true },
            createdAt: Date.now(),
            updatedAt: Date.now()
          }
          next.push(item)
          added++
        }
      }
      for (const item of next) {
        if (item.source === 'poe.ninja' || item.ninjaIcon) await saveItem(item)
      }
      setItems(next)
      flash(`Ninja Library synced: ${added} added, ${enriched} artwork links updated. Your custom samples were preserved.`)
    } catch (error) {
      flash(error.message || 'Ninja Library sync failed.')
    } finally {
      setNinjaSyncing(false)
    }
  }
  async function save() { const next = { ...editing, name: editing.name.trim(), updatedAt: Date.now() }; if (!next.name) return flash('Item name is required.'); await saveItem(next); setItems(x => [...x.filter(i => i.id !== next.id), next]); setEditing(null); setCropSource(null); flash('Canonical item saved.') }
  async function saveCrop(data) { const sample = { id: uid(), itemId: editing.id, ...data, createdAt: Date.now() }; await saveSample(sample); setSamples(x => [...x, sample]); setCropSource(null); flash('Recognition crop saved to this item.') }
  async function remove(id) { await deleteItem(id); for (const s of samples.filter(s => s.itemId === id)) await deleteSample(s.id); setItems(items.filter(i => i.id !== id)); setSamples(samples.filter(s => s.itemId !== id)); if (editing?.id === id) setEditing(null); flash('Item and its recognition samples deleted.') }
  async function removeSample(id) {
    await deleteSample(id)
    setSamples(current => current.filter(sample => sample.id !== id))
    flash('Recognition image deleted.')
  }
  async function removeCustomLibrary() {
    const custom = items.filter(item => item.source !== 'poe.ninja')
    if (!custom.length) return flash('No custom items to remove.')
    if (!window.confirm(`Delete ${custom.length} custom items and all their saved recognition images? PoE Ninja items will be kept.`)) return
    const customIds = new Set(custom.map(item => item.id))
    const customSamples = samples.filter(sample => customIds.has(sample.itemId))
    for (const item of custom) await deleteItem(item.id)
    for (const sample of customSamples) await deleteSample(sample.id)
    setItems(current => current.filter(item => !customIds.has(item.id)))
    setSamples(current => current.filter(sample => !customIds.has(sample.itemId)))
    if (editing && customIds.has(editing.id)) { setEditing(null); setCropSource(null) }
    flash(`Removed ${custom.length} custom items and ${customSamples.length} images. Ninja items kept.`)
  }
  useEffect(() => { const onPaste = async e => { if (!editing) return; const imageFile = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (imageFile) { setCropSource(await readFile(imageFile)); flash('Image pasted. Drag over the item artwork to crop it.') } }; window.addEventListener('paste', onPaste); return () => window.removeEventListener('paste', onPaste) }, [editing])
  useEffect(() => {
    if (!editing) { setMarketOptions([]); setMarketError(''); return }
    let cancelled = false
    setMarketLoading(true); setMarketError('')
    loadPoeNinjaCategory({ league: prices?.league || 'Standard', type: editing.marketLink?.type || 'Currency' })
      .then(options => { if (!cancelled) setMarketOptions(options) })
      .catch(error => { if (!cancelled) { setMarketOptions([]); setMarketError(error.message || 'Could not load PoE Ninja entries.') } })
      .finally(() => { if (!cancelled) setMarketLoading(false) })
    return () => { cancelled = true }
  }, [editing?.marketLink?.type, prices?.league])
  function changeMarketCategory(type) {
    setMarketOptions([]); setMarketError('')
    const selected = POE2_MARKET_CATEGORIES.find(x => x.type === type)
    setEditing({ ...editing, name: '', variant: '', category: selected?.label || '', marketLink: { provider: 'poe.ninja', type, kind: selected?.kind || 'exchange', marketName: '', itemId: '', detailsId: '' } })
  }
  function chooseMarketItem(id) {
    const selected = marketOptions.find(x => x.id === id)
    if (!selected) return
    const marketCategory = POE2_MARKET_CATEGORIES.find(x => x.type === editing.marketLink.type)
    setEditing({ ...editing, name: selected.name, variant: selected.variant, category: marketCategory?.label || editing.category, marketLink: { ...editing.marketLink, marketName: selected.name, itemId: selected.id, detailsId: selected.detailsId, baseType: selected.baseType, lineCategory: selected.category } })
  }
  const editingSamples = editing ? samples.filter(s => s.itemId === editing.id) : []
  return <section><div className="eyebrow">/ IMAGE LIBRARY</div><div className="panel"><div className="panel-head"><div><small>CANONICAL ITEMS AND SAMPLES</small><h2>Build your recognition library</h2></div><div className="toolbar"><button className="ghost" onClick={syncNinjaLibrary} disabled={ninjaSyncing || !Object.keys(prices?.categories || {}).length}>{ninjaSyncing ? 'SYNCING NINJA…' : 'SYNC NINJA LIBRARY'}</button><button className="primary" onClick={() => { setEditing(blankItem()); setCropSource(null) }}>+ NEW ITEM</button></div></div><div className="toolbar"><input className="search" placeholder="Search canonical items…" value={query} onChange={e => setQuery(e.target.value)} /><select value={category} onChange={e => setCategory(e.target.value)}><option value="All">All categories</option>{[...new Map(POE2_MARKET_CATEGORIES.map(x => [x.label, x.label])).keys()].map(label => <option key={label} value={label}>{label}</option>)}</select><button className="ghost small" onClick={removeCustomLibrary} disabled={!items.some(item => item.source !== 'poe.ninja')}>REMOVE ALL CUSTOM ITEMS + IMAGES</button></div>{editing && <div className="editor"><h3>{items.some(i => i.id === editing.id) ? 'Edit item' : 'New canonical item'}</h3><div className="form-grid market-form"><label>PoE Ninja category<select value={editing.marketLink?.type || 'Currency'} onChange={e => changeMarketCategory(e.target.value)}>{POE2_MARKET_CATEGORIES.map(x => <option key={x.type} value={x.type}>{x.label}</option>)}</select></label><label>Market item<select value={editing.marketLink?.itemId || ''} onChange={e => chooseMarketItem(e.target.value)} disabled={marketLoading || !marketOptions.length}><option value="">{marketLoading ? 'Loading PoE Ninja entries…' : marketError ? 'Could not load entries' : 'Select a market item…'}</option>{marketOptions.map(x => <option key={x.id} value={x.id}>{x.label}{x.priced && Number(x.primaryValue) > 0 ? ` · ${Number(x.primaryValue).toFixed(4)} div` : ' · UNPRICED'}</option>)}</select></label></div><div className="market-selection">{marketError ? <span className="warning">{marketError}</span> : marketLoading ? <span>Loading current {prices?.league || 'Standard'} market entries…</span> : editing.marketLink?.itemId ? <><b>{editing.name}</b>{editing.variant && <span>Variant: {editing.variant}</span>}<small>Display name and variant are filled from the selected PoE Ninja entry.</small></> : <small>Choose the PoE Ninja category, then select the exact market entry. The item name and variant will populate automatically.</small>}</div><label className="check"><input type="checkbox" checked={editing.settings.includeInValuation} onChange={e => setEditing({ ...editing, settings: { ...editing.settings, includeInValuation: e.target.checked } })} /> Include in valuation</label><div className="crop-upload"><input ref={cropFile} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => { const f = e.target.files?.[0]; if (f) setCropSource(await readFile(f)); e.target.value = '' }} /><button className="primary" onClick={() => cropFile.current?.click()}>UPLOAD IMAGE TO CROP</button><span>Or paste an image while this editor is open. Crop the item artwork; keep Roman numerals and exclude only the Arabic stack quantity.</span></div>{cropSource && <CropStudio source={cropSource} onSave={saveCrop} onCancel={() => setCropSource(null)} />}<div className="saved-samples"><b>SAVED RECOGNITION SAMPLES ({editingSamples.length})</b><div className="samples">{editingSamples.map(s => <div className="sample-thumb" key={s.id}><img src={s.recognitionImage || s.originalImage} alt="saved recognition sample" /><button className="sample-delete" title="Delete this recognition image" onClick={() => removeSample(s.id)}>×</button></div>)}{editingSamples.length === 0 && <span className="empty-sample">NO SAMPLES SAVED YET</span>}</div></div><div className="editor-actions"><button className="ghost" onClick={() => { setEditing(null); setCropSource(null) }}>CANCEL</button><button className="primary" onClick={save}>SAVE ITEM</button></div></div>}<div className="library-grid">{visible.map(item => { const ss = samples.filter(s => s.itemId === item.id); return <article className="library-card" key={item.id}><div className="card-top">{item.ninjaIcon && <img className="ninja-icon" src={`${MARKET_WORKER_URL}/api/image?url=${encodeURIComponent(item.ninjaIcon)}`} alt="" loading="lazy" />}<div><b>{item.name || 'Unnamed item'}</b><small>{item.category}{item.variant ? ` · ${item.variant}` : ''}{item.source === 'poe.ninja' ? ' · NINJA' : ''}</small></div><span className={item.settings?.includeInValuation ? 'live' : 'muted'}>{item.settings?.includeInValuation ? 'INCLUDED' : 'IGNORED'}</span></div><div className="samples">{ss.map(s => <div className="sample-thumb" key={s.id}><img src={s.recognitionImage || s.originalImage} alt="recognition sample" /><button className="sample-delete" title="Delete this recognition image" onClick={() => removeSample(s.id)}>×</button></div>)}{ss.length === 0 && <span className="empty-sample">NO SAMPLES</span>}</div><div className="card-foot"><span>{ss.length} samples · {item.marketLink?.marketName || 'not linked'}</span><div><button className="ghost small" onClick={() => { setEditing(item); setCropSource(null) }}>EDIT</button><button className="icon-btn" onClick={() => remove(item.id)}>×</button></div></div></article>})}</div>{visible.length === 0 && <div className="empty">No canonical items yet. Add your first item and attach screenshot samples.</div>}</div></section>
}
function CropStudio({ source, onSave, onCancel }) {
  const img = useRef(), stage = useRef(), [box, setBox] = useState({ x: 18, y: 18, w: 64, h: 64 }), [drag, setDrag] = useState(null)
  function point(e) { const r = img.current.getBoundingClientRect(); return { x: Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)), y: Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100)) } }
  function down(e) { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); const p = point(e); setDrag({ x: p.x, y: p.y }); setBox({ x: p.x, y: p.y, w: 0, h: 0 }) }
  function move(e) { if (!drag) return; const p = point(e), x = Math.min(drag.x, p.x), y = Math.min(drag.y, p.y); setBox({ x, y, w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) }) }
  function up(e) { setDrag(null); if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }
  function crop() { const image = img.current, canvas = document.createElement('canvas'), sx = image.naturalWidth * box.x / 100, sy = image.naturalHeight * box.y / 100, sw = image.naturalWidth * box.w / 100, sh = image.naturalHeight * box.h / 100; if (sw < 2 || sh < 2) return; canvas.width = Math.round(sw); canvas.height = Math.round(sh); canvas.getContext('2d').drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height); onSave({ originalImage: source, recognitionImage: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, crop: box }) }
  return <div className="crop-studio"><div className="crop-help">Drag a rectangle around the item artwork. Keep Roman numerals; exclude only the Arabic stack quantity.</div><div className="crop-stage"><div className="crop-image-wrap" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><img ref={img} src={source} alt="crop source" draggable="false" /><div className="crop-marquee" style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }} /></div></div><div className="crop-actions"><span>{Math.round(box.w)}% × {Math.round(box.h)}% selection</span><button className="ghost small" onClick={onCancel}>CANCEL</button><button className="primary" onClick={crop}>SAVE CROP AS SAMPLE</button></div></div>
}

function Prices({ items, prices, setItems, refresh, flash }) {
  const [q, setQ] = useState('')
  const matches = Object.values(prices.items || {}).filter(item => !q || item.name?.toLowerCase().includes(q.toLowerCase())).slice(0, 80)
  async function link(item, marketItem) {
    if (!marketItem) return
    const next = { ...item, marketLink: { ...item.marketLink, marketName: marketItem.name, itemId: marketItem.id }, updatedAt: Date.now() }
    await saveItem(next)
    setItems(x => x.map(i => i.id === item.id ? next : i))
    flash(`${item.name} linked.`)
  }
  return <section><div className="eyebrow">/ PRICES</div><div className="panel"><div className="panel-head"><div><small>CENTRALIZED MARKET SNAPSHOT</small><h2>PoE Ninja links</h2></div><button className="primary" onClick={refresh}>REFRESH DATA</button></div><div className="price-status"><b>{prices.league || 'Standard'}</b><span className={prices.stale ? 'warning' : 'live'}>{prices.stale ? 'STALE / CACHED' : 'LIVE SNAPSHOT'}</span><span>Divine market data · {Object.values(prices.items || {}).filter(x => x.priced).length} priced entries</span><input className="search" placeholder="Search market entries…" value={q} onChange={e => setQ(e.target.value)} /></div><div className="price-list">{items.map(item => { const selectedId = item.marketLink?.itemId || matches.find(x => x.id === item.marketLink?.marketName || x.name === item.marketLink?.marketName)?.id || ''; const quote = quoteItem(prices, selectedId || item.marketLink?.marketName); return <div className="price-row" key={item.id}><div><b>{item.name}</b><small>{item.variant || item.category}</small></div><select value={selectedId} onChange={e => link(item, matches.find(x => x.id === e.target.value))}><option value="">Unlinked</option>{matches.map(x => <option key={x.id} value={x.id}>{x.name}{x.variant ? ` · ${x.variant}` : ''}{x.priced && Number(x.primaryValue) > 0 ? ` · ${Number(x.primaryValue).toFixed(4)} div` : ' · UNPRICED'}</option>)}</select>{selectedId && <span>{quote.priced ? `${quote.divineValue.toFixed(4)} div` : 'UNPRICED'}</span>}</div> })}</div><div className="empty">Prices are supplied by the selected league's live PoE Ninja market catalogue. Unpriced entries remain visible.</div></div></section>
}
function History({ scans, setScans, flash }) { async function remove(id) { await deleteScan(id); setScans(scans.filter(s => s.id !== id)); flash('Scan deleted.') } return <section><div className="eyebrow">/ HISTORY</div><div className="panel"><div className="panel-head"><div><small>SAVED SCANS AND PRICE SNAPSHOTS</small><h2>Scan history</h2></div></div>{scans.length === 0 ? <div className="empty">No completed scans yet.</div> : <div className="history-list">{scans.map(scan => <article className="history-row" key={scan.id}><div><b>{new Date(scan.createdAt).toLocaleString()}</b><small>{scan.detections?.length || 0} detected slots · {scan.aggregates?.length || 0} aggregated items</small></div><strong>{(scan.aggregates || []).filter(x => x.priced).reduce((n, x) => n + x.quantity * x.unitPrice, 0).toFixed(3)} <em>div</em></strong><span>{scan.priceSnapshot?.league || 'snapshot'}</span><button className="icon-btn" onClick={() => remove(scan.id)}>×</button></article>)}</div>}</div></section> }
