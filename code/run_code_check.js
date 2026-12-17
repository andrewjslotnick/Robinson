// Runs the existing code check on the test cases, as built and with the same-input fix.
// Usage: node code/run_code_check.js
const RC=require('./check.js'),fs=require('fs'),path=require('path');
const recs=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/harness_records.json'),'utf8'));
const cases=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/test_cases.json'),'utf8'));
const idx=RC.index(recs);
function run(mode){const o={};cases.forEach(c=>{const ctx={key:c.key,names:[],kept:[]};if(mode==='fixed')ctx.sameKeyOk=true;
  o[c.id]=RC.excludedKey(c.key)?[]:RC.check(c.text,idx,ctx).map(x=>({kind:x.kind,tag:x.tag,sim:x.sim}));});return o;}
for(const m of['built','fixed']){const r=run(m);let tp=0,P=0,fp=0,N=0;
  cases.forEach(c=>{const f=r[c.id];if(c.label==='conflict'){P++;if(f.some(x=>c.against.includes(x.tag)))tp++;}else{N++;if(f.length)fp++;}});
  console.log(m.padEnd(6),'caught',tp,'of',P,'| clean wrongly flagged',fp,'of',N);}
