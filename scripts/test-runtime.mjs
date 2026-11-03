import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn, execFileSync } from "node:child_process";
import electron from "electron";
const packageVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
// Never attach this mutating test to an already running customer application.
const profile = await mkdtemp(path.join(tmpdir(), 'neuron-runtime-test-'));
const server = net.createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
await new Promise(resolve => server.close(resolve));
const env = { ...process.env, NEURON_USER_DATA_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['.', `--remote-debugging-port=${port}`], { env, stdio: 'ignore', windowsHide: true });
let socket;
try {
let target;
for (let i = 0; i < 150; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url?.startsWith('file:') && t.url.endsWith('/app/index.html')); } catch {}
  if (target) break;
  await new Promise(resolve => setTimeout(resolve, 100));
}
if (!target) throw new Error('Isolated runtime test app did not start');

socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
let commandId = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject, timer } = pending.get(message.id); pending.delete(message.id); clearTimeout(timer);
  if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
});
function command(method, params = {}) {
  const id = ++commandId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 20000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
}

await command("Runtime.enable");
let ready = false;
for (let i = 0; i < 200; i++) {
  try { ready = await evaluate(`document.readyState==='complete' && typeof licenseState!=='undefined' && licenseState.status!=='checking' && document.querySelector('.brand').innerText.includes(${JSON.stringify(packageVersion)})`); }
  catch (error) { if (!/Execution context was destroyed|Cannot find context|before initialization/.test(error.message)) throw error; }
  if (ready) break;
  await new Promise(resolve => setTimeout(resolve, 50));
}
if (!ready) throw new Error('Isolated renderer not ready');
await evaluate('clearTimeout(updateCheckTimer)');
const initial = await evaluate(`({ ready: document.readyState, brand: document.querySelector('.brand').innerText, pages: document.querySelectorAll('.page').length, campaigns: state.campaigns.length, warmingStatus: state.warming.status, licensePage:Boolean(document.querySelector('#page-license')), licenseState:document.querySelector('#licenseStateTag').textContent })`);
if (initial.ready !== "complete" || !initial.brand.includes(`WA BLASTER ${packageVersion}`) || initial.pages !== 10 || !initial.warmingStatus || !initial.licensePage) throw new Error(`Initial UI validation failed: ${JSON.stringify(initial)}`);
await evaluate(`licenseState={...licenseState,valid:false,status:'activation_required'}; applyLicenseState(licenseState); go('license'); true`);
const lock = await evaluate(`(async()=>{ let error=''; try{ await window.neuron.listAccounts(); }catch(value){ error=value.message||String(value); } document.querySelector('.nav-item[data-page="accounts"]').click(); return {error,licenseVisible:document.querySelector('#page-license').classList.contains('active'),machineId:licenseState.machineId}; })()`);
if (!lock.licenseVisible || (lock.machineId && lock.machineId.length !== 64)) throw new Error(`License lock validation failed: ${JSON.stringify(lock)}`);
await evaluate(`localStorage.removeItem('neuron-v2-state'); state = structuredClone(initial); licenseState={...licenseState,valid:true,status:'valid',message:'QA license'}; applyLicenseState(licenseState); renderAll(); true`);
await evaluate(`document.querySelector('#newCampaign').click(); document.querySelector('#newCampaignName').value='QA Campaign'; document.querySelector('#saveCampaign').click(); true`);
const batchInput = await evaluate(`(() => { const input=document.querySelector('#batchQuantity'); input.focus(); input.value=''; input.dispatchEvent(new Event('input',{bubbles:true})); const empty={value:input.value,label:document.querySelector('#selectBatch').textContent,disabled:document.querySelector('#selectBatch').disabled}; input.value='2'; input.dispatchEvent(new Event('input',{bubbles:true})); return {empty,typed:{value:input.value,label:document.querySelector('#selectBatch').textContent,disabled:document.querySelector('#selectBatch').disabled},focused:document.activeElement===input}; })()`);
if (batchInput.empty.value !== "" || batchInput.empty.label !== "Enter Number to Select" || !batchInput.empty.disabled || batchInput.typed.value !== "2" || batchInput.typed.label !== "Select 2 Contacts" || batchInput.typed.disabled) throw new Error(`Batch quantity manual input failed: ${JSON.stringify(batchInput)}`);
await evaluate(`document.querySelector('#bulkContacts').value='Alice,628111111111\\nBob,628222222222\\nCarol,628333333333'; document.querySelector('#processContacts').click(); document.querySelector('#selectBatch').click(); document.querySelector('#assignCampaign').value=state.campaigns[0].id; document.querySelector('#assignSelected').click(); true`);
const flow = await evaluate(`({ campaigns: state.campaigns.length, assigned: state.contacts.filter(c=>c.campaignId).length, available: state.contacts.filter(c=>!c.campaignId).length, remaining: campaignCounts(state.campaigns[0].id).remaining, visibleAvailable: visibleContacts().length, spintax: resolveSpintax('{Hello|Hi} {name}',()=>0) })`);
if (flow.campaigns !== 1 || flow.assigned !== 2 || flow.available !== 1 || flow.remaining !== 2 || flow.visibleAvailable !== 1 || flow.spintax !== "Hello {name}") throw new Error(`Workflow validation failed: ${JSON.stringify(flow)}`);
const numberFilter = await evaluate(`(async() => { state.numberFilter=defaultNumberFilter(); const imported=addFilterNumbersFromText('Filter A,601100000001,Gold,KL\\nFilter B,601100000002,Silver,JB'); state.numberFilter.items[0].status='registered'; state.numberFilter.items[0].selected=true; state.numberFilter.items[1].status='not_registered'; renderFilter(); document.querySelector('#addFilteredContacts').click(); const afterMove={contacts:state.contacts.some(item=>item.phone==='601100000001'),filterPhones:state.numberFilter.items.map(item=>item.phone)}; const originalAsk=askAction; try { askAction=async()=>true; await document.querySelector('#clearNotRegistered').onclick(); } finally { askAction=originalAsk; } return {imported,afterMove,remaining:state.numberFilter.items.length,page:Boolean(document.querySelector('#page-filter')),badge:document.querySelector('#filterBadge').textContent}; })()`);
if (numberFilter.imported.added !== 2 || !numberFilter.afterMove.contacts || numberFilter.afterMove.filterPhones.join(',') !== '601100000002' || numberFilter.remaining !== 0 || !numberFilter.page || numberFilter.badge !== '0') throw new Error(`Number filter UI validation failed: ${JSON.stringify(numberFilter)}`);
const autoSkip = await evaluate(`(() => { const historyLength=state.history.length; const account={id:'a',name:'QA Account'}; const campaign={id:'c',name:'QA Campaign',status:'running',pauseReason:'',autoResumeOnReconnect:false}; const ackJob={phone:'60111111111',status:'sending'}; const ackContact={deliveryStatus:'sending'}; const ack=handleCampaignSendFailure({campaign,job:ackJob,contact:ackContact,account,message:'WhatsApp server acknowledgement is delayed.'}); const disconnectJob={phone:'60222222222',status:'sending'}; const disconnectContact={deliveryStatus:'sending'}; campaign.status='running'; const disconnect=handleCampaignSendFailure({campaign,job:disconnectJob,contact:disconnectContact,account,message:'WhatsApp disconnected before confirming the message'}); const result={ack,ackJob:ackJob.status,ackContact:ackContact.deliveryStatus,disconnect,disconnectJob:disconnectJob.status,disconnectContact:disconnectContact.deliveryStatus,campaignStatus:campaign.status,autoResume:campaign.autoResumeOnReconnect,historyStatuses:state.history.slice(historyLength).map(item=>item.status)}; state.history.splice(historyLength); return result; })()`);
if (autoSkip.ack.stop || autoSkip.ackJob !== "skipped" || autoSkip.ackContact !== "skipped" || !autoSkip.disconnect.stop || autoSkip.disconnectJob !== "skipped" || autoSkip.disconnectContact !== "skipped" || autoSkip.campaignStatus !== "paused" || !autoSkip.autoResume || autoSkip.historyStatuses.join(",") !== "skipped,skipped") throw new Error(`Auto-skip validation failed: ${JSON.stringify(autoSkip)}`);
const migration = await evaluate(`(() => { const migrated=normalizeState({contacts:[],campaigns:[],queue:[],history:[],warming:{...defaultWarming(),messages:'Already sent\\nAlso sent\\nKeep this',messageIndex:2}}).warming; return {messages:migrated.messages,index:migrated.messageIndex,initial:migrated.initialMessageCount}; })()`);
if (migration.messages !== "Keep this" || migration.index !== 0 || migration.initial !== 3) throw new Error(`Warming queue migration failed: ${JSON.stringify(migration)}`);
const warming = await evaluate(`(() => { accounts=[{id:'qa-account',name:'QA Account',phone:'60123456789',status:'connected'}]; warmingGroups=[{id:'123@g.us',name:'QA Group',participants:3,accountIds:['qa-account']}]; state.campaigns[0].status='running'; state.warming={...defaultWarming(),status:'paused',groupId:'123@g.us',groupName:'QA Group',accountIds:['qa-account'],messages:'{Hello|Hi} team\\nHow are you?',initialMessageCount:2,accountProgress:{'qa-account':{sent:0,cooldownUntil:0,status:'ready'}}}; renderAll(); const processCards=document.querySelectorAll('.process-card').length; document.querySelector('[data-process-type="campaign"]').click(); const openedCampaign=document.querySelector('#page-sending').classList.contains('active'); document.querySelector('[data-process-type="warming"]').click(); const openedWarming=document.querySelector('#page-warming').classList.contains('active'); const messagesBefore=warmingMessages().length; const consumed=consumeFirstWarmingMessage(); renderWarming(); return { group:document.querySelector('#warmingGroup').value, accounts:document.querySelectorAll('.warming-account-check:checked').length, messagesBefore, messagesAfter:warmingMessages().length, consumed, bank:document.querySelector('#warmingMessages').value, access:warmingGroupForAccount('qa-account'), pageExists:Boolean(document.querySelector('#page-warming')), processCards, openedCampaign, openedWarming }; })()`);
if (warming.group !== "123@g.us" || warming.accounts !== 1 || warming.messagesBefore !== 2 || warming.messagesAfter !== 1 || warming.consumed !== "{Hello|Hi} team" || warming.bank !== "How are you?" || !warming.access || !warming.pageExists || warming.processCards !== 2 || !warming.openedCampaign || !warming.openedWarming) throw new Error(`Warming UI validation failed: ${JSON.stringify(warming)}`);
const updater = await evaluate(`(() => { const info={currentVersion:'3.4.0',latestVersion:'3.4.1',size:1000,notes:'QA'}; showUpdateDialog(info); const busy={nowHidden:document.querySelector('#updateNow').classList.contains('hidden'),laterHidden:document.querySelector('#updateLater').classList.contains('hidden')}; document.querySelector('#updateDialog').close(); state.campaigns[0].status='paused'; renderAll(); showUpdateDialog(info); const idle={nowHidden:document.querySelector('#updateNow').classList.contains('hidden'),laterHidden:document.querySelector('#updateLater').classList.contains('hidden')}; document.querySelector('#updateDialog').close(); return {busy,idle,settings:Boolean(document.querySelector('#checkUpdates')),progress:Boolean(document.querySelector('#updateProgress'))}; })()`);
if (!updater.busy.nowHidden || updater.busy.laterHidden || updater.idle.nowHidden || updater.idle.laterHidden || !updater.settings || !updater.progress) throw new Error(`Updater UI validation failed: ${JSON.stringify(updater)}`);
const updateGuard = await evaluate(`(async()=>{ await window.neuron.setUpdateBusy(true); let error=''; try{ await window.neuron.downloadUpdate({}); }catch(value){ error=value.message||String(value); } await window.neuron.setUpdateBusy(false); return {error}; })()`);
if (!/active process is running/i.test(updateGuard.error)) throw new Error(`Updater backend guard failed: ${JSON.stringify(updateGuard)}`);
const campaignDelete = await evaluate(`(async() => { const campaign=state.campaigns[0]; const assignedBefore=state.contacts.filter(item=>item.campaignId===campaign.id).length; renderCampaigns(); const originalAsk=askAction; try { askAction=async()=>true; await document.querySelector('#campaignGrid').onclick({target:document.querySelector('[data-campaign-action="delete"]')}); } finally { askAction=originalAsk; } return {assignedBefore,campaigns:state.campaigns.length,orphaned:state.contacts.filter(item=>item.campaignId===campaign.id).length,contacts:state.contacts.length}; })()`);
if (campaignDelete.assignedBefore !== 2 || campaignDelete.campaigns !== 0 || campaignDelete.orphaned !== 0 || campaignDelete.contacts !== 2) throw new Error(`Campaign delete validation failed: ${JSON.stringify(campaignDelete)}`);
console.log("Runtime UI flow OK:", JSON.stringify({ initial, lock: { blocked: true, licenseVisible: lock.licenseVisible, machineIdLength: lock.machineId.length }, flow, numberFilter, autoSkip, migration, warming, updater, updateGuard: {blocked:true}, campaignDelete }));
socket.close();
} finally {
  socket?.close();
  try { execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
