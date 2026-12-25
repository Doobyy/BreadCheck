import { useEffect, useMemo, useState } from 'react'
import SessionBar from './components/SessionBar'
import PasteStage from './components/PasteStage'
import SnippetLog, { runTotals } from './components/SnippetLog'
import RunLedger from './components/RunLedger'
import IconLibraryManager from './components/IconLibraryManager'
import { clearRuns, deleteRun, getRuns, putRun } from './services/db'
import './styles.css'

const newRun = () => ({runId:crypto.randomUUID(),startTime:Date.now(),endTime:null,status:'active',snippets:[]})
export default function App(){
 const [running,setRunning]=useState(false),[run,setRun]=useState(null),[elapsed,setElapsed]=useState(0),[divineRate,setDivineRate]=useState(1),[runs,setRuns]=useState([]),[seenHashes,setSeenHashes]=useState(()=>JSON.parse(localStorage.getItem('breadcheck-hashes')||'[]')),[toast,setToast]=useState(''),[deletedSnippet,setDeletedSnippet]=useState(null)
 useEffect(()=>{getRuns().then(all=>{const active=all.find(r=>r.status==='active');if(active){setRun(active);setRunning(true)}setRuns(all.filter(r=>r.status==='completed'))}).catch(()=>setToast('IndexedDB is unavailable in this browser.'))},[])
 useEffect(()=>{if(!running||!run)return;const tick=()=>setElapsed(Math.floor((Date.now()-run.startTime)/1000));tick();const id=setInterval(tick,1000);return()=>clearInterval(id)},[running,run])
 useEffect(()=>{localStorage.setItem('breadcheck-hashes',JSON.stringify(seenHashes))},[seenHashes])
 const totals=useMemo(()=>runTotals(run),[run]), divHr=elapsed?totals.total/(elapsed/3600):0
 async function begin(){const next=newRun();await putRun(next);setRun(next);setElapsed(0);setRunning(true)}
 async function end(){if(!run)return;const finished={...run,status:'completed',endTime:Date.now()};await putRun(finished);setRuns([finished,...runs]);setRun(null);setRunning(false);setElapsed(0)}
 async function saveRun(next){setRun(next);await putRun(next)}
 function addSnippet(snippet){const current=run||newRun();const next={...current,snippets:[...current.snippets,snippet]};saveRun(next);if(!running){setRunning(true);setElapsed(Math.floor((Date.now()-next.startTime)/1000))}}
 async function removeSnippet(snippet){const next={...run,snippets:run.snippets.filter(s=>s.snippetId!==snippet.snippetId)};await saveRun(next);setDeletedSnippet(snippet);setToast('Snippet deleted.')}
 function undoSnippet(snippet){const next={...run,snippets:[...run.snippets,snippet].sort((a,b)=>a.timestamp-b.timestamp)};saveRun(next);setDeletedSnippet(null);setToast('Snippet restored.');setTimeout(()=>setToast(''),2500)}
 async function removeRun(id){await deleteRun(id);setRuns(runs.filter(r=>r.runId!==id))}
 async function importRuns(imported){const list=Array.isArray(imported)?imported:[imported];for(const item of list){if(item.runId&&item.snippets)await putRun(item)}const all=await getRuns();setRuns(all.filter(r=>r.status==='completed'));setToast('Run JSON imported.');setTimeout(()=>setToast(''),2500)}
 async function resetRuns(){await clearRuns();setRuns([])}
 return <div className="app"><header><div className="brand"><span className="brand-mark">◈</span><div><h1>BREADCHECK</h1><span>POE2 LOOT TRACKER</span></div></div><div className="header-right"><span className="status"><i/> OFFLINE READY</span><span className="version">v1.1.0</span></div></header><main><div className="eyebrow">/ SESSION DASHBOARD <span>·</span> Standard league</div><SessionBar running={running} elapsed={elapsed} divPerHour={divHr} divineRate={divineRate} setDivineRate={setDivineRate} onStart={begin} onEnd={end}/><div className="grid"><div><PasteStage onAdd={addSnippet} seenHashes={seenHashes} setSeenHashes={setSeenHashes}/><SnippetLog run={run} onChange={saveRun} onUndo={removeSnippet}/><RunLedger runs={runs} onDelete={removeRun} onReset={resetRuns} onImport={importRuns}/></div><aside><div className="panel summary"><small>RUN SUMMARY</small><div className="big-number">{totals.total.toFixed(2)} <em>div</em></div><div className="summary-line"><span>Items counted</span><b>{totals.items}</b></div><div className="summary-line"><span>Enabled snippets</span><b>{run?.snippets.filter(s=>s.enabled).length||0}</b></div><div className="summary-line"><span>Unpriced</span><b>{totals.unpriced}</b></div></div><IconLibraryManager/><div className="tip"><span>✦</span><div><b>QUICK TIP</b><p>Every snippet remains editable. Exclude questionable captures without losing their audit trail.</p></div></div></aside></div></main>{toast&&<div className="toast">{toast}</div>}<footer><span>LOCAL-FIRST · INDEXEDDB LEDGER</span><span>CV ENGINE <b>● WORKER READY</b></span></footer></div>
}
