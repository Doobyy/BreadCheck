export const DEFAULT_MARGIN = 0.04
export function iou(a, b) { const x1=Math.max(a.x,b.x), y1=Math.max(a.y,b.y), x2=Math.min(a.x+a.w,b.x+b.w), y2=Math.min(a.y+a.h,b.y+b.h); const inter=Math.max(0,x2-x1)*Math.max(0,y2-y1); return inter/(a.w*a.h+b.w*b.h-inter||1) }
export function nonMaxSuppression(detections, threshold=0.45) { return [...detections].sort((a,b)=>b.score-a.score).filter((item,_,all)=>!all.some(other=>other!==item && other.score>item.score && iou(item,other)>threshold)) }
export function gateCandidate(best, second=0, margin=DEFAULT_MARGIN) { return { accepted: best >= 0.95 && best-second >= margin, margin: best-second } }
export function tieBreakRoman(candidates, margin=DEFAULT_MARGIN) { const sorted=[...candidates].sort((a,b)=>b.score-a.score); if (!sorted.length) return null; const top=sorted[0], second=sorted[1]; const groupTie=second && top.romanNumeralGroup && top.romanNumeralGroup===second.romanNumeralGroup; const result=gateCandidate(top.score, second?.score || 0, margin); return { ...top, margin: result.margin, needsReview: groupTie ? !result.accepted : !result.accepted, accepted: result.accepted && !groupTie } }
export function readStackCount() { return 1 }
export function perceptualHash(data) { let hash=0; for (let i=0;i<data.length;i+=Math.max(1,Math.floor(data.length/64))) hash=((hash<<5)-hash+data[i])|0; return (hash>>>0).toString(16).padStart(8,'0') }

async function detect(imageData, manifest=[]) {
  const { width, height } = imageData; const found=[]; const colors=[['divine-orb','Divine Orb','#b98cff'],['exalted-orb','Exalted Orb','#d99d58'],['chaos-orb','Chaos Orb','#c7c7c7']]
  // Placeholder detector: samples connected non-dark regions. Real sprite matching slots into this worker API.
  const pixels=imageData.data; let bright=0; for(let i=0;i<pixels.length;i+=16) if(pixels[i]>150 && pixels[i+1]>120) bright++
  if (bright > 10) { const c=colors[bright%colors.length]; found.push({ itemId:c[0], name:c[1], x:Math.max(8,width/2-22), y:Math.max(8,height/2-22), w:44, h:44, score:0.96, margin:0.08, confidence:0.96, qty:1, status:'accepted', color:c[2] }) }
  return { detections: nonMaxSuppression(found), ignoreRegions: [], stashHeaderTemplates: [] }
}

if (typeof self !== 'undefined') self.onmessage = async ({data}) => { if (data.type==='detect') self.postMessage({ type:'result', requestId:data.requestId, result:await detect(data.imageData,data.manifest) }) }
