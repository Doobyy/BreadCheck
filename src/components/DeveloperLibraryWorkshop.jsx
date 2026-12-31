import { useEffect, useMemo, useRef, useState } from 'react'
import { getBuilderRecords, saveBuilderRecord, saveBuilderRecords } from '../services/db'
import { detectLibraryContainers, makeRecognitionCrop, fingerprintImage, fingerprintDistance, getFootprintBounds } from '../services/libraryBuilder'
import { loadPoeNinjaCategory, POE2_MARKET_CATEGORIES } from '../services/economy'

const uid = () => crypto.randomUUID()
const readFile = file => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file) })
const TYPES = [{ value: 'unclassified', label: 'Unknown / unclassified' }, { value: 'linked', label: 'Recognized existing identity' }, { value: 'ninja', label: 'Choose a PoE Ninja economy item' }, { value: 'custom', label: 'Custom item' }, { value: 'ignore', label: 'Ignore' }]
export default function DeveloperLibraryWorkshop({ league = 'Standard' }) {
  const fileRef = useRef(null)
  const captureVideoRef = useRef(null)
  const captureStreamRef = useRef(null)
  const [screenReady, setScreenReady] = useState(false)
  const [screenSize, setScreenSize] = useState(null)
  const [screenshot, setScreenshot] = useState('')
  const [mode, setMode] = useState('stash')
  const [profile, setProfile] = useState('1920x900')
  const [leagueName, setLeagueName] = useState(league)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('Paste or upload a stash screenshot, choose its layout, then analyze.')
  const [records, setRecords] = useState([])
  const [saved, setSaved] = useState([])
  const [categories, setCategories] = useState({})
  const [marketOptions, setMarketOptions] = useState({})
  const [marketBusy, setMarketBusy] = useState({})
  const [marketErrors, setMarketErrors] = useState({})
  const [search, setSearch] = useState({})
  const [showSaved, setShowSaved] = useState(false)
  const [filter, setFilter] = useState('all')
  const [reviewFilter, setReviewFilter] = useState('all')
  useEffect(() => { getBuilderRecords().then(setSaved).catch(error => setNotice(error.message)) }, [])
  useEffect(() => () => { captureStreamRef.current?.getTracks().forEach(track => track.stop()) }, [])
  useEffect(() => {
    const onPaste = async event => {
      const file = [...(event.clipboardData?.files || [])].find(item => item.type.startsWith('image/'))
      if (file) { event.preventDefault(); await ingest(file) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])
  async function connectScreen() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice('Screen capture is unavailable in this browser. Use a current Chrome or Edge browser over HTTPS or localhost.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor' }, audio: false })
      captureStreamRef.current?.getTracks().forEach(track => track.stop())
      captureStreamRef.current = stream
      const video = captureVideoRef.current
      video.srcObject = stream
      await video.play()
      const track = stream.getVideoTracks()[0]
      const settings = track.getSettings()
      setScreenSize({ width: video.videoWidth || settings.width, height: video.videoHeight || settings.height })
      setScreenReady(true)
      track.addEventListener('ended', () => { captureStreamRef.current = null; setScreenReady(false); setScreenSize(null) }, { once: true })
      setNotice('Screen sharing is active. Select your main monitor in the browser prompt, then capture the stash whenever it is open.')
    } catch (error) {
      setNotice(error.name === 'NotAllowedError' ? 'Screen sharing was cancelled or blocked. Allow screen sharing and try again.' : (error.message || 'Could not start screen sharing.'))
    }
  }
  function stopScreen() {
    captureStreamRef.current?.getTracks().forEach(track => track.stop())
    captureStreamRef.current = null
    setScreenReady(false); setScreenSize(null)
    if (captureVideoRef.current) captureVideoRef.current.srcObject = null
    setNotice('Screen sharing stopped.')
  }
  async function captureStash() {
    const video = captureVideoRef.current
    if (!screenReady || !video?.videoWidth) return
    const width = 527, height = 220, right = 14, top = 492
    const x = video.videoWidth - right - width
    if (x < 0 || top + height > video.videoHeight) {
      setNotice(`Captured monitor is ${video.videoWidth}×${video.videoHeight}; it is too small for the calibrated 527×220 stash region at right 14 / top 192 px. Check monitor selection and display scaling.`)
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = width; canvas.height = height
    canvas.getContext('2d').drawImage(video, x, top, width, height, 0, 0, width, height)
    const data = canvas.toDataURL('image/png')
    setScreenshot(data); setRecords([])
    setNotice(`Captured stash region (${width}×${height}) from ${video.videoWidth}×${video.videoHeight} monitor. Ready to analyze.`)
  }
  async function ingest(file) {
    if (!file?.type.startsWith('image/')) return
    const data = await readFile(file)
    setScreenshot(data); setRecords([])
    setNotice('Screenshot loaded. Choose the detection strategy and click Analyze.')
  }
  async function analyze() {
    if (!screenshot || busy) return
    setBusy(true); setRecords([]); setNotice('Detecting item containers and generating standardized crops…')
    try {
      const result = await detectLibraryContainers(screenshot, mode)
      // Atomic 1x1 crops may only auto-match verified 1x1 library samples.
      // Multi-cell identities must wait until the user confirms the candidate footprint.
      const knownRecords = saved.filter(record =>
        record.fingerprint && record.identity &&
        (record.footprint?.cols ?? record.bounds?.footprint?.cols ?? 1) === 1 &&
        (record.footprint?.rows ?? record.bounds?.footprint?.rows ?? 1) === 1
      )
      const next = await Promise.all(result.containers.map(async bounds => {
        const crop = await makeRecognitionCrop(screenshot, bounds)
        const fingerprint = await fingerprintImage(crop)
        const matches = knownRecords
          .map(record => ({ record, distance: fingerprintDistance(fingerprint, record.fingerprint) }))
          .sort((a, b) => a.distance - b.distance)
        const bestMatch = matches[0]
        // Only auto-link close visual matches. Weaker matches remain suggestions for manual review.
        const confidentMatch = bestMatch && bestMatch.distance <= 4 ? bestMatch : null
        const suggestedMatch = !confidentMatch && bestMatch && bestMatch.distance <= 10 ? bestMatch : null
        const priorIgnore = confidentMatch?.record.classification === 'ignore' ? confidentMatch : null
        const priorIdentity = confidentMatch && !priorIgnore ? confidentMatch : null
        return {
          id: uid(), bounds, source: bounds.source, confidence: bounds.confidence, footprint: bounds.footprint || null,
          footprintStatus: mode === 'stash' ? 'unresolved' : 'confirmed', footprintSelection: '',
          crop, fingerprint, classification: priorIgnore ? 'ignore' : priorIdentity ? 'linked' : 'unclassified',
          ignoreReason: priorIgnore ? (priorIgnore.record.identity.reason || 'Previously ignored visual match') : '',
          matchedIgnoreId: priorIgnore?.record.id || null,
          matchedRecordId: priorIdentity?.record.id || null,
          linkedIdentity: priorIdentity?.record.identity || null,
          suggestedRecordId: suggestedMatch?.record.id || null,
          suggestedIdentity: suggestedMatch?.record.identity || null,
          matchDistance: confidentMatch?.distance ?? suggestedMatch?.distance ?? null,
          profile, sourceDimensions: { width: result.imageWidth, height: result.imageHeight },
          layout: result.layout
        }
      }))
      setRecords(next)
      const autoLinked = next.filter(record => record.classification === 'linked').length
      const autoIgnored = next.filter(record => record.matchedIgnoreId).length
      const suggested = next.filter(record => record.suggestedRecordId && record.classification === 'unclassified').length
      setNotice(`Found ${next.length} occupied grid cells. Select each item's true footprint on its top-left cell; covered fragments will combine into one review item. ${autoLinked} matched existing identities, ${autoIgnored} matched Ignore records, ${suggested} have possible matches to review.`)
      if (!next.length) setNotice('No candidate containers were detected. Try another screenshot or detection strategy.')
    } catch (error) { setNotice(error.message || 'Container detection failed.') }
    finally { setBusy(false) }
  }
  async function loadMarket(type) {
    if (marketOptions[type] || marketBusy[type]) return
    setMarketBusy(current => ({ ...current, [type]: true }))
    try {
      const options = await loadPoeNinjaCategory({ league: leagueName || 'Standard', type })
      setMarketOptions(current => ({ ...current, [type]: options }))
      setMarketErrors(current => ({ ...current, [type]: '' }))
    } catch (error) { setMarketErrors(current => ({ ...current, [type]: error.message || 'Could not load Ninja listings.' })) }
    finally { setMarketBusy(current => ({ ...current, [type]: false })) }
  }
  function patch(id, changes) { setRecords(current => current.map(record => record.id === id ? { ...record, ...changes } : record)) }
  function chooseType(record, classification) {
    patch(record.id, { classification, ninjaType: classification === 'ninja' ? (record.ninjaType || 'Currency') : '', ninjaId: '', ninjaName: '', customName: '', customVariant: '', customCategory: 'Other', manualPrice: '', manualCurrency: 'divine', linkedIdentity: classification === 'linked' ? (record.linkedIdentity || record.suggestedIdentity || null) : null })
    if (classification === 'ninja') loadMarket(record.ninjaType || 'Currency')
  }
  async function chooseFootprint(record, value) {
    const [cols, rows] = value.split('x').map(Number)
    const bounds = getFootprintBounds(record.bounds, cols, rows)
    if (!bounds) {
      setNotice('That footprint extends beyond the 12×5 stash grid. Choose a smaller footprint or another starting cell.')
      return
    }
    const covered = records.filter(item => item.bounds?.row !== undefined &&
      item.bounds.row >= record.bounds.row && item.bounds.row < record.bounds.row + rows &&
      item.bounds.col >= record.bounds.col && item.bounds.col < record.bounds.col + cols)
    const overlap = covered.some(item => item.id !== record.id && item.footprintStatus === 'confirmed' &&
      item.footprint?.cols * item.footprint?.rows > 1 && item.absorbedBy !== record.id)
    if (overlap) {
      setNotice('That footprint overlaps another confirmed item. Change the other footprint first.')
      return
    }
    const crop = await makeRecognitionCrop(screenshot, bounds)
    const fingerprint = await fingerprintImage(crop)
    const coveredIds = covered.filter(item => item.id !== record.id).map(item => item.id)
    setRecords(current => current.map(item => {
      if (item.id === record.id) return { ...item, bounds, footprint: { cols, rows }, footprintStatus: 'confirmed', footprintSelection: value, crop, fingerprint, absorbedCellIds: coveredIds }
      if (item.absorbedBy === record.id || coveredIds.includes(item.id)) return { ...item, absorbedBy: coveredIds.includes(item.id) ? record.id : null }
      return item
    }))
    setNotice('Confirmed ' + cols + '×' + rows + '. Replaced ' + coveredIds.length + ' constituent cell crop(s) with one combined review item. Fragments are hidden from review and saving; source-cell evidence is retained.')
  }
  async function chooseCustomCategory(record, category) {
    const defaults = category === 'Tablet' ? { customName: 'Tablet', customVariant: '' } : category === 'Waystone' ? { customName: 'Waystone', customVariant: 'Tier 1' } : { customName: '', customVariant: '' }
    const crop = await makeRecognitionCrop(screenshot, record.bounds, { rightInset: category === 'Tablet' ? 17 : 3 })
    const fingerprint = await fingerprintImage(crop)
    patch(record.id, { customCategory: category, ...defaults, crop, fingerprint })
  }
  function chooseNinjaType(record, type) {
    patch(record.id, { ninjaType: type, ninjaId: '', ninjaName: '' })
    loadMarket(type)
  }
  function chooseNinja(record, id) {
    const option = (marketOptions[record.ninjaType] || []).find(item => String(item.id) === id)
    if (option) patch(record.id, { ninjaId: String(option.id), ninjaName: option.name, ninjaVariant: option.variant || '', ninjaBaseType: option.baseType || option.name, ninjaDetailsId: option.detailsId || '' })
  }
  async function saveBatch() {
    const ready = records.filter(record => !record.absorbedBy && record.classification !== 'unclassified' && record.footprintStatus === 'confirmed')
    if (!ready.length) { setNotice('Classify a crop and explicitly confirm its footprint before saving. Unconfirmed crops remain in the review queue.'); return }
    const payload = ready.map(record => ({
      ...record, savedAt: Date.now(),
      identity: record.classification === 'linked'
        ? record.linkedIdentity
        : record.classification === 'ninja'
        ? { type: 'ninja', category: record.ninjaType, itemId: record.ninjaId, name: record.ninjaName, variant: record.ninjaVariant || '', baseType: record.ninjaBaseType || '', detailsId: record.ninjaDetailsId || '' }
        : record.classification === 'custom'
          ? { type: 'custom', name: record.customCategory === 'Tablet' ? 'Tablet' : record.customCategory === 'Waystone' ? 'Waystone' : record.customName.trim(), category: record.customCategory || 'Other', variant: record.customVariant || '', manualPrice: record.manualPrice === '' ? null : Number(record.manualPrice), manualCurrency: record.manualCurrency || 'divine' }
          : { type: 'ignore', reason: record.ignoreReason || '' }
    }))
    const invalid = payload.find(record => record.classification === 'linked' && !record.identity || record.classification === 'ninja' && !record.identity.itemId || record.classification === 'custom' && !record.identity.name || record.classification === 'custom' && record.identity.category === 'Tablet' && !record.identity.variant)
    if (invalid) { setNotice('Every Ninja item needs a listing selection, and every custom item needs a name.'); return }
    await saveBuilderRecords(payload)
    setSaved(current => [...payload, ...current])
    setRecords(current => current.filter(record => !ready.some(item => item.id === record.id)))
    setNotice(`Saved ${payload.length} verified library records locally. Unclassified or footprint-unconfirmed crops remain in the review queue.`)
  }
  async function updateSaved(record, changes) {
    const next = { ...record, ...changes, updatedAt: Date.now() }
    await saveBuilderRecord(next)
    setSaved(current => current.map(item => item.id === record.id ? next : item))
  }
  function exportLibrary() {
    const payload = { format: 'breadcheck-curated-library-v1', exportedAt: new Date().toISOString(), records: saved }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url; anchor.download = 'breadcheck-library-' + profile + '.json'
    anchor.click(); URL.revokeObjectURL(url)
  }
  async function removeSaved(id) {
    const { deleteBuilderRecord } = await import('../services/db')
    await deleteBuilderRecord(id)
    setSaved(current => current.filter(item => item.id !== id))
  }
  const visibleSaved = useMemo(() => saved.filter(record => filter === 'all' || record.classification === filter), [saved, filter])
  const reviewRecords = useMemo(() => records.filter(record => !record.absorbedBy && (reviewFilter === 'all' || (reviewFilter === 'unknown' ? record.classification === 'unclassified' : record.classification !== 'unclassified'))), [records, reviewFilter])
  return <section className="dev-workshop">
    <div className="eyebrow">/ DEVELOPER ONLY · LIBRARY WORKSHOP</div>
    <div className="panel">
      <div className="panel-head"><div><small>LOCAL LIBRARY AUTHORING</small><h2>Recognition library workshop</h2></div><span className="dev-only-tag">NOT PART OF PUBLIC UI</span></div>
      <div className="dev-screen-capture">
        <div><b>DIRECT MONITOR CAPTURE</b><small>Connect your main monitor once per session. Keep sharing active, then capture the stash with one click.</small></div>
        <div className="dev-screen-actions">
          {!screenReady ? <button className="primary" onClick={connectScreen}>CONNECT MAIN MONITOR</button> : <><button className="primary" onClick={captureStash}>SCREENSHOT STASH · 527×220</button><button className="ghost" onClick={stopScreen}>STOP SHARING</button></>}
          {screenSize && <small>CAPTURE SOURCE · {screenSize.width}×{screenSize.height}</small>}
        </div>
        <video ref={captureVideoRef} className="dev-capture-video" muted playsInline />
      </div>
      <div className="dev-input-area">
        <div className="dev-dropzone" onClick={() => !screenshot && fileRef.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); ingest(event.dataTransfer.files[0]) }}>
          <input ref={fileRef} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => ingest(event.target.files[0])}/>
          {screenshot ? <img src={screenshot} alt="Source screenshot"/> : <><strong>Paste or drop a stash screenshot</strong><span>Clipboard paste, PNG, JPG or WebP</span></>}
        </div>
        <div className="dev-controls">
          <label>DETECTION STRATEGY<select value={mode} onChange={event => setMode(event.target.value)}><option value="stash">Standard stash · 5×12 grid + multi-cell items</option><option value="borders">Currency / specialized · detect bordered containers</option></select></label>
          <label>STOCK PROFILE<select value={profile} onChange={event => setProfile(event.target.value)}><option value="1920x900">1920 × 900</option><option value="1920x1080">1920 × 1080</option><option value="custom">Other / custom resolution</option></select></label>
          <label>LEAGUE FOR NINJA LOOKUP<input value={leagueName} onChange={event => setLeagueName(event.target.value)} placeholder="League name"/></label>
          <button className="primary" onClick={analyze} disabled={!screenshot || busy}>{busy ? 'ANALYZING…' : 'ANALYZE & CROP ALL CONTAINERS'}</button>
          <span className="dev-notice">{notice}</span>
        </div>
      </div>
      {records.length > 0 && <div className="dev-review">
        <div className="dev-review-head"><div><b>{reviewRecords.length} REVIEW ITEMS</b><small>{records.filter(record => !record.absorbedBy && record.classification !== 'unclassified' && record.footprintStatus === 'confirmed').length} classified + footprint-confirmed · {records.filter(record => !record.absorbedBy && record.footprintStatus !== 'confirmed').length} footprint confirmations needed</small><small className="dev-review-instructions">Each cell starts as evidence only. Use the top-left cell's footprint selector to combine a multi-cell item. Covered fragments are automatically hidden; adjacent items remain separate unless you explicitly combine them. Artwork similarity never decides ownership.</small></div><div className="toolbar"><label>SHOW<select value={reviewFilter} onChange={event => setReviewFilter(event.target.value)}><option value="all">All detected crops</option><option value="unknown">Unknowns to categorize</option><option value="recognized">Recognized / classified</option></select></label><button className="primary" onClick={saveBatch}>SAVE VERIFIED ({records.filter(record => !record.absorbedBy && record.classification !== 'unclassified' && record.footprintStatus === 'confirmed').length})</button></div></div>
        <div className="dev-crop-grid">{reviewRecords.map((record, index) => <article className="dev-crop-card" key={record.id}>
          <div className="dev-crop-top"><span>#{String(index + 1).padStart(3, '0')}</span><span>{record.footprintStatus !== 'confirmed' ? 'UNRESOLVED' : record.matchedIgnoreId ? 'KNOWN IGNORE' : record.classification === 'linked' ? 'RECOGNIZED' : record.suggestedRecordId ? 'POSSIBLE MATCH' : `${record.footprint.cols}×${record.footprint.rows}`}</span></div>
          <div className="dev-crop-image"><img src={record.crop} alt={`Detected crop ${index + 1}`}/></div>
          <div className="dev-crop-meta"><small>{record.bounds.row !== undefined ? `GRID CELL ${record.bounds.col + 1},${record.bounds.row + 1} · ` : ''}{Math.round((record.confidence || .5) * 100)}% DETECTION CONFIDENCE · {Math.round(record.bounds.w)}×{Math.round(record.bounds.h)} PX</small></div>
          {mode === 'stash' && <label>CONFIRM ITEM FOOTPRINT<select value={record.footprintSelection || ''} onChange={event => chooseFootprint(record, event.target.value)}><option value="">Unconfirmed · choose footprint…</option>{['1x1','2x1','3x1','1x2','1x3','2x2'].map(value => <option key={value} value={value}>{value.replace('x','×')}</option>)}</select></label>}
          {record.footprintStatus !== 'confirmed' && <small className="dev-footprint-warning">UNVERIFIED FOOTPRINT · CANNOT ENTER LIBRARY</small>}
          <label>CLASSIFICATION<select value={record.classification} onChange={event => chooseType(record, event.target.value)}>{TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
          {(record.classification === 'linked' || record.suggestedRecordId) && <div className="dev-classify-fields"><small>{record.classification === 'linked' ? `Matched existing identity (visual distance ${record.matchDistance}).` : `Possible existing match (visual distance ${record.matchDistance}); confirm before linking.`}</small><select value={record.linkedIdentity ? JSON.stringify(record.linkedIdentity) : ''} onChange={event => { const identity = JSON.parse(event.target.value); patch(record.id, { classification: 'linked', linkedIdentity: identity, matchedRecordId: record.suggestedRecordId || record.matchedRecordId }) }}><option value="">Choose existing identity…</option>{[...new Map(saved.filter(item => item.identity && item.classification !== 'ignore').map(item => [JSON.stringify(item.identity), item.identity])).values()].map(identity => <option key={JSON.stringify(identity)} value={JSON.stringify(identity)}>{identity.name || identity.itemId || 'Unnamed identity'}{identity.variant ? ` · ${identity.variant}` : ''}</option>)}</select><small>Currently linked to: {record.linkedIdentity?.name || record.linkedIdentity?.itemId || 'Not linked'}</small></div>}
          {record.classification === 'ninja' && <div className="dev-classify-fields">
            <label>NINJA CATEGORY<select value={record.ninjaType || 'Currency'} onChange={event => chooseNinjaType(record, event.target.value)}>{POE2_MARKET_CATEGORIES.map(item => <option key={item.type} value={item.type}>{item.label}</option>)}</select></label>
            <button className="ghost small" onClick={() => loadMarket(record.ninjaType || 'Currency')}>{marketBusy[record.ninjaType] ? 'LOADING…' : 'LOAD LISTINGS'}</button>
            {marketErrors[record.ninjaType] && <small className="dev-error">{marketErrors[record.ninjaType]}</small>}
            <input placeholder="Filter Ninja listings…" value={search[record.id] || ''} onChange={event => setSearch(current => ({ ...current, [record.id]: event.target.value }))}/>
            <select value={record.ninjaId || ''} onChange={event => chooseNinja(record, event.target.value)}>
              <option value="">Choose matching market item…</option>
              {(marketOptions[record.ninjaType] || []).filter(item => !search[record.id] || item.label.toLowerCase().includes(search[record.id].toLowerCase())).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </div>}
          {record.classification === 'custom' && <div className="dev-classify-fields">
            <label>MY ITEM GROUP<select value={record.customCategory || 'Other'} onChange={event => chooseCustomCategory(record, event.target.value)}><option value="Other">Other custom item</option><option value="Tablet">Tablet</option><option value="Waystone">Waystone</option></select></label>
            {record.customCategory === 'Tablet'
              ? <label>TABLET GROUP<select value={record.customVariant || ''} onChange={event => patch(record.id, { customVariant: event.target.value })}><option value="">Choose tablet group…</option>{['Temple', 'Abyss', 'Ritual', 'Breach', 'Expedition', 'Delirium', 'Precursor', 'Other'].map(group => <option key={group} value={group}>{group}</option>)}</select></label>
              : record.customCategory === 'Waystone'
                ? <label>WAYSTONE TIER<select value={record.customVariant || 'Tier 1'} onChange={event => patch(record.id, { customVariant: event.target.value })}>{Array.from({length:16},(_,i)=> <option key={i+1} value={`Tier ${i+1}`}>Tier {i+1}</option>)}</select></label>
                : <input placeholder="Custom item name" value={record.customName || ''} onChange={event => patch(record.id, { customName: event.target.value })}/>}
            <small>{record.customCategory === 'Tablet' ? 'Tablet crop uses an extended right trim to remove the stack-count overlay.' : 'Custom classification is stored separately from PoE Ninja economy identities.'}</small>
            <div className="dev-price-row"><input type="number" min="0" step="any" placeholder="Manual price (optional)" value={record.manualPrice ?? ''} onChange={event => patch(record.id, { manualPrice: event.target.value })}/><select value={record.manualCurrency || 'divine'} onChange={event => patch(record.id, { manualCurrency: event.target.value })}><option value="divine">Divine</option><option value="exalted">Exalted</option><option value="chaos">Chaos</option></select></div>
          </div>}
          {record.classification === 'ignore' && <input placeholder="Optional reason (e.g. section decoration)" value={record.ignoreReason || ''} onChange={event => patch(record.id, { ignoreReason: event.target.value })}/>}
        </article>)}</div>
      </div>}
    </div>
    <div className="panel dev-saved-panel">
      <div className="panel-head"><div><small>INDEXEDDB · LOCAL ONLY</small><h2>Saved workshop records ({saved.length})</h2></div><div className="toolbar"><button className="ghost" onClick={exportLibrary} disabled={!saved.length}>EXPORT LIBRARY JSON</button><button className="ghost" onClick={() => setShowSaved(value => !value)}>{showSaved ? 'HIDE SAVED' : 'SHOW SAVED'}</button></div></div>
      {showSaved && <><div className="dev-saved-toolbar"><label>FILTER<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All records</option>{TYPES.filter(type => type.value !== 'unclassified').map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label><span>Recognized crops are saved as additional samples under their existing identity; unknowns stay unclassified until you label them.</span></div><div className="dev-saved-list">{visibleSaved.map(record => <article key={record.id} className="dev-saved-row"><img src={record.crop} alt="Saved template"/><div><b>{[record.identity?.name || record.identity?.itemId || record.identity?.reason || 'Ignored / unlabelled', record.identity?.variant].filter(Boolean).join(' · ')}</b><small>{record.profile} · {record.classification} · {record.source} · {record.fingerprint ? 'fingerprinted' : 'no fingerprint'}</small></div><button className="ghost small" onClick={() => removeSaved(record.id)}>DELETE</button></article>)}</div></>}
    </div>
  </section>
}
