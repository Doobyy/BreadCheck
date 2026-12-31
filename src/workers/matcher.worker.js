export const DEFAULT_MARGIN=.05
export const DEFAULT_THRESHOLDS=Object.freeze({ingame:.93,cdn:.82})
export const DEFAULT_SCALES=Object.freeze([44,52,60,68,76,84,92,100,108])
export function iou(a,b){const x1=Math.max(a.x,b.x),y1=Math.max(a.y,b.y),x2=Math.min(a.x+a.w,b.x+b.w),y2=Math.min(a.y+a.h,b.y+b.h),inter=Math.max(0,x2-x1)*Math.max(0,y2-y1);return inter/(a.w*a.h+b.w*b.h-inter||1)}
export function nonMaxSuppression(detections,threshold=.45){const sorted=[...detections].sort((a,b)=>b.score-a.score),kept=[];for(const item of sorted)if(!kept.some(other=>iou(item,other)>threshold))kept.push(item);return kept}
export function gateCandidate(best,second=0,margin=DEFAULT_MARGIN,threshold=.93){const gap=best-second;return {accepted:Number.isFinite(best)&&best>=threshold&&gap>=margin,margin:gap}}
export function tieBreakRoman(candidates,margin=DEFAULT_MARGIN,threshold=.93){const sorted=[...candidates].sort((a,b)=>b.score-a.score);if(!sorted.length)return null;const top=sorted[0],second=sorted[1],sameGroup=Boolean(second&&top.romanNumeralGroup&&top.romanNumeralGroup===second.romanNumeralGroup),gate=gateCandidate(top.score,second?.score||0,margin,threshold);return {...top,margin:gate.margin,needsReview:!gate.accepted||sameGroup,accepted:gate.accepted&&!sameGroup}}
export function differenceHash(imageData,size=8){const {data,width,height}=imageData,gray=new Float32Array((size+1)*size);for(let y=0;y<size;y++)for(let x=0;x<=size;x++){const sx=Math.min(width-1,Math.floor((x+.5)*width/(size+1))),sy=Math.min(height-1,Math.floor((y+.5)*height/size)),i=(sy*width+sx)*4;gray[y*(size+1)+x]=.299*data[i]+.587*data[i+1]+.114*data[i+2]}let bits=0n,bit=0n;for(let y=0;y<size;y++)for(let x=0;x<size;x++,bit++)if(gray[y*(size+1)+x]>gray[y*(size+1)+x+1])bits|=1n<<bit;return bits.toString(16).padStart(Math.ceil(size*size/4),'0')}
export function hammingDistance(a,b){let value=BigInt('0x'+a)^BigInt('0x'+b),count=0;while(value){count++;value&=value-1n}return count}
export function readStackCount(){return null}

