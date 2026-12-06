import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { resolveWhatsAppWebVersion } from '../app/wa-version.mjs';

const actual = [2, 3000, 1057592915];
assert.deepEqual(await resolveWhatsAppWebVersion(async ({ signal }) => {
  assert.ok(signal instanceof AbortSignal);
  return { version: actual, isLatest: true };
}), actual);
for (const result of [undefined, {}, { version: actual, isLatest: false, error: new Error('offline') }, { version: actual }, { version: [2, 3000], isLatest: true }, { version: [2, 3000, '123'], isLatest: true }, { version: [2, 3000, 0], isLatest: true }]) {
  await assert.rejects(resolveWhatsAppWebVersion(async () => result), /Unable to verify/);
}
await assert.rejects(resolveWhatsAppWebVersion(async () => { throw new Error('timed out'); }), /Unable to verify.*timed out/);

const manager = (await readFile(new URL('../app/wa-manager.mjs', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
assert.ok(!manager.includes('fetchLatestBaileysVersion'), 'No stale repository lookup');
const start = manager.indexOf('    let protocolVersion;');
const end = manager.indexOf('    const socket = makeWASocket(', start);
// Exercise exactly the setup/failure block; no real account, auth files or socket.
for (const fail of [false, true]) {
  const holder = { connecting: true }; const statuses = []; const connections = new Map([['test', holder]]);
  const context = { holder, id: 'test', resolveWhatsAppWebVersion: async () => { if (fail) throw new Error('unverified'); return actual; } };
  const prepare = vm.runInNewContext('(async function(){' + manager.slice(start, end) + ';return protocolVersion;})', context);
  const receiver = { connections, setStatus: async (...args) => statuses.push(args) };
  if (fail) {
    await assert.rejects(prepare.call(receiver), /unverified/);
    assert.equal(connections.has('test'), false); assert.equal(holder.connecting, false);
    assert.equal(statuses[0][1], 'disconnected');
  } else { assert.deepEqual(await prepare.call(receiver), actual); assert.equal(connections.get('test'), holder); }
}
console.log('PASS protocol version: verified live lookup, invalid/stale/network failures rejected, timeout signal, setup failure releases connecting state without deleting session data');
