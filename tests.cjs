const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
require('./engine.js');
const config=JSON.parse(fs.readFileSync('sets.json'));
for(const [g,max] of Object.entries({ultra:58,grand:55,super:49,mega:45,lotto:42})){
  for(const draws of [[],JSON.parse(fs.readFileSync('results.json')).draws.filter(d=>d.game===g)]){
    const a=Engine.analyze(draws,g,config,new Set(config.personal));
    assert.ok(Number.isFinite(a.chi));
    assert.ok(a.p===null||(a.p>=0&&a.p<=1));
    assert.equal(a.picks.length,5);assert.ok(a.maxOverlap<=2);for(const p of a.picks)assert.ok(!(config.sets[g]||[]).some(c=>c.slice().sort((a,b)=>a-b).join()===p.c.join()));
    for(const p of a.picks){assert.equal(new Set(p.c).size,6);assert.ok(p.c.every(n=>Number.isInteger(n)&&n>=1&&n<=max));}
    assert.ok(a.profile&&Number.isFinite(a.profile.avgSum)&&a.profile.topNumbers.length===3);
    if(a.n)assert.ok(a.picks[0].pc>=2&&a.picks[0].pc<=3,'first option respects personal-number preference');
    assert.deepEqual(a.picks,Engine.analyze(draws,g,config,new Set(config.personal)).picks);
  }
}
const html=fs.readFileSync('index.html','utf8');
const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];
new vm.Script(script);
const app={innerHTML:''};
const ctx={Engine,AbortController,setTimeout:(fn,ms)=>{const t=setTimeout(fn,ms);t.unref();return t},clearTimeout,location:{hostname:"localhost",pathname:"/"},console,Date,Set,Math,JSON,Number,String,Array,Object,Promise,URL,window:{},document:{querySelector:()=>app,querySelectorAll:()=>[],addEventListener:()=>{}},fetch:()=>new Promise(()=>{}),addEventListener:()=>{},setInterval:()=>{},matchMedia:()=>({matches:true}),localStorage:{},requestAnimationFrame:()=>{}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('feed.js','utf8'),ctx);vm.runInContext(fs.readFileSync('tickets.js','utf8'),ctx);vm.runInContext(fs.readFileSync('planner.js','utf8'),ctx);vm.runInContext(script,ctx);
vm.runInContext(`C=${JSON.stringify(config)}; R=[]; EM={draw:true,weekly:true,onlyWins:false}; P=new Set(C.personal);`,ctx);
for(const recorded of [[],JSON.parse(fs.readFileSync('results.json')).draws]){
vm.runInContext('R='+JSON.stringify(recorded),ctx);
for(const game of ['all','ultra','grand','super','mega','lotto'])for(const view of ['results','autoplan','upcoming','budget','engine','mynumbers','settings','history','overview','numbers']){
 vm.runInContext(`game='${game}';view='${view}';render()`,ctx);
 assert.ok(app.innerHTML.length>0,`${game}/${view}`);
 assert.ok(!/NaN|Infinity/.test(app.innerHTML),`${game}/${view} finite output`);
}
}
vm.runInContext(`const d={sets:structuredClone(C.sets),prizeEst:C.prizeEst,personal:[],costPerPlay:25};d.sets.grand=[[1,1,2,3,4,5]];if(!valid(d).length)throw Error('Grand validation missing')`,Object.assign(ctx,{structuredClone}));
console.log('Passed: engine invariants, repeatability, all empty-history views and five-game validation.');

