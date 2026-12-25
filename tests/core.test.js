import assert from 'node:assert/strict'
import { nonMaxSuppression, gateCandidate, tieBreakRoman } from '../src/workers/matcher.worker.js'
assert.equal(nonMaxSuppression([{x:0,y:0,w:10,h:10,score:.9},{x:1,y:1,w:10,h:10,score:.8}]).length, 1)
assert.equal(gateCandidate(.96,.90,.04).accepted, true)
assert.equal(gateCandidate(.96,.94,.04).accepted, false)
assert.equal(tieBreakRoman([{score:.99,romanNumeralGroup:'tier'},{score:.98,romanNumeralGroup:'tier'}]).needsReview, true)
console.log('core tests passed')
