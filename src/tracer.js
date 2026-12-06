// Runs vtracer (WASM) off the main thread so the window never janks.
const { parentPort } = require('node:worker_threads');
const vtracer = require('@visioncortex/vtracer');

parentPort.on('message', ({ id, bytes, opts }) => {
  try {
    const svg = vtracer.convertBuffer(new Uint8Array(bytes), opts);
    parentPort.postMessage({ id, svg });
  } catch (err) {
    parentPort.postMessage({ id, error: err && err.message ? err.message : String(err) });
  }
});