// Every exact-match probability is hypergeometric, including losing outcomes.
for(const N of [42,45,49,55,58]){
 const total=Engine.comb(N,6);assert.ok(Math.abs(Array.from({length:7},(_,k)=>Engine.comb(6,k)*Engine.comb(N-6,6-k)/total).reduce((a,b)=>a+b)-1)<1e-12);
}
assert.equal(Engine.comb(49,6),13983816);
const history=Array.from({length:28},(_,i)=>({game:'super',date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),numbers:[1,2,3,4,5,6]}));
const audit=Engine.analyze(history,'super',config,new Set());
assert.ok(audit.p!==null&&audit.p<=.01,'extreme repeated draws detected');
const altered=history.map(d=>({...d,numbers:d.numbers.slice()}));altered[27].numbers=[40,41,42,43,44,45];
const changed=Engine.analyze(altered,'super',config,new Set());
assert.deepEqual(audit.bt.strategies.map(s=>s.trace.at(-1).line),changed.bt.strategies.map(s=>s.trace.at(-1).line),'held-out result must not change the line tested against it');
assert.notEqual(audit.seed,changed.seed,'corrected numbers invalidate suggestions');
assert.equal(Engine.version,'3.0');
assert.equal(audit.profile.topNumbers.join(),'1,2,3');
assert.ok(audit.picks[0].c.filter(n=>n<=6).length>=4,'repeated results influence the archive-fit line');
const shifted=history.map(d=>({...d,numbers:[25,26,27,28,29,30]}));
const shiftedAudit=Engine.analyze(shifted,'super',config,new Set());
assert.equal(shiftedAudit.profile.topNumbers.join(),'25,26,27');
assert.ok(shiftedAudit.picks[0].c.filter(n=>n>=25&&n<=30).length>=4);
assert.notDeepEqual(shiftedAudit.picks.map(p=>p.c),audit.picks.map(p=>p.c),'changed history changes the selection');
const messy=Engine.analyze([...history,history[0],{game:'super',date:'2026-02-30',numbers:[1,2,3,4,5,6]}],'super',config,new Set());
assert.equal(messy.n,28);assert.equal(messy.quality.duplicates,1);assert.equal(messy.quality.invalid,1);
const repriced=structuredClone(config);repriced.prizeEst.super[3]=999;
assert.deepEqual(Engine.analyze(history,'super',repriced,new Set()).picks,audit.picks,'prize edits should not change selections');
// Slip identity is order independent; expired entries cannot migrate to a new draw.
vm.runInContext(`
if(ticketId('super',123,[6,5,4,3,2,1])!==ticketId('super',123,[1,2,3,4,5,6]))throw Error('duplicate identity');
SLIP=[{game:'super',draw:1,numbers:[1,2,3,4,5,6]}];
if(activeSlip().length)throw Error('expired slip included');
`,ctx);
console.log('Passed: portfolio diversity, exact odds, audit calibration, holdout isolation, input cleanup, cache invalidation and slip expiry.');

(async()=>{
const memory=new Map(),clipboard=[];
const localStorage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)};
const build=()=>{const ui={innerHTML:''};const context={...ctx,testApp:ui,document:{...ctx.document,querySelector:()=>ui},localStorage,navigator:{clipboard:{writeText:async t=>clipboard.push(t)}}};vm.createContext(context);vm.runInContext(fs.readFileSync('feed.js','utf8'),context);vm.runInContext(fs.readFileSync('tickets.js','utf8'),context);vm.runInContext(fs.readFileSync('planner.js','utf8'),context);vm.runInContext(script,context);vm.runInContext(`C=${JSON.stringify(config)};R=[];EM={};P=new Set(C.personal);view='mynumbers';game='all';render();`,context);return context};
const first=build();
await vm.runInContext(`ticketAction('toggle',[...TICKETS.keys()][0])`,first);
assert.equal(JSON.parse(memory.get('lotto-slip-v1')).length,1);
assert.ok(first.testApp.innerHTML.includes('1 line · PHP 25'));
const second=build();assert.equal(vm.runInContext('activeSlip().length',second),1,'slip survives reload');
await vm.runInContext(`ticketAction('copy')`,second);
assert.ok(clipboard[0].includes('Total PHP 25'));assert.ok(clipboard[0].includes(String(new Date(vm.runInContext('activeSlip()[0].draw',second)).getUTCFullYear())));
assert.ok(clipboard[0].includes('ordinary line'));
await vm.runInContext(`ticketAction('remove',ticketId(SLIP[0].game,SLIP[0].draw,SLIP[0].numbers))`,second);
assert.equal(vm.runInContext('activeSlip().length',second),0);
assert.ok(second.testApp.innerHTML.includes('0 lines · PHP 0'));
console.log('Passed: slip selection, cost totals, storage reload, copy with draw identity and removal.');
})().catch(e=>{console.error(e);process.exitCode=1});

