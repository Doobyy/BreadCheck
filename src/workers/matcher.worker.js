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
function descriptor(imageData,x=0,y=0,width=imageData.width,height=imageData.height){const {data}=imageData,side=DESCRIPTOR_SIDE,values=new Float32Array(side*side*3);let p=0;for(let gy=0;gy<side;gy++)for(let gx=0;gx<side;gx++){const sx=Math.min(imageData.width-1,Math.max(0,Math.floor(x+(gx+.5)*width/side))),sy=Math.min(imageData.height-1,Math.max(0,Math.floor(y+(gy+.5)*height/side))),i=(sy*imageData.width+sx)*4;values[p++]=data[i]/255;values[p++]=data[i+1]/255;values[p++]=data[i+2]/255}return normalizeVector(values)}
function correlation(a,b){let score=0;for(let i=0;i<a.length;i++)score+=a[i]*b[i];return score}
export function rankTemplateCandidates(templates,vector){const byItem=new Map();for(const template of templates){const itemId=template.item.itemId||template.item.id;if(!itemId)continue;const score=correlation(vector,template.vector),previous=byItem.get(itemId);if(!previous||score>previous.score)byItem.set(itemId,{item:template.item,score})}return [...byItem.values()].sort((a,b)=>b.score-a.score)}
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
function fitPixels(pixels,width,height){
  // Fit artwork inside one fixed-size target, preserving aspect ratio.
  // A fixed output size keeps the entire Ninja catalogue in one matcher group.
  const source=new OffscreenCanvas(pixels.width,pixels.height),sourceCtx=source.getContext('2d')
  sourceCtx.putImageData(pixels,0,0)
  const target=new OffscreenCanvas(width,height),ctx=target.getContext('2d',{willReadFrequently:true})
  ctx.clearRect(0,0,width,height)
  const scale=Math.min(width/pixels.width,height/pixels.height)
  const drawWidth=Math.max(1,Math.round(pixels.width*scale)),drawHeight=Math.max(1,Math.round(pixels.height*scale))
  ctx.drawImage(source,(width-drawWidth)/2,(height-drawHeight)/2,drawWidth,drawHeight)
  return ctx.getImageData(0,0,width,height)
}
function getCacheKey(manifest,cells){
  const w=cells.length?Math.round(cells.reduce((s,c)=>s+c.w,0)/cells.length):0
  const h=cells.length?Math.round(cells.reduce((s,c)=>s+c.h,0)/cells.length):0
  return w+'x'+h+'|'+manifest.map(item=>[item.id,item.itemId,item.sourceType,item.icon||'',item.dataUrl?.length||0].join(':')).join('|')
}
async function prepareTemplates(manifest,cells=[]){
  const cacheKey=getCacheKey(manifest,cells)
  if(cacheKey===preparedCacheKey)return preparedCache
  const averageWidth=cells.length?cells.reduce((sum,cell)=>sum+cell.w,0)/cells.length:64
  const averageHeight=cells.length?cells.reduce((sum,cell)=>sum+cell.h,0)/cells.length:64
  const targetWidth=Math.max(12,Math.round(averageWidth*.76)),targetHeight=Math.max(12,Math.round(averageHeight*.76))
  const prepared=await mapLimit(manifest,8,async item=>{
    let pixels=await templatePixels(item)
    if(!pixels||pixels.width<6||pixels.height<6)return null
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
function matchCell(data,width,height,cell,index,groups,threshold,margin){
  const ranked=[]
  const maxDx=Math.max(1,Math.round(cell.w*.055)),maxDy=Math.max(1,Math.round(cell.h*.055))
  const offsets=[[0,0],[-maxDx,0],[maxDx,0],[0,-maxDy],[0,maxDy]]
  const patch={data,width,height}
  for(const group of groups){
    const {tw,th,templates}=group
    if(tw>cell.w||th>cell.h)continue
    const centerX=Math.round(cell.x+(cell.w-tw)/2),centerY=Math.round(cell.y+(cell.h-th)/2)
    // Compute each screenshot patch descriptor once per image size, then
    // reuse it for every catalogue entry with those dimensions.
    const patches=[]
    for(const [dx,dy] of offsets){
      const x=centerX+dx,y=centerY+dy
      if(x>=0&&y>=0&&x+tw<=width&&y+th<=height)patches.push(descriptor(patch,x,y,tw,th))
    }
    if(!patches.length)continue
    for(const template of templates){
      let score=-1
      for(const vector of patches){const candidate=correlation(template.vector,vector);if(candidate>score)score=candidate}
      ranked.push({item:template.item,score})
    }
  }
  ranked.sort((a,b)=>b.score-a.score)
  const best=ranked[0],second=ranked[1]?.score||0
  if(!best||best.score<.80)return null
  const gate=gateCandidate(best.score,second,margin,threshold)
  const sameVariantGroup=ranked.some((candidate,i)=>i>0&&best.item.romanNumeralGroup&&candidate.item.romanNumeralGroup===best.item.romanNumeralGroup)
  const requiresReview=Boolean(best.item.requiresVariantReview||sameVariantGroup)
  return {itemId:best.item.itemId||best.item.id,name:best.item.name||best.item.id,cellIndex:Number.isInteger(cell.cellIndex)?cell.cellIndex:index,score:best.score,margin:gate.margin,status:gate.accepted&&!requiresReview?'accepted':'review',sourceType:best.item.sourceType||'library-native-scale',romanNumeralGroup:best.item.romanNumeralGroup||null,requiresVariantReview:requiresReview}
}
async function detect(imageData,manifest=[],cells=[],settings={}){
  const {width,height,data}=imageData
  if(!width||!height||!data)return {detections:[]}
  const templates=await prepareTemplates(manifest,cells)
  if(!templates.length)return {detections:[],warning:'No usable Library images could be decoded.'}
  const grouped=new Map()
  for(const template of templates){
    const key=template.width+'x'+template.height
    if(!grouped.has(key))grouped.set(key,{tw:template.width,th:template.height,templates:[]})
    grouped.get(key).templates.push(template)
  }
  const groups=[...grouped.values()]
  const detections=[]
  for(let index=0;index<cells.length;index++){
    const match=matchCell(data,width,height,cells[index],index,groups,settings.cdnThreshold??.76,settings.minMargin??DEFAULT_MARGIN)
    if(match)detections.push(match)
  }
  return {detections}
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)self.onmessage=async({data})=>{
  if(data.type!=='detect')return
  try{self.postMessage({type:'result',requestId:data.requestId,result:await detect(data.imageData,data.manifest,data.cells,data.settings||{})})}
  catch(error){self.postMessage({type:'error',requestId:data.requestId,error:error.message})}
}
