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
function nativeRGB(imageData){const {data,width,height}=imageData,values=new Float32Array(width*height*3);for(let i=0,p=0;i<width*height;i++,p+=4){values[i*3]=data[p]/255;values[i*3+1]=data[p+1]/255;values[i*3+2]=data[p+2]/255}return values}
function normalizeVector(values){const mean=values.reduce((a,b)=>a+b,0)/values.length,out=new Float32Array(values.length);let norm=0;for(let i=0;i<values.length;i++){out[i]=values[i]-mean;norm+=out[i]*out[i]}const scale=Math.sqrt(norm)||1;for(let i=0;i<out.length;i++)out[i]/=scale;return out}
function correlation(a,b){let score=0;for(let i=0;i<a.length;i++)score+=a[i]*b[i];return score}
export function rankTemplateCandidates(templates,vector){const byItem=new Map();for(const template of templates){const itemId=template.item.itemId||template.item.id;if(!itemId)continue;const score=correlation(vector,template.vector),previous=byItem.get(itemId);if(!previous||score>previous.score)byItem.set(itemId,{item:template.item,score})}return [...byItem.values()].sort((a,b)=>b.score-a.score)}
async function templatePixels(template){if(template.imageData?.data)return template.imageData;if(typeof OffscreenCanvas==='undefined')return null;let bitmap;try{if(template.dataUrl){const blob=await(await fetch(template.dataUrl)).blob();bitmap=await createImageBitmap(blob)}else if(template.icon||template.url){const response=await fetch(template.icon||template.url);bitmap=await createImageBitmap(await response.blob())}else return null;const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);return ctx.getImageData(0,0,bitmap.width,bitmap.height)}catch{return null}finally{bitmap?.close?.()}}
async function prepareTemplates(manifest,cells=[]){
  const averageWidth=cells.length?cells.reduce((sum,cell)=>sum+cell.w,0)/cells.length:64
  const averageHeight=cells.length?cells.reduce((sum,cell)=>sum+cell.h,0)/cells.length:64
  const targetSize=Math.max(12,Math.round(Math.min(averageWidth,averageHeight)*.72))
  return Promise.all(manifest.map(async item=>{
    let pixels=await templatePixels(item)
    if(!pixels||pixels.width<6||pixels.height<6)return null
    // Ninja artwork is a catalogue icon, not a stash-cell crop. Fit it to the
    // in-game icon footprint before matching so transparent/padded CDN canvases
    // do not exceed the detected cell or dominate the comparison.
    if(item.sourceType==='poe.ninja-cdn'){
      const scale=Math.min(targetSize/pixels.width,targetSize/pixels.height)
      const width=Math.max(6,Math.round(pixels.width*scale)),height=Math.max(6,Math.round(pixels.height*scale))
      if(width!==pixels.width||height!==pixels.height){
        const canvas=new OffscreenCanvas(width,height),context=canvas.getContext('2d',{willReadFrequently:true})
        const bitmap=await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.data),pixels.width,pixels.height))
        context.drawImage(bitmap,0,0,width,height);bitmap.close?.()
        pixels=context.getImageData(0,0,width,height)
      }
    }
    return {item,width:pixels.width,height:pixels.height,vector:normalizeVector(nativeRGB(pixels))}
  })).then(items=>items.filter(Boolean))
}
function scanExactScale(data,width,cell,template){const left=Math.max(0,Math.ceil(cell.x)),top=Math.max(0,Math.ceil(cell.y)),right=Math.min(width,Math.floor(cell.x+cell.w)),bottom=Math.floor(cell.y+cell.h),tw=template.width,th=template.height;if(tw>right-left||th>bottom-top)return -1;let best=-1;const n=tw*th*3,templateMean=template.vector.reduce((a,b)=>a+b,0)/n;for(let y=top;y<=bottom-th;y++)for(let x=left;x<=right-tw;x++){let sum=0,sumSq=0,dot=0,k=0;for(let ty=0;ty<th;ty++)for(let tx=0;tx<tw;tx++){const p=((y+ty)*width+x+tx)*4;for(let c=0;c<3;c++){const value=data[p+c]/255,ref=template.vector[k++];sum+=value;sumSq+=value*value;dot+=value*ref}}const mean=sum/n,norm=Math.sqrt(Math.max(1e-12,sumSq-sum*sum/n)),score=(dot-mean*template.vector.reduce((a,b)=>a+b,0))/norm;if(score>best)best=score}return best}
function matchCell(data,width,cell,index,templates,threshold,margin){const ranked=[];for(const template of templates){const score=scanExactScale(data,width,cell,template);if(score>=0)ranked.push({item:template.item,score})}ranked.sort((a,b)=>b.score-a.score);const best=ranked[0],second=ranked[1]?.score||0;if(!best||best.score<threshold*.82)return null;const gate=gateCandidate(best.score,second,margin,threshold),sameVariantGroup=ranked.some((candidate,i)=>i>0&&best.item.romanNumeralGroup&&candidate.item.romanNumeralGroup===best.item.romanNumeralGroup),requiresReview=Boolean(best.item.requiresVariantReview||sameVariantGroup);return {itemId:best.item.itemId||best.item.id,name:best.item.name||best.item.id,cellIndex:index,score:best.score,margin:gate.margin,status:gate.accepted&&!requiresReview?'accepted':'review',sourceType:best.item.sourceType||'library-native-scale',romanNumeralGroup:best.item.romanNumeralGroup||null,requiresVariantReview:requiresReview}}
async function detect(imageData,manifest=[],cells=[],settings={}){const {width,height,data}=imageData;if(!width||!height||!data)return {detections:[]};const templates=await prepareTemplates(manifest,cells);if(!templates.length)return {detections:[],warning:'No usable saved Library samples could be decoded.'};const detections=[];for(let index=0;index<cells.length;index++){const match=matchCell(data,width,cells[index],index,templates,settings.cdnThreshold??.76,settings.minMargin??DEFAULT_MARGIN);if(match)detections.push(match)}return {detections}}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)self.onmessage=async({data})=>{if(data.type==='detect')try{self.postMessage({type:'result',requestId:data.requestId,result:await detect(data.imageData,data.manifest,data.cells,data.settings||{})})}catch(error){self.postMessage({type:'error',requestId:data.requestId,error:error.message})}}