// Validate a generated shared plan, budget ledger, reminders and iCalendar output.
const plan=JSON.parse(fs.readFileSync('weekly-plan.json'));
vm.runInContext('WEEKLY='+JSON.stringify(plan),ctx);
assert.equal(vm.runInContext('validWeekPlan(WEEKLY)',ctx),true);
vm.runInContext("view='autoplan';game='all';render()",ctx);
assert.ok(app.innerHTML.includes('Dated betting checklist'));
const firstPlanLine=plan.lines[0];
if(firstPlanLine){
 const id=firstPlanLine.id;
 vm.runInContext(`PLAN_MARKS[${JSON.stringify(id)}]='placed'`,ctx);
 assert.equal(vm.runInContext('planSummary().spent',ctx),firstPlanLine.cost);
 vm.runInContext(`PLAN_MARKS[${JSON.stringify(id)}]='skip'`,ctx);
 assert.equal(vm.runInContext('planSummary().spent',ctx),0);
 const text=vm.runInContext('planCalendar(WEEKLY,WEEKLY.lines)',ctx);
 assert.ok(text.includes('BEGIN:VALARM\r\n'));
 assert.ok(text.includes('TRIGGER:-PT30M'));
 assert.ok(text.includes('UID:lotto-'));
 assert.ok(text.split('\r\n').every(s=>Buffer.byteLength(s,'utf8')<=75));
 assert.ok(!text.includes('TZID=UTC+8'));
 const row={...firstPlanLine,numbers:[1,1,2,3,4,5]};
 assert.equal(vm.runInContext('validWeekPlan('+JSON.stringify({...plan,lines:[row]})+')',ctx),false);
}
assert.equal(vm.runInContext('validWeekPlan('+JSON.stringify({...plan,budget:500})+')',ctx),false);
console.log('Passed: shared weekly plan validation, spend ledger, dated checklist and calendar alarms.');
if(plan.lines.length){
 vm.runInContext(`
 globalThis.testNotices=[];
 globalThis.Notification=function(title,options){testNotices.push({title,options})};Notification.permission='granted';
 PLAN_REMINDERS=true;PLAN_MARKS={};PLAN_SENT={};
 const dueAt=Date.parse(WEEKLY.lines[0].remindAt);
 checkPlanReminders(dueAt);checkPlanReminders(dueAt);
 if(testNotices.length!==1)throw Error('Reminder should be grouped and sent only once');
 PLAN_SENT={};testNotices=[];WEEKLY.lines.forEach(x=>PLAN_MARKS[x.id]='placed');checkPlanReminders(dueAt);
 if(testNotices.length)throw Error('Already placed lines should not remind');
 PLAN_REMINDERS=false;PLAN_MARKS={};PLAN_SENT={};checkPlanReminders(dueAt);if(testNotices.length)throw Error('Paused reminders should not send');
 `,ctx);
 console.log('Passed: due-time reminders, daily grouping, duplicate suppression and placed-line suppression.');
}

