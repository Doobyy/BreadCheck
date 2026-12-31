let requestSequence = 0
let matcherWorker = null
const matcherRequests = new Map()
function getMatcherWorker() {
  if (matcherWorker) return matcherWorker
  const worker = new Worker(new URL('../workers/matcher.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = event => {
    const pending = matcherRequests.get(event.data.requestId)
    if (!pending) return
    matcherRequests.delete(event.data.requestId)
    if (event.data.type === 'error') pending.reject(new Error(event.data.error || 'Recognition worker failed.'))
    else pending.resolve(event.data.result)
  }
  worker.onerror = event => {
    const error = new Error(event.message || 'Recognition worker could not start.')
    for (const pending of matcherRequests.values()) pending.reject(error)
    matcherRequests.clear()
    worker.terminate()
    if (matcherWorker === worker) matcherWorker = null
  }
  matcherWorker = worker
  return worker
}
function runMatcher(payload) {
  const worker = getMatcherWorker(), requestId = ++requestSequence
  return new Promise((resolve, reject) => {
    matcherRequests.set(requestId, { resolve, reject })
    try { worker.postMessage({ ...payload, requestId }) }
    catch (error) { matcherRequests.delete(requestId); reject(error) }
  })
}
function loadImage(source) { return new Promise((resolve,reject)=>{ const image=new Image(); image.onload=()=>resolve(image); image.onerror=()=>reject(new Error('The screenshot could not be decoded.')); image.src=source }) }
export async function readScreenshotPixels(source) {
  const image=await loadImage(source), canvas=document.createElement('canvas')
  canvas.width=image.naturalWidth; canvas.height=image.naturalHeight
  const context=canvas.getContext('2d',{willReadFrequently:true}); context.drawImage(image,0,0)
  return context.getImageData(0,0,canvas.width,canvas.height)
}
export function buildRecognitionManifest(items,samples,libraryRecords=[]) {
  const enabled=new Map(items.filter(item=>item.settings?.enabled!==false).map(item=>[item.id,item]))
  const samplesManifest=samples.filter(sample=>enabled.has(sample.itemId)&&(sample.recognitionImage||sample.originalImage)).map(sample=>{
    const item=enabled.get(sample.itemId)
    return {id:sample.id,itemId:item.id,name:item.name,dataUrl:sample.recognitionImage||sample.originalImage,sourceType:'user-sample',variant:item.variant||'',romanNumeralGroup:item.romanNumeralGroup||null}
  })
  const resolveLibraryItem=record=>{
    const identity=record.identity||{}
    if(record.classification==='ignore'||identity.type==='ignore')return null
    let item=null
    if(identity.type==='ninja') item=items.find(candidate=>candidate.settings?.enabled!==false&&candidate.marketLink?.itemId&&candidate.marketLink.itemId===identity.itemId)
    if(!item&&identity.type==='custom') item=items.find(candidate=>candidate.settings?.enabled!==false&&candidate.name?.trim().toLowerCase()===String(identity.name||'').trim().toLowerCase()&&(!identity.variant||candidate.variant===identity.variant))
    if(!item&&identity.name) item=items.find(candidate=>candidate.settings?.enabled!==false&&candidate.name?.trim().toLowerCase()===String(identity.name).trim().toLowerCase()&&(!identity.variant||candidate.variant===identity.variant))
    if(!item&&identity.itemId) item=items.find(candidate=>candidate.settings?.enabled!==false&&candidate.marketLink?.itemId===identity.itemId)
    return item||null
  }
  const curated=libraryRecords.filter(record=>record.crop&&record.identity&&record.footprintStatus==='confirmed').flatMap(record=>{
    const identity=record.identity||{}
    const item=resolveLibraryItem(record)
    // Curated Ninja identities must remain recognizable even when their
    // market category is a stash endpoint (equipment/tablets), not exchange.
    // Fall back to the same stable synthetic ID App exposes for valuation.
    const name=item?.name||identity.name||identity.baseType||''
    const key=identity.itemId||[name,identity.variant||'',identity.category||''].join('|')
    const itemId=item?.id||`curated:${key}`
    if(!name)return []
    return [{id:`curated:${record.id}`,itemId,name,dataUrl:record.crop,sourceType:'curated-library',tabletCrop:['Tablet','UniqueTablets','PrecursorTablets'].includes(identity.category),variant:item?.variant||identity.variant||'',romanNumeralGroup:item?.romanNumeralGroup||`${identity.category||'curated'}:${identity.baseType||name}`,footprintCols:record.footprint?.cols||1,footprintRows:record.footprint?.rows||1}]
  })
  return [...samplesManifest,...curated].concat(items.filter(item=>item.settings?.enabled!==false&&item.ninjaIcon).map(item=>({
    id:`ninja:${item.id}`,itemId:item.id,name:item.name,
    icon:`${import.meta.env?.VITE_MARKET_WORKER_URL||'https://breadcheck-poe2-market.paperpandastacks.workers.dev'}/api/image?url=${encodeURIComponent(item.ninjaIcon)}`,
    sourceType:'poe.ninja-cdn',variant:item.variant||'',
    tier:item.recognitionTier||(item.variant?(/perfect|\\biii\\b|tier\\s*3/i.test(item.variant)?3:/greater|\\bii\\b|tier\\s*2/i.test(item.variant)?2:null):1),
    romanNumeralGroup:item.romanNumeralGroup||`${item.marketLink?.type||item.category}:${item.baseType||item.marketLink?.baseType||item.name}`
  })))
}
function axisEdgeProfile(imageData,axis,crossStart,crossEnd) {
  const {data,width,height}=imageData, length=axis==='x'?width:height, crossLength=axis==='x'?height:width
  const start=Math.floor(crossLength*crossStart),end=Math.floor(crossLength*crossEnd),profile=new Float32Array(length)
  for(let p=2;p<length-2;p++){
    let total=0,count=0
    for(let q=start;q<end;q+=2){
      const x1=axis==='x'?p-1:q,y1=axis==='x'?q:p-1,x2=axis==='x'?p:q,y2=axis==='x'?q:p
      const a=(y1*width+x1)*4,b=(y2*width+x2)*4
      const la=.299*data[a]+.587*data[a+1]+.114*data[a+2],lb=.299*data[b]+.587*data[b+1]+.114*data[b+2]
      total+=Math.abs(la-lb);count++
    }
    profile[p]=total/Math.max(1,count)
  }
  return profile
}
export function detectAxisGridLines(profile,count,minPitch,maxPitch) {
  const length=profile.length;let best=null
  for(let pitch=Math.max(12,Math.floor(minPitch));pitch<=Math.min(Math.floor(maxPitch),Math.floor((length-8)/(count-1)));pitch++){
    const last=length-4-(count-1)*pitch
    for(let start=3;start<=last;start++){
      let score=0
      for(let i=0;i<count;i++)score+=profile[start+i*pitch]
      score/=count
      if(!best||score>best.score)best={start,pitch,score}
    }
  }
  if(!best)return null
  const sorted=[...profile].sort((a,b)=>a-b),baseline=sorted[Math.floor(length*.55)]||0,strength=best.score/Math.max(1,baseline)
  if(strength<1.12)return null
  const lines=[]
  for(let i=0;i<count;i++){
    const expected=best.start+i*best.pitch,radius=Math.max(2,Math.floor(best.pitch*.06));let peak=expected,peakScore=-1
    for(let p=Math.max(2,expected-radius);p<=Math.min(length-3,expected+radius);p++)if(profile[p]>peakScore){peak=p;peakScore=profile[p]}
    if(lines.length&&peak<=lines.at(-1))return null
    lines.push(peak)
  }
  const gaps=lines.slice(1).map((line,i)=>line-lines[i]),avg=gaps.reduce((a,b)=>a+b,0)/gaps.length
  const deviation=Math.sqrt(gaps.reduce((a,b)=>a+(b-avg)**2,0)/gaps.length)/avg
  if(deviation>.12)return null
  return {lines,pitch:avg,strength,confidence:Math.max(0,Math.min(1,(strength-1)/2))}
}
export function detectStashGrid(imageData, options = {}) {
  const {width,height}=imageData
  const xProfile=axisEdgeProfile(imageData,'x',.16,.88)
  const yProfile=axisEdgeProfile(imageData,'y',.12,.92)
  // Stash cells are square: solve both axes together at one shared pitch.
  // Independent searches can mistake repeated icon-art edges for a smaller grid.
  const maxPitch=Math.floor(options.maxPitch ?? Math.min((width-8)/12,(height-8)/5,260,240))
  // The production scanner expects a full-width grid crop; the developer
  // workshop accepts a complete game screenshot where a 43px stash grid
  // occupies only part of the frame.
  const minPitch=Math.ceil(options.minPitch ?? Math.max(width*.80/12,height*.78/5,12))
  let best=null
  for(let pitch=minPitch;pitch<=maxPitch;pitch++){
    const x=detectAxisGridLines(xProfile,13,pitch,pitch)
    const y=detectAxisGridLines(yProfile,6,pitch,pitch)
    if(!x||!y)continue
    const score=x.strength+y.strength
    if(!best||score>best.score)best={x,y,score}
  }
  const x=best?.x,y=best?.y
  if(!x||!y){
    throw new Error("Could not confidently locate a complete square-cell stash grid. Use a full, unobstructed stash screenshot with the grid visible.")
  }
  const cells=[]
  for(let row=0;row<5;row++)for(let col=0;col<12;col++)cells.push({row,col,x:x.lines[col],y:y.lines[row],w:x.lines[col+1]-x.lines[col],h:y.lines[row+1]-y.lines[row]})
  return {cols:12,rows:5,xLines:x.lines,yLines:y.lines,confidenceX:x.confidence,confidenceY:y.confidence,cells}
}
function cellHasContent(imageData,cell) {
  const {data,width}=imageData,left=Math.max(0,Math.floor(cell.x+cell.w*.18)),top=Math.max(0,Math.floor(cell.y+cell.h*.18))
  const right=Math.min(width,Math.ceil(cell.x+cell.w*.82)),bottom=Math.min(imageData.height,Math.ceil(cell.y+cell.h*.82))
  let count=0,sum=0,sumSq=0,saturation=0
  for(let py=top;py<bottom;py+=3)for(let px=left;px<right;px+=3){
    const i=(py*width+px)*4,r=data[i],g=data[i+1],b=data[i+2],l=.299*r+.587*g+.114*b
    sum+=l;sumSq+=l*l;saturation+=Math.max(r,g,b)-Math.min(r,g,b);count++
  }
  if(!count)return false
  const mean=sum/count,variance=Math.max(0,sumSq/count-mean*mean)
  return variance>190||(mean>42&&saturation/count>16)
}
export function assignDetectionsToGrid(imageData,detections,grid) {
  const ordered=[...(detections||[])].sort((a,b)=>(b.score||0)-(a.score||0))
  const matched=new Map(),covered=new Set()
  for(const detection of ordered){
    const index=Number.isInteger(detection.cellIndex)?detection.cellIndex:-1
    if(index<0||index>=grid.cells.length||covered.has(index)||matched.has(index))continue
    const cols=detection.footprint?.cols||1,rows=detection.footprint?.rows||1
    if(cols*rows>1&&detection.status!=='accepted')continue
    const origin=grid.cells[index],row=origin.row,col=origin.col
    if(row+rows>grid.rows||col+cols>grid.cols)continue
    const footprintCells=[]
    for(let r=row;r<row+rows;r++)for(let c=col;c<col+cols;c++)footprintCells.push(r*grid.cols+c)
    if(footprintCells.some(cellIndex=>covered.has(cellIndex)))continue
    const last=grid.cells[footprintCells.at(-1)]
    matched.set(index,{...detection,bounds:{x:origin.x,y:origin.y,w:last.x+last.w-origin.x,h:last.y+last.h-origin.y},footprint:{cols,rows}})
    footprintCells.slice(1).forEach(cellIndex=>covered.add(cellIndex))
  }
  const slots=[]
  for(let index=0;index<grid.cells.length;index++){
    if(covered.has(index))continue
    const cell=grid.cells[index],detection=matched.get(index)
    if(!detection&&!cellHasContent(imageData,cell))continue
    slots.push({id:`${cell.row+1}-${cell.col+1}`,slot:`${cell.row+1}:${cell.col+1}`,itemId:detection?.itemId||'',qty:'',identityConfidence:detection?.score||0,quantityConfidence:0,quantityStatus:'none',quantityRaw:'',status:detection?.status||'unknown',bounds:detection?.bounds||cell,footprint:detection?.footprint||{cols:1,rows:1},matchName:detection?.name||'',candidateName:detection?.candidateName||'',topCandidates:detection?.topCandidates||[],tier:detection?.tier||'',tierConfidence:detection?.tierConfidence||0,diagnosticScore:detection?.score||0,candidateMargin:detection?.margin||0,secondCandidateScore:detection?.secondScore||0})
  }
  return slots
}
export async function recognizeStash({image,items,samples,libraryRecords=[],onProgress}={}) {
  if(!image)throw new Error('Load a stash screenshot first.')
  const manifest=buildRecognitionManifest(items||[],samples||[],libraryRecords||[])
  if(!manifest.length)throw new Error('No saved recognition samples found. Add and save an image crop to a Library item first.')
  onProgress?.('Finding stash grid lines…')
  const imageData=await readScreenshotPixels(image),grid=detectStashGrid(imageData)
  // Only send occupied cells to the matcher. Previously all 60 grid cells
  // were compared against the entire library, including empty slots.
  const occupiedCells=grid.cells.flatMap((cell,cellIndex)=>cellHasContent(imageData,cell)?[{...cell,cellIndex}]:[])
  // Build candidate windows for each footprint represented in the curated
  // library. Multi-cell items are matched as one rectangle, not as fragments.
  const occupiedSet=new Set(occupiedCells.map(cell=>cell.cellIndex))
  const footprints=[...new Map(manifest.map(item=>[`${item.footprintCols||1}x${item.footprintRows||1}`,{cols:item.footprintCols||1,rows:item.footprintRows||1}])).values()]
  const matcherCells=footprints.flatMap(({cols,rows})=>{
    const candidates=[]
    for(let row=0;row<=grid.rows-rows;row++)for(let col=0;col<=grid.cols-cols;col++){
      const origin=row*grid.cols+col,first=grid.cells[origin],last=grid.cells[(row+rows-1)*grid.cols+col+cols-1]
      const covered=Array.from({length:rows},(_,r)=>Array.from({length:cols},(_,c)=>(row+r)*grid.cols+col+c)).flat()
      if(cols*rows>1&&(!occupiedSet.has(origin)||covered.filter(index=>occupiedSet.has(index)).length<Math.max(2,Math.ceil(cols*rows*.5))))continue
      candidates.push({x:first.x,y:first.y,w:last.x+last.w-first.x,h:last.y+last.h-first.y,row,col,cellIndex:origin,footprint:{cols,rows}})
    }
    return candidates
  }).filter(cell=>cell.footprint.cols===1&&cell.footprint.rows===1?occupiedCells.some(item=>item.cellIndex===cell.cellIndex):true)
  onProgress?.(`Matching ${occupiedCells.length} occupied cells and ${matcherCells.length-occupiedCells.length} multi-cell candidate windows against the Library…`)
  const result=await runMatcher({type:'detect',imageData,manifest,cells:matcherCells,settings:{cdnThreshold:.90,minMargin:.12,minCandidateScore:.60}})
  const slots=assignDetectionsToGrid(imageData,result.detections||[],grid)
  // Quantity is read from the original screenshot, never from the cropped
  // library artwork. Run it only for cells with a recognized identity.
  const { readStackQuantity } = await import('./stackQuantity.js')
  await Promise.all(slots.filter(slot=>slot.itemId).map(async slot=>{
    try {
      const quantity=await readStackQuantity(image,{x:slot.bounds.x,y:slot.bounds.y,w:slot.bounds.w,h:slot.bounds.h,cellWidth:slot.bounds.w/(slot.footprint?.cols||1),cellHeight:slot.bounds.h/(slot.footprint?.rows||1)})
      slot.qty=quantity.quantity==null?'':String(quantity.quantity)
      slot.quantityRaw=quantity.raw
      slot.quantityConfidence=quantity.confidence
      slot.quantityStatus=quantity.status
    } catch(error) {
      slot.qty=''
      slot.quantityRaw=''
      slot.quantityConfidence=0
      slot.quantityStatus='error'
      slot.quantityError=error.message||'Quantity OCR unavailable'
    }
  }))
  return {slots,grid:{cols:grid.cols,rows:grid.rows,xLines:grid.xLines,yLines:grid.yLines,confidenceX:grid.confidenceX,confidenceY:grid.confidenceY},matchCount:slots.filter(s=>s.itemId).length,quantityReadCount:slots.filter(s=>s.quantityStatus==='read').length,warning:result.warning,imageWidth:imageData.width,imageHeight:imageData.height}
}