// Compact descriptors avoid exhaustive pixel-by-pixel sliding-window matching.
// The original image dimensions are retained for user crops; only their sampled
// descriptor is compact. Ninja catalogue artwork is physically fitted to the
// detected cell's icon area before its descriptor is made.
const DESCRIPTOR_SIDE=12
const pixelCache=new Map()
let preparedCacheKey='',preparedCache=[]
async function mapLimit(items,limit,fn){
  const results=new Array(items.length);let next=0
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;results[index]=await fn(items[index])}})
  await Promise.all(workers);return results
}
function normalizeVector(values){let mean=0;for(let i=0;i<values.length;i++)mean+=values[i];mean/=values.length;const out=new Float32Array(values.length);let norm=0;for(let i=0;i<values.length;i++){out[i]=values[i]-mean;norm+=out[i]*out[i]}const scale=Math.sqrt(norm)||1;for(let i=0;i<out.length;i++)out[i]/=scale;return out}
function sampleLuma(imageData,u,v,region={x:0,y:0,width:imageData.width,height:imageData.height}){
  const x=Math.min(imageData.width-1,Math.max(0,Math.round(region.x+u*(region.width-1)))),y=Math.min(imageData.height-1,Math.max(0,Math.round(region.y+v*(region.height-1)))),i=(y*imageData.width+x)*4,d=imageData.data
  return (.299*d[i]+.587*d[i+1]+.114*d[i+2])/255
}
function normalizeFeature(values){let mean=0;for(const value of values)mean+=value;mean/=Math.max(1,values.length);const centered=values.map(value=>value-mean),norm=Math.sqrt(centered.reduce((sum,value)=>sum+value*value,0))||1;return centered.map(value=>value/norm)}
// Mask the Arabic stack-count and Roman-tier corner from the base-artwork
// descriptor. Tier is evaluated independently from its own bottom-right ROI.
function sampleRgb(imageData,u,v,region={x:0,y:0,width:imageData.width,height:imageData.height}){
  const x=Math.min(imageData.width-1,Math.max(0,Math.round(region.x+u*(region.width-1)))),y=Math.min(imageData.height-1,Math.max(0,Math.round(region.y+v*(region.height-1)))),i=(y*imageData.width+x)*4,d=imageData.data
  const alpha=(d[i+3]??255)/255
  // Composite any remaining transparency against the approximate in-game
  // stash background rather than treating transparent RGB as black.
  return [0,1,2].map(channel=>((d[i+channel]||0)*alpha+[13,17,35][channel]*(1-alpha))/255)
}
// Hybrid descriptor: luminance structure plus two opponent-colour channels
// and edge strength. This retains colour cues that the previous grayscale-only
// matcher discarded, while remaining compact and inexpensive to compare.
export function describeIcon(imageData,region={x:0,y:0,width:imageData.width,height:imageData.height}){
  const side=16,points=[]
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const u=.06+.88*(x+.5)/side,v=.06+.88*(y+.5)/side
    if((u<.42&&v<.42)||(u>.58&&v>.58))continue
    points.push({u,v})
  }
  const rgb=points.map(({u,v})=>sampleRgb(imageData,u,v,region))
  const luminance=rgb.map(([r,g,b])=>.299*r+.587*g+.114*b)
  const redGreen=rgb.map(([r,g])=>r-g)
  const blueYellow=rgb.map(([r,g,b])=>b-(r+g)/2)
  const edges=points.map(({u,v})=>{
    const left=sampleRgb(imageData,Math.max(.01,u-.025),v,region),right=sampleRgb(imageData,Math.min(.99,u+.025),v,region)
    const up=sampleRgb(imageData,u,Math.max(.01,v-.025),region),down=sampleRgb(imageData,u,Math.min(.99,v+.025),region)
    const dx=.299*(right[0]-left[0])+.587*(right[1]-left[1])+.114*(right[2]-left[2])
    const dy=.299*(down[0]-up[0])+.587*(down[1]-up[1])+.114*(down[2]-up[2])
    return Math.hypot(dx,dy)
  })
  const channels=[
    {values:luminance,weight:.24},
    {values:redGreen,weight:.20},
    {values:blueYellow,weight:.20},
    {values:edges,weight:.36}
  ]
  const normalized=channels.map(channel=>normalizeFeature(channel.values))
  const out=new Float32Array(normalized.reduce((sum,channel)=>sum+channel.length,0))
  let offset=0
  for(let channel=0;channel<normalized.length;channel++){
    const values=normalized[channel],scale=Math.sqrt(channels[channel].weight)
    for(let i=0;i<values.length;i++)out[offset++]=values[i]*scale
  }
  // Some artwork has little or no variation in one or more channels (for
  // example, grayscale icons have zero opponent-colour energy). Normalize the
  // concatenated descriptor as well, otherwise its self-similarity is below 1
  // and valid matches can never reach the configured confidence threshold.
  let norm=0
  for(let i=0;i<out.length;i++)norm+=out[i]*out[i]
  norm=Math.sqrt(norm)||1
  for(let i=0;i<out.length;i++)out[i]/=norm
  return out
}
function descriptor(imageData,x=0,y=0,width=imageData.width,height=imageData.height){return describeIcon(imageData,{x,y,width,height})}
function correlation(a,b){let score=0;for(let i=0;i<a.length;i++)score+=a[i]*b[i];return score}
function canonicalCandidateKey(item){
  // Collapse records with the same visible identity while preserving variant
  // and tier distinctions. Internal IDs are also compared as aliases below.
  const name=String(item.name||item.baseType||item.itemId||item.id||'').trim().toLowerCase().replace(/\s+/g,' ')
  const variant=String(item.variant||'').trim().toLowerCase().replace(/\s+/g,' ')
  const tier=item.tier??''
  return [name,variant,tier].join('|')
}
function sameCandidateIdentity(a,b){
  const aId=String(a?.itemId||a?.id||''),bId=String(b?.itemId||b?.id||'')
  return Boolean((aId&&bId&&aId===bId)||canonicalCandidateKey(a)===canonicalCandidateKey(b))
}
function findCandidateEntry(map,item){
  for(const [key,value] of map)if(sameCandidateIdentity(value.item,item))return [key,value]
  return null
}
export function rankTemplateCandidates(templates,vector){const byItem=new Map();for(const template of templates){const item=template.item,key=canonicalCandidateKey(item);if(!key)continue;const score=correlation(vector,template.vector),entry=findCandidateEntry(byItem,item),previous=entry?.[1];if(!previous||score>previous.score)byItem.set(entry?.[0]||key,{item,score})}return [...byItem.values()].sort((a,b)=>b.score-a.score)}
async function templatePixels(template){
  const source=template.dataUrl||template.icon||template.url
  if(!source||typeof OffscreenCanvas==='undefined')return null
  // Many Ninja listings intentionally share one CDN icon. Cache by source URL,
  // not item ID, so the shared image is downloaded and decoded only once.
  const key=source
  if(pixelCache.has(key))return pixelCache.get(key)
  const loading=(async()=>{
    let bitmap
    try{
      const response=await fetch(source)
      if(!response.ok)throw new Error('Image fetch failed')
      bitmap=await createImageBitmap(await response.blob())
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(bitmap,0,0)
      return ctx.getImageData(0,0,bitmap.width,bitmap.height)
    }finally{bitmap?.close?.()}
  })()
  pixelCache.set(key,loading)
  try{
    const pixels=await loading
    if(pixelCache.size>700)pixelCache.delete(pixelCache.keys().next().value)
    return pixels
  }catch{pixelCache.delete(key);return null}
}
export function trimTabletRecognitionPixels(pixels){
  // Older saved Ninja tablet records contain the standard-width crop. Trim
  // only its right edge to the tablet artwork ratio; already-trimmed crops
  // remain untouched. The left/top anchor therefore stays identical to the
  // Library Builder and the scanner's curated-library patch rectangle.
  if(!pixels?.width||!pixels?.height||pixels.width/pixels.height<=1.1)return pixels
  const targetWidth=Math.max(6,Math.round(pixels.height*23/26))
  if(targetWidth>=pixels.width)return pixels
  const data=new Uint8ClampedArray(targetWidth*pixels.height*4)
  for(let y=0;y<pixels.height;y++){
    const from=y*pixels.width*4,to=y*targetWidth*4
    data.set(pixels.data.subarray(from,from+targetWidth*4),to)
  }
  return {width:targetWidth,height:pixels.height,data}
}
function fitPixels(pixels,width,height){
  // Trim transparent CDN padding before fitting; preserve a small halo margin.
  let left=pixels.width,top=pixels.height,right=-1,bottom=-1
  for(let y=0;y<pixels.height;y++)for(let x=0;x<pixels.width;x++)if(pixels.data[(y*pixels.width+x)*4+3]>20){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y)}
  if(right<left||bottom<top){left=0;top=0;right=pixels.width-1;bottom=pixels.height-1}
  const pad=Math.max(1,Math.round(Math.max(right-left+1,bottom-top+1)*.035))
  left=Math.max(0,left-pad);top=Math.max(0,top-pad);right=Math.min(pixels.width-1,right+pad);bottom=Math.min(pixels.height-1,bottom+pad)
  const cropWidth=right-left+1,cropHeight=bottom-top+1
  const source=new OffscreenCanvas(pixels.width,pixels.height),sourceCtx=source.getContext('2d')
  sourceCtx.putImageData(pixels,0,0)
  const target=new OffscreenCanvas(width,height),ctx=target.getContext('2d',{willReadFrequently:true})
  ctx.clearRect(0,0,width,height)
  // Ninja icons are transparent; composite onto the approximate in-game stash background.
  ctx.fillStyle='rgb(13,17,35)';ctx.fillRect(0,0,width,height)
  const scale=Math.min(width/cropWidth,height/cropHeight),drawWidth=Math.max(1,Math.round(cropWidth*scale)),drawHeight=Math.max(1,Math.round(cropHeight*scale))
  ctx.drawImage(source,left,top,cropWidth,cropHeight,(width-drawWidth)/2,(height-drawHeight)/2,drawWidth,drawHeight)
  return ctx.getImageData(0,0,width,height)
}
export function classifyRomanTier(imageData,cell){
  // Detect the small bright Roman strokes in the bottom-right tier badge.
  // Return null rather than guessing when the evidence is weak or obscured.
  const {data,width,height}=imageData,x0=Math.max(0,Math.floor(cell.x+cell.w*.73)),x1=Math.min(width,Math.ceil(cell.x+cell.w*.96)),y0=Math.max(0,Math.floor(cell.y+cell.h*.73)),y1=Math.min(height,Math.ceil(cell.y+cell.h*.96))
  const rw=x1-x0,rh=y1-y0;if(rw<5||rh<5)return null
  const mask=new Uint8Array(rw*rh)
  for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){const i=((y0+y)*width+x0+x)*4,r=data[i],g=data[i+1],b=data[i+2],max=Math.max(r,g,b),min=Math.min(r,g,b);mask[y*rw+x]=(max>155&&r>g*.82&&g>b*.72&&max-min>18)?1:0}
  const seen=new Uint8Array(mask.length),strokes=[]
  for(let i=0;i<mask.length;i++){if(!mask[i]||seen[i])continue;const stack=[i];seen[i]=1;let minX=rw,minY=rh,maxX=0,maxY=0,area=0
    while(stack.length){const p=stack.pop(),x=p%rw,y=Math.floor(p/rw);area++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)
      for(let yy=Math.max(0,y-1);yy<=Math.min(rh-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(rw-1,x+1);xx++){const q=yy*rw+xx;if(mask[q]&&!seen[q]){seen[q]=1;stack.push(q)}}}
    const cw=maxX-minX+1,ch=maxY-minY+1
    if(area>=2&&area<=Math.max(28,rw*rh*.18)&&ch>=rh*.22&&ch>=cw*1.15)strokes.push({x:(minX+maxX)/2,area})
  }
  strokes.sort((a,b)=>a.x-b.x)
  // Merge nearby fragments belonging to the same numeral stroke.
  const groups=[];for(const stroke of strokes){const last=groups.at(-1);if(last&&stroke.x-last.at(-1).x<Math.max(2,rw*.12))last.push(stroke);else groups.push([stroke])}
  const count=groups.length
  if(count===2)return {tier:2,label:'II',confidence:.72}
  if(count===3)return {tier:3,label:'III',confidence:.72}
  if(count===0)return {tier:1,label:'Base',confidence:.60}
  return null
}
function tierFromVariant(variant){const value=String(variant||'').toLowerCase();if(/perfect|\biii\b|tier\s*3/.test(value))return 3;if(/greater|\bii\b|tier\s*2/.test(value))return 2;if(!value||/base|normal|standard|\bi\b/.test(value))return 1;return null}

