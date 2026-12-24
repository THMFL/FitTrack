const $=id=>document.getElementById(id);
const KEY='fittrack-v1';
const today=()=>new Date().toISOString().slice(0,10);
let data=JSON.parse(localStorage.getItem(KEY)||'null')||{settings:{theme:'dark',cal:2140,p:160,c:220,f:70,goal:180},logs:[],water:{date:today(),count:0},steps:{date:today(),count:0},fast:null};
let timerInterval;
// Keep the saved daily cycle valid: a fasting window plus an eating window equals 24 hours.
const clampHours=value=>Math.max(1,Math.min(23,Math.round(Number(value)||1)));
if(!Number.isFinite(Number(data.fastHours))||!Number.isFinite(Number(data.eatHours))||Number(data.fastHours)+Number(data.eatHours)!==24){data.fastHours=16;data.eatHours=8;}
function save(){localStorage.setItem(KEY,JSON.stringify(data));render()}
function dayLogs(){return data.logs.filter(x=>x.date===today())}
function sum(key){return dayLogs().reduce((a,x)=>a+(Number(x[key])||0),0)}
function fmt(n){return Math.round(n).toLocaleString('en-GB')}
function render(){
 document.documentElement.dataset.theme=data.settings.theme;
 $('todayLabel').textContent=new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'}).toUpperCase();
 const cal=sum('cal'),p=sum('p'),c=sum('c'),f=sum('f'),target=Number(data.settings.cal)||2140;
 $('calRemain').textContent=fmt(Math.max(0,target-cal));$('calSummary').textContent=`${fmt(cal)} / ${fmt(target)} kcal`;$('calProgress').style.width=Math.min(100,cal/target*100)+'%';
 $('proteinValue').textContent=p+'g';$('carbValue').textContent=c+'g';$('fatValue').textContent=f+'g';
 $('proteinTarget').textContent='Target '+data.settings.p+'g';$('carbTarget').textContent='Target '+data.settings.c+'g';$('fatTarget').textContent='Target '+data.settings.f+'g';
 const weights=data.logs.filter(x=>x.type==='weight');$('weightValue').textContent=weights.length?weights[weights.length-1].weight:'—';$('weightGoal').textContent='Goal: '+data.settings.goal+' lb';
 if(data.water.date!==today())data.water={date:today(),count:0};$('waterCount').textContent=`${data.water.count} / 8`;$('waterGlasses').innerHTML=Array.from({length:8},(_,i)=>`<span class="glass ${i<data.water.count?'filled':''}">💧</span>`).join('');
 if(data.steps.date!==today())data.steps={date:today(),count:0};$('stepsValue').textContent=fmt(data.steps.count);$('stepsInput').value=data.steps.count||'';
 $('recentList').innerHTML=dayLogs().slice().reverse().slice(0,5).map(x=>`<div class="recent-item"><span>${esc(x.label)}</span><strong>${esc(x.detail)}</strong></div>`).join('')||'<p class="muted">Your entries will appear here.</p>';
 $('fastHours').value=data.fastHours||16;$('eatHours').value=data.eatHours||8;renderFast();validateFastSchedule(false);
}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function renderFast(){
 if(!data.fast){$('fastStatus').textContent='NOT STARTED';$('fastTitle').textContent='Your fast, your pace';$('fastTimer').textContent='00:00:00';$('fastSub').textContent='Set your fasting and eating window below.';$('fastProgress').style.width='0%';$('fastStart').disabled=false;$('fastEnd').disabled=true;return}
 const elapsed=Math.max(0,Date.now()-data.fast.start),duration=data.fast.hours*3600000,remaining=Math.max(0,duration-elapsed),h=Math.floor(remaining/3600000),m=Math.floor(remaining%3600000/60000),s=Math.floor(remaining%60000/1000);
 $('fastStatus').textContent='FAST IN PROGRESS';$('fastTitle').textContent='You’re doing great';$('fastTimer').textContent=[h,m,s].map(x=>String(x).padStart(2,'0')).join(':');$('fastSub').textContent=remaining?'Time remaining in your planned fast':'Planned fast complete — listen to your body.';
 $('fastProgress').style.width=Math.min(100,elapsed/duration*100)+'%';$('fastStart').disabled=true;$('fastEnd').disabled=false;
}
function validateFastSchedule(showMessage=true){
 const fast=Number($('fastHours').value),eat=Number($('eatHours').value),message=$('fastConfigMessage');
 const valid=Number.isInteger(fast)&&Number.isInteger(eat)&&fast>=1&&fast<=23&&eat>=1&&eat<=23&&fast+eat===24;
 if(message){message.textContent=valid?'✓ Your schedule adds up to 24 hours.':`Your windows must total 24 hours (currently ${Number.isFinite(fast)&&Number.isFinite(eat)?fast+eat:'—'}).`;message.classList.toggle('schedule-valid',valid);message.classList.toggle('schedule-invalid',!valid);}
 if(showMessage&&!valid)message?.setAttribute('role','alert');
 return valid;
}
function syncFastSchedule(changed){
 const input=$(changed),other=$(changed==='fastHours'?'eatHours':'fastHours'),value=Number(input.value);
 if(input.value.trim()===''||!Number.isInteger(value)||value<1||value>23){validateFastSchedule();return;}
 other.value=String(24-value);
 data.fastHours=Number($('fastHours').value);data.eatHours=Number($('eatHours').value);
 localStorage.setItem(KEY,JSON.stringify(data));
 validateFastSchedule();
}
$('fastHours').addEventListener('input',()=>syncFastSchedule('fastHours'));
$('eatHours').addEventListener('input',()=>syncFastSchedule('eatHours'));
$('fastHours').addEventListener('change',()=>syncFastSchedule('fastHours'));
$('eatHours').addEventListener('change',()=>syncFastSchedule('eatHours'));
$('fastStart').onclick=()=>{
 if(!validateFastSchedule()){alert('Please set a valid 24-hour cycle. Your fasting window and eating window must add up to exactly 24 hours.');return;}
 data.fastHours=Number($('fastHours').value);data.eatHours=Number($('eatHours').value);
 data.fast={start:Date.now(),hours:data.fastHours};save();
};
$('fastEnd').onclick=()=>{if(data.fast){data.logs.push({type:'fast',date:today(),label:'Fasting session',detail:`${((Date.now()-data.fast.start)/3600000).toFixed(1)} hours`});data.fast=null;save()}};
$('waterAdd').onclick=()=>{data.water.count=Math.min(99,data.water.count+1);save()};
$('stepsSave').onclick=()=>{data.steps.count=Math.max(0,Number($('stepsInput').value)||0);save()};
function openEntry(type){
 const configs={
 food:{title:'Log food',fields:[['Food / meal','text','e.g. Chicken wrap','label'],['Calories (kcal)','number','0','cal'],['Protein (g)','number','0','p'],['Carbs (g)','number','0','c'],['Fat (g)','number','0','f']]},
 weight:{title:'Log weight',fields:[['Weight (lb)','number','e.g. 218','weight'],['Waist (inches, optional)','number','Optional','waist']]},
 workout:{title:'Log workout',fields:[['Workout','text','e.g. Upper body','label'],['Duration (minutes)','number','0','duration'],['Notes','text','Optional','notes']]},
 sleep:{title:'Log sleep',fields:[['Hours slept','number','e.g. 7.5','sleep'],['Sleep quality (1–5)','number','3','quality']]}
 };
 const cfg=configs[type];$('dialogTitle').textContent=cfg.title;
 $('dialogFields').innerHTML=cfg.fields.map(([label,kind,ph,key])=>`<label>${label}<input name="${key}" type="${kind}" placeholder="${ph}" ${kind==='number'?'step="any"':''}></label>`).join('');
 $('entryForm').dataset.type=type;$('entryDialog').showModal();
}
$('entryForm').onsubmit=e=>{if(e.submitter?.value==='cancel')return;e.preventDefault();const type=e.currentTarget.dataset.type,fd=new FormData(e.currentTarget),v=Object.fromEntries(fd.entries());let item={type,date:today(),label:'',detail:''};
 if(type==='food'){item.label=v.label||'Food';for(const k of ['cal','p','c','f'])item[k]=Number(v[k])||0;item.detail=`${item.cal} kcal`}
 if(type==='weight'){item.weight=Number(v.weight)||0;item.waist=Number(v.waist)||0;item.label='Weight';item.detail=item.weight+' lb'}
 if(type==='workout'){item.label=v.label||'Workout';item.duration=Number(v.duration)||0;item.notes=v.notes;item.detail=item.duration+' min'}
 if(type==='sleep'){item.sleep=Number(v.sleep)||0;item.quality=Number(v.quality)||0;item.label='Sleep';item.detail=item.sleep+' hours'}
 data.logs.push(item);$('entryDialog').close();save();
};
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{const t=b.dataset.tab;if(['food','workout'].includes(t))openEntry(t);else if(t==='weight')openEntry('weight');else if(t==='sleep')openEntry('sleep');else if(t==='progress')showProgress();else if(t==='more')$('settingsDialog').showModal();document.querySelectorAll('.bottom-nav button').forEach(x=>x.classList.toggle('active',x===b))}));
function showProgress(){const w=data.logs.filter(x=>x.type==='weight');alert('Weight entries: '+w.length+'\n'+(w.length?w.map(x=>x.date+': '+x.weight+' lb').join('\n'):'No weight entries yet.'))}
$('settingsBtn').onclick=()=>$('settingsDialog').showModal();
$('settingsDialog').querySelector('form').onsubmit=e=>{if(e.submitter?.value==='cancel')return;e.preventDefault();data.settings={theme:$('themeSelect').value,cal:Number($('calTarget').value)||2140,p:Number($('pTarget').value)||160,c:Number($('cTarget').value)||220,f:Number($('fTarget').value)||70,goal:Number($('goalWeight').value)||180};$('settingsDialog').close();save()};
$('settingsDialog').addEventListener('close',()=>{});
$('exportData').onclick=()=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='fittrack-backup.json';a.click();URL.revokeObjectURL(url)};
$('clearData').onclick=()=>{if(confirm('Delete all FitTrack data from this browser? This cannot be undone.')){localStorage.removeItem(KEY);location.reload()}};
$('themeSelect').value=data.settings.theme;$('calTarget').value=data.settings.cal;$('pTarget').value=data.settings.p;$('cTarget').value=data.settings.c;$('fTarget').value=data.settings.f;$('goalWeight').value=data.settings.goal;
render();timerInterval=setInterval(renderFast,1000);
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
