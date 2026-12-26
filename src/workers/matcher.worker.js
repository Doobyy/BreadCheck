export const DEFAULT_MARGIN = 0.05
export const DEFAULT_THRESHOLDS = Object.freeze({ ingame: 0.93, cdn: 0.82 })
export const DEFAULT_SCALES = Object.freeze([44, 52, 60, 68, 76, 84, 92, 100, 108])

export function iou(a, b) {
  const x1=Math.max(a.x,b.x), y1=Math.max(a.y,b.y), x2=Math.min(a.x+a.w,b.x+b.w), y2=Math.min(a.y+a.h,b.y+b.h)
  const inter=Math.max(0,x2-x1)*Math.max(0,y2-y1)
  return inter/(a.w*a.h+b.w*b.h-inter||1)
}
export function nonMaxSuppression(detections, threshold=0.45) {
  const sorted=[...detections].sort((a,b)=>b.score-a.score), kept=[]
  for (const item of sorted) if (!kept.some(other=>iou(item,other)>threshold)) kept.push(item)
  return kept
}
export function gateCandidate(best, second=0, margin=DEFAULT_MARGIN, threshold=0.93) {
  const gap=best-second
  return { accepted: Number.isFinite(best) && best >= threshold && gap >= margin, margin: gap }
}
export function tieBreakRoman(candidates, margin=DEFAULT_MARGIN, threshold=0.93) {
  const sorted=[...candidates].sort((a,b)=>b.score-a.score)
  if (!sorted.length) return null
  const top=sorted[0], second=sorted[1]
  const sameGroup=Boolean(second && top.romanNumeralGroup && top.romanNumeralGroup===second.romanNumeralGroup)
  const gate=gateCandidate(top.score,second?.score||0,margin,threshold)
  return { ...top, margin:gate.margin, needsReview:!gate.accepted || sameGroup, accepted:gate.accepted && !sameGroup }
}

export function differenceHash(imageData, size=8) {
  const {data,width,height}=imageData, gray=new Float32Array((size+1)*size)
  for(let y=0;y<size;y++) for(let x=0;x<=size;x++) {
    const sx=Math.min(width-1,Math.floor((x+.5)*width/(size+1))), sy=Math.min(height-1,Math.floor((y+.5)*height/size))
    const i=(sy*width+sx)*4
    gray[y*(size+1)+x]=.299*data[i]+.587*data[i+1]+.114*data[i+2]
  }
  let bits=0n, bit=0n
  for(let y=0;y<size;y++) for(let x=0;x<size;x++,bit++) if(gray[y*(size+1)+x]>gray[y*(size+1)+x+1]) bits|=1n<<bit
  return bits.toString(16).padStart(Math.ceil(size*size/4),'0')
}
export function hammingDistance(a,b) {
  let value=BigInt('0x'+a)^BigInt('0x'+b), count=0
  while(value){count++;value&=value-1n}
  return count
}
export function readStackCount() { return 1 }

function grayscale(imageData, outSize=16) {
  const {data,width,height}=imageData, out=new Float32Array(outSize*outSize)
  for(let y=0;y<outSize;y++) for(let x=0;x<outSize;x++){
    const sx=Math.min(width-1,Math.floor((x+.5)*width/outSize)), sy=Math.min(height-1,Math.floor((y+.5)*height/outSize)), i=(sy*width+sx)*4
    out[y*outSize+x]=(.299*data[i]+.587*data[i+1]+.114*data[i+2])/255
  }
  const mean=out.reduce((a,b)=>a+b,0)/out.length
  let norm=0
  for(let i=0;i<out.length;i++){out[i]-=mean;norm+=out[i]*out[i]}
  const scale=Math.sqrt(norm)||1
  for(let i=0;i<out.length;i++)out[i]/=scale
  return out
}
function correlation(a,b) { let score=0; for(let i=0;i<a.length;i++)score+=a[i]*b[i]; return score }
export function rankTemplateCandidates(templates, vector) {
  const byItem = new Map()
  for (const template of templates) {
    const itemId = template.item.id || template.item.itemId
    if (!itemId) continue
    const score = correlation(vector, template.vector)
    const previous = byItem.get(itemId)
    if (!previous || score > previous.score) byItem.set(itemId, { item: template.item, score })
  }
  return [...byItem.values()].sort((a,b)=>b.score-a.score)
}