// Printing must use the saved numbers, group categories and exclude nonpending lines by default.
vm.runInContext(fs.readFileSync('receipt.js','utf8'),ctx);
vm.runInContext('PLAN_MARKS={};WEEKLY='+JSON.stringify(plan),ctx);
const receiptNow=Date.parse(plan.generatedAt);
const originalPlan=JSON.stringify(plan);
const allReceipt=vm.runInContext('receiptMarkup(WEEKLY,receiptLines(WEEKLY,"all","all",'+receiptNow+'),"all",'+receiptNow+')',ctx);
assert.equal((allReceipt.match(/class="receipt-category"/g)||[]).length,new Set(plan.lines.map(x=>x.game)).size);
assert.ok(allReceipt.includes('PHP '+plan.totalCost.toFixed(2)));
assert.ok(allReceipt.includes('NOT AN OFFICIAL LOTTERY TICKET'));
for(const x of plan.lines)assert.ok(allReceipt.includes(x.numbers.slice().sort((a,b)=>a-b).map(n=>String(n).padStart(2,'0')).join(' - ')));
if(plan.lines.length>1){
 vm.runInContext('PLAN_MARKS['+JSON.stringify(plan.lines[0].id)+']="skip";PLAN_MARKS['+JSON.stringify(plan.lines[1].id)+']="placed";',ctx);
 const upcoming=vm.runInContext('receiptLines(WEEKLY,"pending","all",'+receiptNow+')',ctx);
 assert.ok(!upcoming.some(x=>x.id===plan.lines[0].id||x.id===plan.lines[1].id));
 const category=plan.lines[0].game;
 const filtered=vm.runInContext('receiptLines(WEEKLY,"all",'+JSON.stringify(category)+','+receiptNow+')',ctx);
 assert.ok(filtered.every(x=>x.game===category));
 const today=vm.runInContext('receiptLines(WEEKLY,"today","all",'+receiptNow+')',ctx);
 assert.ok(today.every(x=>x.betAt.slice(0,10)===new Date(receiptNow+288e5).toISOString().slice(0,10)));
}
assert.equal(JSON.stringify(plan),originalPlan);
assert.ok(vm.runInContext('receiptMarkup(WEEKLY,[],"pending")',ctx).includes('No lines match'));
console.log('Passed: receipt category grouping, totals, saved numbers, scope/status filters and empty preview.');
{
vm.runInContext('R='+JSON.stringify(JSON.parse(fs.readFileSync('results.json')).draws)+';game="all"',ctx);
assert.equal(vm.runInContext('missingLatest(Date.parse("2026-11-02T12:00:00+08:00")).length',ctx),0);
vm.runInContext('R=R.filter(x=>x.game!=="grand")',ctx);
assert.ok(vm.runInContext('missingLatest(Date.parse("2026-11-02T12:00:00+08:00")).includes("grand")',ctx));
console.log('Passed: freshness checks each game against its own published draw schedule.');
}
(async()=>{
const calls=[],opened=[],store=new Map(),feed={draws:[{date:'2026-10-28',game:'grand',numbers:[1,2,3,4,5,6]},{date:'2026-10-28',game:'mega',numbers:[7,8,9,10,11,12]}],updatedAt:'2026-10-29T13:30:00Z'};
let runs=[{status:'completed',conclusion:'success',created_at:new Date().toISOString()}],dispatch=204;
const fake=async(url,opt={})=>{calls.push({url,opt});
 if(url.includes('/dispatches'))return{status:dispatch,ok:dispatch===204};
 if(url.includes('/runs'))return{ok:true,status:200,json:async()=>({workflow_runs:runs})};
 if(url.includes('results.json'))return{ok:true,json:async()=>feed};
 return{ok:false,json:async()=>({})}};
const c2={...ctx,fetch:fake,setTimeout,window:{open:(u)=>opened.push(u)},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}};
vm.createContext(c2);for(const f of ['feed.js','tickets.js','planner.js'])vm.runInContext(fs.readFileSync(f,'utf8'),c2);vm.runInContext(script,c2);
const reset=()=>{calls.length=0;opened.length=0;vm.runInContext(`C=${JSON.stringify(config)};R=[];EM={draw:true,weekly:true,onlyWins:false};P=new Set(C.personal);UPD=undefined;UMSG='';UBUSY=false;POLL=0;view='results'`,c2)};
const run=code=>vm.runInContext(code,c2),msg=()=>run('UMSG');
// 1. no token: opens the Actions page, never calls the GitHub API
reset();await run('runUpdate()');
assert.deepEqual(opened,['https://github.com/ikong18/lotto/actions/workflows/update.yml']);assert.equal(calls.length,0);assert.match(msg(),/No GitHub token/);
// 2. Refresh now merges only new draws and reports the count
reset();await run('doRefresh()');assert.match(msg(),/Loaded 2 new draws/);assert.equal(run('R.length'),2);assert.equal(run('UPD'),feed.updatedAt);
await run('doRefresh()');assert.match(msg(),/Reloaded saved results/);assert.equal(run('R.length'),2);
// 3. token: dispatches main, waits for the run, then reloads
store.set('lotto-gh-token','tok123');reset();await run('runUpdate()');
const d=calls.find(x=>x.url.includes('/dispatches'));assert.ok(d.url.startsWith('https://api.github.com/repos/ikong18/lotto/'));assert.equal(d.opt.method,'POST');assert.equal(JSON.parse(d.opt.body).ref,'main');
assert.equal(d.opt.headers.Authorization,'Bearer tok123');assert.match(msg(),/Updater finished\. Loaded 2 new draws/);assert.equal(run('UBUSY'),false);
// 4. failed run is reported with the conclusion, and the token is rejected cleanly
reset();runs=[{status:'completed',conclusion:'failure',created_at:new Date().toISOString()}];await run('runUpdate()');assert.match(msg(),/finished with "failure"/);
reset();dispatch=403;await run('runUpdate()');assert.match(msg(),/refused the token/);assert.equal(calls.some(x=>x.url.includes('/runs')),false);
// 5. token save/remove only touches this browser's storage; a run from before the click is ignored
store.clear();reset();assert.equal(run('ghTok()'),'');run("U.gtclear()");assert.equal(store.size,0);
reset();dispatch=204;runs=[{status:'completed',conclusion:'success',created_at:'2020-01-01T00:00:00Z'}];store.set('lotto-gh-token','t');run('POLL=0');
await run('runUpdate()');assert.match(msg(),/still running/);
// 6. the buttons and the token card are actually rendered
reset();run("view='results';render()");assert.ok(app.innerHTML.includes('data-act="refresh"')&&app.innerHTML.includes('data-act="runupdate"')&&app.innerHTML.includes('id="umsg"'));
run("view='settings';render()");assert.ok(app.innerHTML.includes('data-act="gtclear"')&&!app.innerHTML.includes('data-act="gtsave"'));
store.clear();run('render()');assert.ok(app.innerHTML.includes('Run updater (GitHub token)')&&app.innerHTML.includes('data-act="gtsave"')&&!app.innerHTML.includes('tok123'));
console.log('Passed: manual refresh, token-less Actions link, workflow dispatch with run tracking, failure and rejected-token messages.');
})().catch(e=>{console.error(e);process.exitCode=1});
