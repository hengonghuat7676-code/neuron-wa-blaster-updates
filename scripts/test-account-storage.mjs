import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { WhatsAppManager } from '../app/wa-manager.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neuron-account-storage-test-'));
const account = (id, name = id) => ({ id, name, status: 'connected', phone: '' });
const make = async (name) => {
  const dataDir = path.join(root, name);
  await fs.mkdir(dataDir);
  const manager = new WhatsAppManager({ dataDir, emit() {} });
  manager.connect = async () => {}; // Never connect a real or simulated WA socket.
  return manager;
};
try {
  const manager = await make('normal');
  await manager.initialize();
  manager.accounts = [account('a')]; await manager.persist();
  assert.equal(JSON.parse(await fs.readFile(manager.accountsBackupFile, 'utf8')).length, 1);
  const writes = [];
  for (let i = 0; i < 40; i++) { manager.accounts[0].name = 'Name ' + i; writes.push(manager.persist()); }
  await Promise.all(writes);
  assert.equal(JSON.parse(await fs.readFile(manager.accountsFile, 'utf8'))[0].name, 'Name 39');
  const restarted = new WhatsAppManager({ dataDir: manager.dataDir, emit() {} });
  restarted.connect = async () => {};
  await restarted.initialize(); assert.equal(restarted.accounts[0].id, 'a');
  // A failed atomic replacement cannot truncate the current good account list.
  const original = manager.atomicAccountWrite.bind(manager);
  manager.atomicAccountWrite = async (file, text) => { if (file === manager.accountsFile) throw new Error('Simulated interruption'); return original(file, text); };
  manager.accounts[0].name = 'Must not replace';
  await assert.rejects(manager.persist(), /Simulated interruption/);
  assert.equal(JSON.parse(await fs.readFile(manager.accountsFile, 'utf8'))[0].name, 'Name 39');
  manager.atomicAccountWrite = original;
  // Recovery from corrupt or missing primary metadata does not inspect/delete auth.
  await fs.writeFile(manager.accountsFile, '{broken');
  const recovered = new WhatsAppManager({ dataDir: manager.dataDir, emit() {} }); recovered.connect = async () => {};
  await recovered.initialize(); assert.equal(recovered.accounts[0].id, 'a');
  assert.ok(Array.isArray(JSON.parse(await fs.readFile(manager.accountsFile, 'utf8'))));
  await fs.rm(manager.accountsFile);
  await recovered.initialize(); assert.equal(recovered.accounts[0].id, 'a');
  // Both bad lists: explicit failure, no silent [] and no overwrite on retry.
  const broken = await make('both-bad');
  await fs.writeFile(broken.accountsFile, '{bad-primary');
  await fs.writeFile(broken.accountsBackupFile, 'null');
  await assert.rejects(broken.initialize(), /Existing files and sessions were preserved/);
  broken.accounts = [account('new')]; await assert.rejects(broken.persist(), /Unable to restore/);
  assert.equal(await fs.readFile(broken.accountsFile, 'utf8'), '{bad-primary');
  assert.equal(await fs.readFile(broken.accountsBackupFile, 'utf8'), 'null');
  const orphan = await make('orphan-session');
  await fs.mkdir(path.join(orphan.dataDir, '11111111-1111-4111-8111-111111111111'));
  await assert.rejects(orphan.initialize(), /Unable to restore/);
  // Valid intentionally empty metadata must not resurrect removed accounts.
  const empty = await make('intentionally-empty');
  await fs.writeFile(empty.accountsFile, '[]'); await fs.writeFile(empty.accountsBackupFile, JSON.stringify([account('old')]));
  await empty.initialize(); assert.deepEqual(empty.accounts, []);
  const invalid = await make('invalid-format'); await fs.writeFile(invalid.accountsFile, '{}');
  await assert.rejects(invalid.initialize(), /Invalid account-list format/);
  assert.equal((await fs.readdir(manager.dataDir)).some(n => n.endsWith('.tmp')), false);
  console.log('PASS account metadata: serialized atomic saves, restart, first-save backup, interrupted replacement, corrupt/missing recovery, fail-closed preservation, orphan detection and deliberate empty lists');
} finally {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
