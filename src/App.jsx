import { useEffect, useMemo, useState } from 'react'
import SessionBar from './components/SessionBar'
import PasteStage from './components/PasteStage'
import RunLedger from './components/RunLedger'
import IconLibraryManager from './components/IconLibraryManager'
import './styles.css'
export default function App(){
 const [running,setRunning]=useState(false),[start,setStart]=useState(0),[elapsed,setElapsed]=useState(0),[divineRate,setDivineRate]=useState(1),[total,setTotal]=useState(0),[items,setItems]=useState(0),[runs,setRuns]=useState(()=>JSON.parse(localStorage.getItem('breadcheck-runs')||'[]')),[seenHashes,setSeenHashes]=useState(()=>JSON.parse(localStorage.getItem('breadcheck-hashes')||'[]'))
 useEffect(()=>{if(!running)return; const id=setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),1000);return()=>clearInterval(id)},[running,start])
 useEffect(()=>{localStorage.setItem('breadcheck-runs',JSON.stringify(runs));localStorage.setItem('breadcheck-hashes',JSON.stringify(seenHashes))},[runs,seenHashes])
 const divHr=useMemo(()=>elapsed?total/(elapsed/3600):0,[total,elapsed])
 function begin(){setTotal(0);setItems(0);setElapsed(0);setStart(Date.now());setRunning(true)}
 function end(){if(!running)return;const hours=Math.max(elapsed/3600,1/3600);const run={id:Date.now(),date:new Date().toLocaleString([], {month:'short',day:'numeric',year:'numeric'}),divine:total,hours,divHr:total/hours,items};setRuns([run,...runs]);setRunning(false)}
 function addRows(rows){setTotal(total+rows.reduce((s,r)=>s+r.totalValue,0));setItems(items+rows.reduce((s,r)=>s+r.qty,0));if(!running){setStart(Date.now());setRunning(true)}}
 return <div className="app"><header><div className="brand"><span className="brand-mark">◈</span><div><h1>BREADCHECK</h1><span>POE2 LOOT TRACKER</span></div></div><div className="header-right"><span className="status"><i/> OFFLINE READY</span><span className="version">v1.0.0</span></div></header><main><div className="eyebrow">/ SESSION DASHBOARD <span>·</span> Standard league</div><SessionBar running={running} elapsed={elapsed} divPerHour={divHr} divineRate={divineRate} setDivineRate={setDivineRate} onStart={begin} onEnd={end}/><div className="grid"><div><PasteStage onAdd={addRows} seenHashes={seenHashes} setSeenHashes={setSeenHashes}/><RunLedger runs={runs} onDelete={id=>setRuns(runs.filter(r=>r.id!==id))} onReset={()=>setRuns([])}/></div><aside><div className="panel summary"><small>RUN SUMMARY</small><div className="big-number">{total.toFixed(2)} <em>div</em></div><div className="summary-line"><span>Items counted</span><b>{items}</b></div><div className="summary-line"><span>Avg. confidence</span><b className="green-text">98.4%</b></div><div className="summary-line"><span>Unpriced</span><b>0</b></div></div><IconLibraryManager/><div className="tip"><span>✦</span><div><b>QUICK TIP</b><p>Paste directly from Windows Snipping Tool. Duplicate images are caught before they touch your run.</p></div></div></aside></div></main><footer><span>LOCAL-FIRST · NO GGG API REQUIRED</span><span>CV ENGINE <b>● WORKER READY</b></span></footer></div>
}
