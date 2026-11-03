import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../app/renderer.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const extract = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const fixture = () => {
  const button = {}; const notices = []; let starts = 0; let writes = 0;
  const context = vm.createContext({
    state: { warming: { accountIds: ['qa-account', 'a', 'b', 'a'], accountProgress: { 'qa-account': { sent: 3 }, a: { sent: 1 } }, groupId: 'group', groupName: 'QA group', idleRead: 9 } },
    accounts: [{ id: 'a', name: 'Account 1', status: 'connected' }, { id: 'b', name: 'Account 2', status: 'connected' }],
    warmingGroups: [{ id: 'group' }], $: () => button, persist: () => { writes++; }, readWarmingForm() {},
    warmingMessages: () => ['Test'], accountCampaign: () => null, accountFiltering: () => false,
    warmingGroupForAccount: () => true, statusLabel: s => s,
    toast: s => notices.push(s), warmingLog() {}, save() {}, runWarming() { starts++; }
  });
  context.accountById = id => context.accounts.find(a => a.id === id);
  vm.runInContext(extract('function reconcileWarmingAccounts()', 'async function loadLicensedAccounts()'), context);
  const start = source.indexOf('$("#startWarming").onclick = async () => {');
  vm.runInContext(source.slice(start, source.indexOf('\n};', start) + 3), context);
  return { context, button, notices, starts: () => starts, writes: () => writes };
};
const valid = fixture(); await valid.button.onclick();
assert.equal(valid.starts(), 1);
assert.deepEqual([...valid.context.state.warming.accountIds], ['a', 'b']);
assert.equal(valid.context.state.warming.accountProgress['qa-account'], undefined);
assert.equal(valid.context.state.warming.accountProgress.a.sent, 1);
assert.equal(valid.writes(), 1);
for (const reason of ['offline', 'campaign', 'filter', 'group']) {
  const f = fixture();
  if (reason === 'offline') f.context.accounts[0].status = 'disconnected';
  if (reason === 'campaign') f.context.accountCampaign = id => id === 'a' ? { name: 'Campaign A' } : null;
  if (reason === 'filter') f.context.accountFiltering = id => id === 'a';
  if (reason === 'group') f.context.warmingGroupForAccount = id => id !== 'a';
  await f.button.onclick(); assert.equal(f.starts(), 0); assert.match(f.notices[0], /Account 1:/);
}
const staleOnly = fixture(); staleOnly.context.state.warming.accountIds = ['qa-account'];
await staleOnly.button.onclick(); assert.equal(staleOnly.starts(), 0); assert.match(staleOnly.notices[0], /Select at least one/);
console.log('PASS Warming validation: stale/duplicate IDs cleaned, valid account progress retained, two-account Start allowed, named rejection reasons and no missing-account start');