function getCacheKey(manifest,cells){
  const w=cells.length?Math.round(cells.reduce((s,c)=>s+c.w,0)/cells.length):0
  const h=cells.length?Math.round(cells.reduce((s,c)=>s+c.h,0)/cells.length):0
  return w+'x'+h+'|'+manifest.map(item=>[item.id,item.itemId,item.sourceType,item.tabletCrop?'tablet':'standard',item.icon||'',item.dataUrl?.length||0].join(':')).join('|')
}
async function prepareTemplates(manifest,cells=[]){
  const cacheKey=getCacheKey(manifest,cells)
  if(cacheKey===preparedCacheKey)return preparedCache
  const singleCells=cells.filter(cell=>(cell.footprint?.cols||1)===1&&(cell.footprint?.rows||1)===1)
  const scaleCells=singleCells.length?singleCells:cells
  const averageWidth=scaleCells.length?scaleCells.reduce((sum,cell)=>sum+cell.w,0)/scaleCells.length:64
  const averageHeight=scaleCells.length?scaleCells.reduce((sum,cell)=>sum+cell.h,0)/scaleCells.length:64
  const targetWidth=Math.max(12,Math.round(averageWidth*.76)),targetHeight=Math.max(12,Math.round(averageHeight*.76))
  const prepared=await mapLimit(manifest,8,async item=>{
    let pixels=await templatePixels(item)
    if(!pixels||pixels.width<6||pixels.height<6)return null
    if(item.tabletCrop)pixels=trimTabletRecognitionPixels(pixels)
    // Only Ninja CDN artwork is resized. User-created crops remain at their
    // exact captured pixel dimensions and are compared at native 1:1 scale.
    if(item.sourceType==='poe.ninja-cdn'){
      pixels=fitPixels(pixels,targetWidth,targetHeight)
    }
    return {item,width:pixels.width,height:pixels.height,vector:descriptor(pixels)}
  })
  const usable=prepared.filter(Boolean)
  preparedCacheKey=cacheKey
  preparedCache=usable
  return usable
}
export function getTemplatePatchRect(cell, templateWidth, templateHeight, sourceType='') {
  // Library Builder crops are not centered: they always start 3px inside the
  // left border and 14px below the top border. Tablet crops only shorten the
  // right edge further, so their narrower templates must keep this same
  // top-left anchor instead of being re-centered in the stash cell.
  if(sourceType==='curated-library') return {
    x:Math.round(cell.x+3), y:Math.round(cell.y+14),
    w:templateWidth, h:templateHeight
  }
  return {
    x:Math.round(cell.x+(cell.w-templateWidth)/2),
    y:Math.round(cell.y+(cell.h-templateHeight)/2),
    w:templateWidth, h:templateHeight
  }
}
function matchCell(data,width,height,cell,index,groups,threshold,margin,settingsCandidateFloor=.42){
  const bestByItem=new Map()
  const maxDx=Math.max(1,Math.round(cell.w*.055)),maxDy=Math.max(1,Math.round(cell.h*.055))
  const offsets=[[0,0],[-maxDx,0],[maxDx,0],[0,-maxDy],[0,maxDy]]
  const patch={data,width,height}
  for(const group of groups){
    const {tw,th,templates,anchor}=group
    if(tw>cell.w||th>cell.h)continue
    const base=getTemplatePatchRect(cell,tw,th,anchor)
    // Compute screenshot descriptors at the same crop anchor used when the
    // template was created. Centering a right-trimmed Tablet crop shifts it
    // horizontally and vertically, making unrelated catalogue icons win.
    const patches=[]
    for(const [dx,dy] of offsets){
      const x=base.x+dx,y=base.y+dy
      if(x>=0&&y>=0&&x+tw<=width&&y+th<=height)patches.push(descriptor(patch,x,y,tw,th))
    }
    if(!patches.length)continue
    for(const template of templates){
      let score=-1
      for(const vector of patches){const candidate=correlation(template.vector,vector);if(candidate>score)score=candidate}
      const key=canonicalCandidateKey(template.item),entry=findCandidateEntry(bestByItem,template.item),previous=entry?.[1]
      if(!previous||score>previous.score)bestByItem.set(entry?.[0]||key,{item:template.item,score})
    }
  }
  const ranked=[...bestByItem.values()].sort((a,b)=>b.score-a.score)
  const best=ranked[0]
  if(!best)return null
  const family=best.item.romanNumeralGroup
  const siblings=family?ranked.filter(candidate=>candidate.item.romanNumeralGroup===family):[best]
  // Tier siblings share artwork, so they must not compete against one another
  // in the identity margin. Compare the winning family against other families.
  const second=ranked.find(candidate=>!family||candidate.item.romanNumeralGroup!==family)?.score||0
  const gate=gateCandidate(best.score,second,margin,threshold)
  const tierResult=classifyRomanTier(patch,cell)
  const tierCandidates=siblings.filter(candidate=>candidate.item.tier===tierResult?.tier)
  const selected=tierResult&&tierCandidates.length===1?tierCandidates[0]:best
  const ambiguousTier=siblings.length>1&&(!tierResult||tierCandidates.length!==1)
  const requiresReview=Boolean(ambiguousTier||best.item.requiresVariantReview)
  // Never publish an unverified candidate as an identified stash item.
  // A rejected guess is more harmful than an unrecognized cell in a valuation tool.
  const topCandidates=ranked.slice(0,5).map(candidate=>({name:candidate.item.name||candidate.item.id,itemId:candidate.item.itemId||candidate.item.id,score:candidate.score,sourceType:candidate.item.sourceType||'unknown',romanNumeralGroup:candidate.item.romanNumeralGroup||null,tier:candidate.item.tier||null}));
  if(!gate.accepted||requiresReview||best.score<settingsCandidateFloor)return {cellIndex:Number.isInteger(cell.cellIndex)?cell.cellIndex:index,candidateName:selected.item.name||selected.item.id,candidateItemId:selected.item.itemId||selected.item.id,score:best.score,secondScore:second,margin:gate.margin,topCandidates,status:'review',footprint:{cols:best.item.footprintCols||1,rows:best.item.footprintRows||1},tier:tierResult?.label||'Unknown',tierConfidence:tierResult?.confidence||0,romanNumeralGroup:family||null}
  return {itemId:selected.item.itemId||selected.item.id,name:selected.item.name||selected.item.id,cellIndex:Number.isInteger(cell.cellIndex)?cell.cellIndex:index,score:best.score,margin:gate.margin,status:'accepted',footprint:{cols:selected.item.footprintCols||1,rows:selected.item.footprintRows||1},sourceType:selected.item.sourceType||'library-native-scale',romanNumeralGroup:family||null,tier:tierResult?.label||'Unknown',tierConfidence:tierResult?.confidence||0}
}
async function detect(imageData,manifest=[],cells=[],settings={}){
  const {width,height,data}=imageData
  if(!width||!height||!data)return {detections:[]}
  const templates=await prepareTemplates(manifest,cells)
  if(!templates.length)return {detections:[],warning:'No usable Library images could be decoded.'}
  const grouped=new Map()
  for(const template of templates){
    const anchor=template.item.sourceType==='curated-library'?'curated-library':'center'
    const key=template.width+'x'+template.height+':'+anchor
    if(!grouped.has(key))grouped.set(key,{tw:template.width,th:template.height,anchor,templates:[]})
    grouped.get(key).templates.push(template)
  }
  const groups=[...grouped.values()]
  const detections=[]
  for(let index=0;index<cells.length;index++){
    const match=matchCell(data,width,height,cells[index],index,groups,settings.cdnThreshold??.68,settings.minMargin??.08,settings.minCandidateScore??.42)
    if(match)detections.push(match)
  }
  return {detections}
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)self.onmessage=async({data})=>{
  if(data.type!=='detect')return
  try{self.postMessage({type:'result',requestId:data.requestId,result:await detect(data.imageData,data.manifest,data.cells,data.settings||{})})}
  catch(error){self.postMessage({type:'error',requestId:data.requestId,error:error.message})}
}
