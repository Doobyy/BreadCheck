import { useEffect, useRef, useState } from 'react'
import { differenceHash } from '../workers/matcher.worker.js'

export default function PasteStage({ onAdd, seenHashes, setSeenHashes }) {
  const [rows,setRows]=useState([]),[image,setImage]=useState(null),[notice,setNotice]=useState(''),[templates,setTemplates]=useState([]),input=useRef(),worker=useRef(),staged=useRef(null)
  useEffect(()=>{fetch('./data/manifest.json').then(r=>r.ok?r.json():null).then(data=>setTemplates(data?.icons||[])).catch(()=>setTemplates([]))},[])
  useEffect(()=>{const paste=e=>{const file=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(file)ingest(file)};window.addEventListener('paste',paste);return()=>window.removeEventListener('paste',paste)},[seenHashes,templates])
  function makeSnippet(items,thumbnailWebp,hash){return {snippetId:crypto.randomUUID(),timestamp:Date.now(),thumbnailWebp,pHash:hash,enabled:true,note:'',items:items.map(r=>({lineId:crypto.randomUUID(),itemId:r.itemId,name:r.name,qty:r.qty,unitDivineOverride:null,unitValue:null,confidence:r.confidence,margin:r.margin,source:'ocr',cropBox:r.x==null?null:{x:r.x,y:r.y,w:r.w,h:r.h}}))}}
  function ingest(file){
    const url=URL.createObjectURL(file);setImage(url);setRows([]);setNotice('Preparing image for local template matching…')
    const img=new Image()
    img.onload=()=>{
      const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0)
      const imageData=ctx.getImageData(0,0,canvas.width,canvas.height),hash=differenceHash(imageData)
      if(seenHashes.includes(hash)){setNotice('Near-duplicate image detected — nothing was added.');URL.revokeObjectURL(url);return}
      setSeenHashes([...seenHashes,hash])
      const thumbnail=canvas.toDataURL('image/webp',.72)
      worker.current ||= new Worker(new URL('../workers/matcher.worker.js',import.meta.url),{type:'module'})
      worker.current.onmessage=({data})=>{
        if(data.type==='error'){setNotice('Matcher error: '+data.error);return}
        if(data.type!=='result')return
        const detections=data.result.detections.map(d=>({...d,unitValue:null}))
        staged.current=makeSnippet(detections,thumbnail,hash);setRows(detections)
        setNotice(data.result.warning|| (detections.length?'Image staged. Review accepted and uncertain matches before saving.':'No template matches found. Add CDN icon URLs or in-game samples to the library to enable recognition.'))
      }
      worker.current.postMessage({type:'detect',requestId:Date.now(),imageData,manifest:templates,settings:{cdnThreshold:Number(localStorage.getItem('breadcheck-cdn-threshold')||.82),ingameThreshold:Number(localStorage.getItem('breadcheck-ingame-threshold')||.93),minMargin:Number(localStorage.getItem('breadcheck-min-margin')||.05)}})
    }
    img.onerror=()=>setNotice('Could not read that image.')
    img.src=url
  }
  function change(i,key,value){setRows(rows.map((r,n)=>n===i?{...r,[key]:Number(value)||0}:r))}
  function submit(){const snippet=staged.current||makeSnippet(rows,null,'manual-'+Date.now());snippet.items=rows.map((r,i)=>({...snippet.items[i],qty:r.qty,unitDivineOverride:r.unitDivineOverride??null,source:snippet.items[i]?.source||'edited'}));onAdd(snippet);setRows([]);setNotice('Snippet saved to the event ledger.')}
  return <section className="panel stage"><div className="panel-head"><div><small>CAPTURE & REVIEW</small><h2>Paste a loot snapshot</h2></div><span className="kbd">CTRL + V</span></div><div className="dropzone" onClick={()=>input.current.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)ingest(f)}}>{image?<img src={image} alt="staged snip"/>:<><div className="upload-icon">⌁</div><strong>Drop a snip here or click to browse</strong><span>Full screenshots and partial crops supported</span></>}<input ref={input} hidden type="file" accept="image/*" onChange={e=>e.target.files[0]&&ingest(e.target.files[0])}/></div>{notice&&<div className="notice">{notice}</div>}{rows.length>0&&<div className="review"><div className="review-head"><span>DETECTIONS <b>{rows.length}</b></span><span className="legend"><i className="dot green"/> Accepted <i className="dot amber"/> Review</span></div><table><thead><tr><th>ITEM</th><th>QTY</th><th>CONF.</th><th>STATUS</th><th></th></tr></thead><tbody>{rows.map((r,i)=><tr key={r.itemId+'-'+i}><td>{r.name}</td><td><input className="cell-input" value={r.qty} onChange={e=>change(i,'qty',e.target.value)}/></td><td>{Math.round(r.confidence*100)}%</td><td>{r.status==='accepted'?'ACCEPTED':'NEEDS REVIEW'}</td><td><button className="icon-btn" onClick={()=>setRows(rows.filter((_,n)=>n!==i))}>×</button></td></tr>)}</tbody></table><button className="add-run" onClick={submit}>SAVE SNIPPET TO RUN <span>+</span></button></div>}</section>
}
