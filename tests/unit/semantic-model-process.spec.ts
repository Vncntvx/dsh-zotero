import { fork } from 'node:child_process'
import { once } from 'node:events'
import { expect, it } from 'vitest'
import { tinyModel } from '../helpers/semantic-model-bundle.js'

it('shares scoring cancellation with the model thread and exits when the host disconnects', async () => {
  const worker = `
    import { parentPort } from 'node:worker_threads'
    let scoring
    parentPort.on('message', (message) => {
      if (message.op === 'score') scoring = message.cancelled
      if (message.op === 'cancel') {
        parentPort.postMessage({ type: 'cancelled', id: message.id, flag: Atomics.load(scoring, 0) })
      }
    })
    parentPort.postMessage({ type: 'ready' })
  `
  const child = fork(new URL('../../src/enrichment/semantic/model-process.ts', import.meta.url), {
    execArgv: ['--experimental-strip-types'],
    serialization: 'advanced',
  })
  const exited = once(child, 'exit')
  const ready = once(child, 'message')
  try {
    child.send({
      entry: `data:text/javascript,${encodeURIComponent(worker)}`,
      bootstrap: '',
      spec: tinyModel,
      dir: '/synthetic/no-model',
    })
    expect((await ready)[0]).toEqual({ type: 'ready' })

    const verdict = once(child, 'message')
    child.send({ op: 'score', id: 1 })
    child.send({ op: 'cancel', id: 1 })
    expect((await verdict)[0]).toEqual({ type: 'cancelled', id: 1, flag: 1 })
    child.disconnect()
    expect(await exited).toEqual([0, null])
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exited
  }
})

it('forwards model thread initialization errors and exits unsuccessfully', async () => {
  const worker = 'throw new Error("fixture model failed to initialize")'
  const child = fork(new URL('../../src/enrichment/semantic/model-process.ts', import.meta.url), {
    execArgv: ['--experimental-strip-types'],
    serialization: 'advanced',
  })
  const exited = once(child, 'exit')
  const message = once(child, 'message')
  try {
    child.send({
      entry: `data:text/javascript,${encodeURIComponent(worker)}`,
      bootstrap: '',
      spec: tinyModel,
      dir: '/synthetic/no-model',
    })
    expect((await message)[0]).toEqual({
      type: 'fatal',
      message: 'fixture model failed to initialize',
    })
    expect(await exited).toEqual([1, null])
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exited
  }
})
