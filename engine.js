/* Lotto Engine v3. Archive-informed selection preferences and retrospective analysis, never predictions. */
(function(){
'use strict';
const NN={ultra:58,grand:55,super:49,mega:45,lotto:42};
const DAYS={ultra:[0,2,5],grand:[1,3,6],super:[0,2,4],mega:[1,3,5],lotto:[2,4,6]};
const cache=new Map();
const comb=(n,k)=>{if(k<0||k>n)return 0;let r=1;for(let i=1;i<=k;i++)r=r*(n-k+i)/i;return r};
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const hash=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
function sample(N,rnd){const pool=Array.from({length:N},(_,i)=>i+1);for(let i=0;i<6;i++){const j=i+Math.floor(rnd()*(N-i));[pool[i],pool[j]]=[pool[j],pool[i]]}return pool.slice(0,6).sort((a,b)=>a-b)}
function weightedSample(N,rnd,weights){const pool=Array.from({length:N},(_,i)=>i+1),w=pool.map(x=>Math.max(.05,weights[x]??1)),out=[];
 for(let i=0;i<6;i++){let total=0;for(let j=i;j<N;j++)total+=w[j];let r=rnd()*total,j=i;while(j<N-1&&r>=w[j]){r-=w[j];j++}[pool[i],pool[j]]=[pool[j],pool[i]];[w[i],w[j]]=[w[j],w[i]];out.push(pool[i])}
 return out.sort((a,b)=>a-b)}
const overlap=(a,b)=>a.filter(n=>b.includes(n)).length;
const key=c=>c.slice().sort((a,b)=>a-b).join(',');
const validLine=(c,N)=>Array.isArray(c)&&c.length===6&&new Set(c).size===6&&c.every(n=>Number.isInteger(n)&&n>=1&&n<=N);
function clean(ds,g){const seen=new Map();let invalid=0,duplicates=0;
for(const d of ds){if(d.game!==g||!validLine(d.numbers,NN[g])||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!Number.isFinite(Date.parse(d.date))||new Date(d.date).toISOString().slice(0,10)!==d.date){invalid++;continue}
if(seen.has(d.date)){duplicates++;continue}seen.set(d.date,{...d,numbers:d.numbers.slice().sort((a,b)=>a-b)})}
return{ds:[...seen.values()].sort((a,b)=>a.date.localeCompare(b.date)),invalid,duplicates}}
function makeProfile(ds,N,cnt){
 const n=ds.length,E=6/N,W=8,pOdd=Math.ceil(N/2)/N,pHigh=(N-Math.floor(N/2))/N;
 let s1=0,s2=0,o1=0,o2=0,h1=0,h2=0,sp1=0,sp2=0,a1=0,a2=0;
 for(const d of ds){const c=d.numbers;let s=0,o=0,h=0,ad=0;
  for(let i=0;i<6;i++){const x=c[i];s+=x;o+=x%2;h+=x>N/2?1:0;if(i&&x-c[i-1]===1)ad++}
  s1+=s;s2+=s*s;o1+=o;o2+=o*o;h1+=h;h2+=h*h;sp1+=c[5]-c[0];sp2+=(c[5]-c[0])**2;a1+=ad;a2+=ad*ad;
 }
 // Shrink sparse archive statistics toward the fair-draw baseline.
 const pool=(s1,s2,m0,v0)=>{const m=(s1+W*m0)/(n+W);const v=((s2-2*m*s1+n*m*m)+W*(v0+(m0-m)*(m0-m)))/(n+W);return{mean:m,sd:Math.sqrt(Math.max(.04,v))}};
 const sum=pool(s1,s2,3*(N+1),6*(N+1)*(N-6)/12);
 const odd=pool(o1,o2,6*pOdd,6*pOdd*(1-pOdd)*(N-6)/(N-1));
 const high=pool(h1,h2,6*pHigh,6*pHigh*(1-pHigh)*(N-6)/(N-1));
 const spread=pool(sp1,sp2,5*(N+1)/7,(N*.16)**2);
 const adj=pool(a1,a2,30/N,Math.max(30/N,.35));
 const hot=Array(N+1).fill(0),recent=Array(N+1).fill(0),due=Array(N+1).fill(0),last=Array(N+1).fill(-1);
 ds.forEach((d,i)=>{for(const x of d.numbers)last[x]=i});
 const m=Math.min(12,n),rc=Array(N+1).fill(0);for(let i=n-m;i<n;i++)for(const x of ds[i].numbers)rc[x]++;
 const rel=Math.sqrt(n/(n+12)),recRel=Math.sqrt(m/(m+8)),lifeSD=Math.sqrt(n*E*(1-E)),recSD=Math.sqrt(m*E*(1-E)),expGap=(1-E)/E;
 for(let x=1;x<=N;x++){
  if(lifeSD>0)hot[x]=Math.tanh(.45*rel*(cnt[x]-n*E)/lifeSD);
  if(recSD>0)recent[x]=Math.tanh(.45*recRel*(rc[x]-m*E)/recSD);
  if(n){const gap=last[x]<0?n:Math.max(0,n-1-last[x]);due[x]=Math.tanh(.45*(gap-expGap)*E)}
 }
 const hotOrder=Array.from({length:N},(_,i)=>i+1).sort((a,b)=>hot[b]-hot[a]||cnt[b]-cnt[a]||a-b);
 return{sumMean:sum.mean,sumSD:sum.sd,oddMean:odd.mean,oddSD:odd.sd,highMean:high.mean,highSD:high.sd,spreadMean:spread.mean,spreadSD:spread.sd,adjMean:adj.mean,adjSD:adj.sd,hot,recent,due,
  summary:{draws:n,avgSum:+sum.mean.toFixed(1),avgOdd:+odd.mean.toFixed(2),avgHigh:+high.mean.toFixed(2),avgSpread:+spread.mean.toFixed(1),avgAdjacent:+adj.mean.toFixed(2),topNumbers:hotOrder.slice(0,3)}}
}
function describe(c,N,P,profile){const sum=c.reduce((a,b)=>a+b,0),odd=c.filter(x=>x%2).length,spread=c[5]-c[0],high=c.filter(x=>x>N/2).length,pc=c.filter(x=>P.has(x)).length;
 let adj=0;for(let i=1;i<6;i++)if(c[i]-c[i-1]===1)adj++;
 const fit=(x,m,sd)=>Math.exp(-.5*((x-m)/sd)**2);
 const fs=fit(sum,profile.sumMean,profile.sumSD),fo=fit(odd,profile.oddMean,profile.oddSD)*(odd>=2&&odd<=4?1:.55),fp=fit(spread,profile.spreadMean,profile.spreadSD),fh=fit(high,profile.highMean,profile.highSD),fa=fit(adj,profile.adjMean,profile.adjSD);
 const t=.36*fs+.2*fo+.16*fp+.16*fh+.12*fa,avg=a=>c.reduce((s,x)=>s+a[x],0)/6;
 return{c:c.slice(),sum,odd,spread,high,adj,pc,t,v:t,fit:{sum:fs,odd:fo,spread:fp,high:fh,adjacent:fa},hot:avg(profile.hot),recent:avg(profile.recent),due:avg(profile.due)}}
function backtest(ds,N){const warmup=20;if(ds.length<=warmup)return null;
const strategies=['frequency','recent','cold'].map(id=>({id,total:0,hits:0,best:0,trace:[]}));
const counts=Array(N+1).fill(0);ds.slice(0,warmup).forEach(d=>d.numbers.forEach(x=>counts[x]++));
for(let t=warmup;t<ds.length;t++){
 const recent=Array(N+1).fill(0);ds.slice(Math.max(0,t-10),t).forEach(d=>d.numbers.forEach(x=>recent[x]++));
 for(const s of strategies){const c=s.id==='recent'?recent:counts;
 const line=Array.from({length:N},(_,i)=>i+1).sort((a,b)=>(s.id==='cold'?c[a]-c[b]:c[b]-c[a])||a-b).slice(0,6);
 const matches=overlap(line,ds[t].numbers);s.total+=matches;s.hits+=matches>=3;s.best=Math.max(s.best,matches);s.trace.push({date:ds[t].date,line:line.slice().sort((a,b)=>a-b),matches})}
 ds[t].numbers.forEach(x=>counts[x]++);
}
const n=ds.length-warmup,base=36/N,se=Math.sqrt(6*(6/N)*(1-6/N)*(N-6)/(N-1)/n);
for(const s of strategies){s.mean=s.total/n;s.z=(s.mean-base)/se}
return{n,base,mean:strategies[0].mean,z:strategies[0].z,strategies,warmup}}
function analyze(raw,g,C,P=new Set()){
const N=NN[g];if(!N)throw new Error('Unknown lotto game');
const cleaned=clean(raw,g),ds=cleaned.ds,personal=[...P].filter(x=>Number.isInteger(x)&&x>0&&x<=N).sort((a,b)=>a-b);
P=new Set(personal);const saved=(C.sets?.[g]||[]).filter(c=>validLine(c,N)),pz=C.prizeEst?.[g]||{};
const signature=JSON.stringify([g,ds.map(d=>[d.date,d.numbers,d.jackpot,d.winners]),personal,saved,pz,cleaned.invalid,cleaned.duplicates]);
if(cache.has(signature))return cache.get(signature);
const seed=hash(JSON.stringify([g,ds.map(d=>[d.date,d.numbers]),personal,saved])),rnd=rng(seed),n=ds.length,pr=6/N,E=n*pr,cnt=Array(N+1).fill(0);
ds.forEach(d=>d.numbers.forEach(x=>cnt[x]++));
const chiOf=c=>E?c.slice(1).reduce((a,x)=>a+(x-E)**2/E,0):0,chi=chiOf(cnt),sd=Math.sqrt(n*pr*(1-pr));
// Simulate draws without replacement. Sparse counts and within-draw dependence are retained.
let p=null;const simulations=199;if(n>=20){let extreme=0;const sim=rng(hash('audit'+g+JSON.stringify(ds.map(d=>[d.date,d.numbers]))));
for(let r=0;r<simulations;r++){const c=Array(N+1).fill(0);for(let i=0;i<n;i++)sample(N,sim).forEach(x=>c[x]++);if(chiOf(c)>=chi-1e-9)extreme++}p=(extreme+1)/(simulations+1)}
const zs=Array.from({length:N},(_,i)=>({n:i+1,c:cnt[i+1],z:sd?(cnt[i+1]-E)/sd:0})).sort((a,b)=>b.z-a.z||a.n-b.n);
const latest=ds.at(-1),total=comb(N,6),jackpot=latest?.jackpot??pz[6]??0;
const odds=[3,4,5,6].map(k=>({k,p:comb(6,k)*comb(N-6,6-k)/total,prize:k===6?jackpot:pz[k]||0}));
const ev=odds.filter(o=>o.k<6).reduce((a,o)=>a+o.p*o.prize,0),evJ=ev+odds[3].p*jackpot;
// Build a shrunk profile of previous draws, then diversify history-weighted candidates.
const profile=makeProfile(ds,N,cnt),candidates=new Map(),excluded=new Set(saved.map(key));
const addCandidate=c=>{const k=key(c);if(!excluded.has(k))candidates.set(k,describe(c,N,P,profile))};
for(let i=0;i<900;i++)addCandidate(sample(N,rnd));
for(const [scores,amount,scale] of [[profile.hot,800,.75],[profile.recent,700,.8],[profile.due,600,.75]]){
 const weights=Array.from({length:N+1},(_,i)=>i===0?1:Math.exp(scale*scores[i]));
 for(let i=0;i<amount;i++)addCandidate(weightedSample(N,rnd,weights));
}
const pool=[...candidates.values()],picks=[];
const lenses=[
 {label:personal.length>=2?'Personal + archive':'Archive fit',shape:.44,hot:.34,recent:.12,due:.08,personal:personal.length>=2?.32:0},
 {label:'Recent form',shape:.43,hot:.10,recent:.42,due:.05},
 {label:'Long-gap mix',shape:.43,hot:.10,recent:.05,due:.42},
 {label:'Archive shape',shape:.68,hot:.22,recent:.05,due:.05},
 {label:'Coverage mix',shape:.40,hot:.18,recent:.08,due:.10,fresh:.24}
];
const score=(c,l,fresh)=>l.shape*c.t+l.hot*(.5+.5*c.hot)+l.recent*(.5+.5*c.recent)+l.due*(.5+.5*c.due)+(l.fresh||0)*fresh+(l.personal&&c.pc>=2&&c.pc<=3?l.personal:0);
while(picks.length<5){
 const used=new Set(picks.flatMap(p=>p.c)),lens=lenses[picks.length]||{label:'Archive mix',shape:.5,hot:.2,recent:.1,due:.1,fresh:.1};
 let best=null,bestScore=-Infinity;
 for(const candidate of pool){if(picks.includes(candidate)||picks.some(p=>overlap(p.c,candidate.c)>2))continue;
  const fresh=candidate.c.filter(x=>!used.has(x)).length/6,value=score(candidate,lens,fresh);
  if(value>bestScore){best=candidate;bestScore=value}
 }
 if(!best)break;best.label=lens.label;picks.push(best);
}
const distinct=new Set(picks.flatMap(x=>x.c)).size,maxOverlap=Math.max(0,...picks.flatMap((p,i)=>picks.slice(i+1).map(q=>overlap(p.c,q.c))));
let expected=0;if(n){for(let t=Date.parse(ds[0].date);t<=Date.parse(latest.date);t+=86400000)if(DAYS[g].includes(new Date(t).getUTCDay()))expected++}
const result={n,chi,df:N-1,p,simulations:p===null?0:simulations,flags:zs.filter(a=>Math.abs(a.z)>2).length,expFlags:N*.0455,top:zs.slice(0,3),bot:zs.slice(-3).reverse(),odds,ev,evJ,bt:backtest(ds,N),picks,distinct,maxOverlap,profile:profile.summary,
 quality:{invalid:cleaned.invalid,duplicates:cleaned.duplicates,expected,missing:Math.max(0,expected-n),first:ds[0]?.date,last:latest?.date},seed};
if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(signature,result);return result
}
globalThis.Engine={analyze,comb,validLine,overlap,version:'3.0'};
})();