async function templatePixels(template) {
  if(template.imageData?.data) return template.imageData
  if(typeof OffscreenCanvas==='undefined') return null
  let bitmap
  try {
    if(template.dataUrl){const blob=await (await fetch(template.dataUrl)).blob();bitmap=await createImageBitmap(blob)}
    else if(template.icon || template.url){const response=await fetch(template.icon||template.url);bitmap=await createImageBitmap(await response.blob())}
    else return null
    const canvas=new OffscreenCanvas(16,16),ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.clearRect(0,0,16,16)
    if(Number.isFinite(template.x)&&Number.isFinite(template.y)&&template.w&&template.h) ctx.drawImage(bitmap,template.x,template.y,template.w,template.h,0,0,16,16)
    else ctx.drawImage(bitmap,0,0,16,16)
    return ctx.getImageData(0,0,16,16)
  } catch { return null } finally { bitmap?.close?.() }
}
async function prepareTemplates(manifest) {
  return Promise.all(manifest.map(async item=>{
    const pixels=await templatePixels(item)
    return pixels?{item,vector:grayscale(pixels)}:null
  })).then(items=>items.filter(Boolean))
}
function scanRegion(source, width, height, templates, scales, threshold, margin, region) {
  const candidates=[]
  const stride=4
  for(const size of scales) {
    if(size>width||size>height)continue
    const endX=Math.min(width-size,region.x+region.w-size), endY=Math.min(height-size,region.y+region.h-size)
    for(let y=region.y;y<=endY;y+=stride) for(let x=region.x;x<=endX;x+=stride) {
      const crop=new Uint8ClampedArray(16*16*4)
      for(let ty=0;ty<16;ty++)for(let tx=0;tx<16;tx++){
        const sx=x+Math.min(size-1,Math.floor((tx+.5)*size/16)),sy=y+Math.min(size-1,Math.floor((ty+.5)*size/16)),si=(sy*width+sx)*4,di=(ty*16+tx)*4
        crop[di]=source[si];crop[di+1]=source[si+1];crop[di+2]=source[si+2];crop[di+3]=255
      }
      const vector=grayscale({data:crop,width:16,height:16}), ranked=rankTemplateCandidates(templates,vector)
      const best=ranked[0], second=ranked[1]?.score||0
      if(best && best.score>=threshold*.78) {
        const gate=gateCandidate(best.score,second,margin,threshold)
        candidates.push({itemId:best.item.id||best.item.itemId,name:best.item.name||best.item.id,x,y,w:size,h:size,score:best.score,margin:gate.margin,confidence:best.score,qty:1,status:gate.accepted?'accepted':'review',sourceType:best.item.sourceType||'cdn',romanNumeralGroup:best.item.romanNumeralGroup||null,color:gate.accepted?'#54d69a':'#e6b45b'})
      }
    }
  }
  return candidates
}
async function detect(imageData, manifest=[], settings={}) {
  const {width,height,data}=imageData
  if(!width||!height||!data) return {detections:[],ignoreRegions:[],stashHeaderTemplates:[]}
  const templates=await prepareTemplates(manifest)
  if(!templates.length) return {detections:[],ignoreRegions:[],stashHeaderTemplates:[],warning:'No usable CDN or in-game templates are loaded.'}
  const cdn=templates.filter(t=>(t.item.sourceType||'cdn')==='cdn'), ingame=templates.filter(t=>t.item.sourceType==='ingame')
  const scales=settings.scales||DEFAULT_SCALES
  const region=settings.region || {x:0,y:0,w:width,h:height}
  const found=[
    ...scanRegion(data,width,height,cdn,scales,settings.cdnThreshold??DEFAULT_THRESHOLDS.cdn,settings.minMargin??DEFAULT_MARGIN,region),
    ...scanRegion(data,width,height,ingame,scales,settings.ingameThreshold??DEFAULT_THRESHOLDS.ingame,settings.minMargin??DEFAULT_MARGIN,region)
  ]
  const unique=nonMaxSuppression(found,.45)
  return {detections:unique.map(d=>({...d,needsReview:d.status!=='accepted'})),ignoreRegions:[],stashHeaderTemplates:[]}
}
if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) self.onmessage=async({data})=>{
  if(data.type==='detect') {
    try { self.postMessage({type:'result',requestId:data.requestId,result:await detect(data.imageData,data.manifest,data.settings||{})}) }
    catch(error){self.postMessage({type:'error',requestId:data.requestId,error:error.message})}
  }
}
