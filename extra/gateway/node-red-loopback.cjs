// #890. Exercise the real runtime in a clean profile, without an HTTP listener.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const RED = require('node-red')
const nodes = require('./node-red.json')

async function until(test) {
  for (let i = 0; i < 200; i++) {
    if (test()) return
    await sleep(50)
  }
  throw new Error('Node-RED flow timeout')
}

async function run() {
  const userDir = fs.mkdtempSync(path.join(tmpdir(), 'firelamp-'))
  try {
    fs.copyFileSync(path.join(__dirname, 'node-red.json'), path.join(userDir, 'flows.json'))
    RED.init({
      userDir, flowFile: 'flows.json',
      httpAdminRoot: false, httpNodeRoot: false,
      externalModules: { autoInstall: false },
      logging: { console: { level: 'error' } }
    })
    await RED.start()
    const out = nodes.find(n => n.type === 'debug')
    await until(() => RED.nodes.getNode(out.id))
    const received = []
    RED.hooks.add('onReceive', event => {
      if (event.destination.id === out.id) received.push(event.msg.payload.percent)
    })
    for (const [name, percent] of [['Вечер', 60], ['Выключено', 0]]) {
      const button = nodes.find(n => n.type === 'inject' && n.name === name)
      const before = received.length
      RED.nodes.getNode(button.id).receive()
      await until(() => received.length > before)
      assert.equal(received[before], percent)
    }
    assert.deepEqual(received, [60, 0])
    console.log('Node-RED #890 OK: Вечер 60%, Выключено 0%')
  } finally {
    await RED.stop()
    fs.rmSync(userDir, {recursive:true, force:true})
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
