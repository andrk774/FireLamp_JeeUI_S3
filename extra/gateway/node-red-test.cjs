const assert = require('node:assert/strict')
const nodes = require('./node-red.json')
const action = nodes.find(n => n.type === 'function')
const convert = new Function('msg', action.func)
const sources = nodes.filter(n => n.type === 'inject')
assert.deepEqual(sources.map(n => {
  assert.deepEqual(n.wires, [[action.id]])
  return convert({payload:JSON.parse(n.payload)}).payload.percent
}), [60, 0])
assert.equal(convert({payload:{data:{on:true,bri:500}}}),null)
assert.equal(nodes.find(n=>n.id === action.wires[0][0]).type,'debug')
console.log('Node-RED example logic OK')
