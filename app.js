const $=id=>document.getElementById(id);
const KEY='fittrack-v1';
const ACCOUNTS_KEY='fittrack-accounts-v1';
const DEFAULT_DATA=()=>({settings:{theme:'dark',cal:2140,p:160,c:220,f:70,goal:180},logs:[],savedFoods:[],water:{date:today(),count:0},steps:{date:today(),count:0},fast:null,fastHours:16,eatHours:8});
let currentAccount=null,accountKey=null,saveQueue=Promise.resolve();
const today=()=>new Date().toISOString().slice(0,10);
let data=DEFAULT_DATA();
let timerInterval;

const bytesToB64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const b64ToBytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const getAccounts=()=>{try{return JSON.parse(localStorage.getItem(ACCOUNTS_KEY)||'[]')}catch{return []}};
const putAccounts=accounts=>localStorage.setItem(ACCOUNTS_KEY,JSON.stringify(accounts));
const isLocalAdmin=()=>!!getAccounts().find(a=>a.username.toLowerCase()===String(currentAccount||'').toLowerCase())?.admin;
function renderAccountAdminPanel(){
 const panel=$('accountAdminPanel');if(!panel)return;
 const accounts=getAccounts(),admins=accounts.filter(a=>a.admin),admin=isLocalAdmin();
 if(!currentAccount){panel.hidden=true;return;}
 panel.hidden=false;
 if(!admins.length){
  panel.innerHTML='<h3>Device account administrator</h3><p class="tiny muted">No administrator is assigned on this browser yet. You can make the currently signed-in profile the local administrator.</p><button class="secondary full" id="claimLocalAdmin" type="button">Make this profile an admin</button>';
  return;
 }
 if(!admin){panel.innerHTML='<h3>Account management</h3><p class="tiny muted">Local account management is available to a device administrator.</p>';return;}
 panel.innerHTML='<h3>Manage local profiles</h3><p class="tiny muted">These profiles exist only in this browser. Admin status is a local device setting, not server-enforced security.</p>'+accounts.map(a=>{
  const self=a.username.toLowerCase()===String(currentAccount).toLowerCase();
  const lastAdmin=!!a.admin&&admins.length===1;
  return '<div class="admin-account"><div><strong>'+esc(a.username)+'</strong><small>'+(a.admin?'Administrator': 'Standard profile')+(self?' · Current profile':'')+'</small></div><div class="admin-actions">'+(self?'': '<button class="secondary" type="button" data-admin-toggle="'+esc(a.username)+'" '+(lastAdmin?'disabled':'')+'>'+(a.admin?'Remove admin':'Make admin')+'</button><button class="secondary danger" type="button" data-account-delete="'+esc(a.username)+'" '+(lastAdmin?'disabled':'')+'>Remove</button>')+'</div></div>';
 }).join('');
}
async function deriveAccountKey(password,salt){
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function encryptProfile(profile,key){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(profile)));
 return {iv:bytesToB64(iv),ciphertext:bytesToB64(encrypted)};
}
async function decryptProfile(account,key){
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64ToBytes(account.iv)},key,b64ToBytes(account.ciphertext));
 return JSON.parse(new TextDecoder().decode(plain));
}
function refreshAccountChoices(){
 const select=$('authUsername'),accounts=getAccounts();
 select.innerHTML=accounts.map(a=>'<option value="'+esc(a.username)+'">'+esc(a.username)+'</option>').join('');
 $('usernameWrap').hidden=accounts.length===0;
 if(!accounts.length){$('authTitle').textContent='Create your profile';$('authIntro').textContent='Set up your private FitTrack profile on this device.';setAuthMode(true);}
}
function setAuthMode(create){
 $('authForm').dataset.mode=create?'create':'login';
 $('authTitle').textContent=create?'Create your profile':'Welcome back';
 $('authIntro').textContent=create?'Choose a username and password. Your data will be encrypted on this device.':'Log in to open your private FitTrack profile on this device.';
 $('usernameWrap').hidden=create||getAccounts().length===0;
 $('authUsername').required=!create&&getAccounts().length>0;
 $('newUsernameWrap').hidden=!create;$('newUsername').required=create;
 $('confirmPasswordWrap').hidden=!create;$('confirmPassword').required=create;
 $('authSubmit').textContent=create?'Create profile':'Log in';
 $('authModeToggle').textContent=create?'I already have a profile':'Create a new profile';
 $('authPassword').value='';$('confirmPassword').value='';$('authMessage').textContent='';
 $('authPassword').autocomplete=create?'new-password':'current-password';
}
async function persistCurrentAccount(){
 if(!currentAccount||!accountKey)return;
 const encrypted=await encryptProfile(data,accountKey),accounts=getAccounts();
 const index=accounts.findIndex(a=>a.username.toLowerCase()===currentAccount.toLowerCase());
 if(index<0)throw new Error('Profile not found');
 accounts[index]={...accounts[index],...encrypted};putAccounts(accounts);
}
async function unlockAccount(username,password){
 const account=getAccounts().find(a=>a.username.toLowerCase()===username.toLowerCase());
 if(!account)throw new Error('Profile not found.');
 const key=await deriveAccountKey(password,b64ToBytes(account.salt));
 const profile=await decryptProfile(account,key);
 if(!profile||!Array.isArray(profile.logs)||!profile.settings)throw new Error('Profile data is invalid.');
 currentAccount=account.username;accountKey=key;data=profile;if(!Array.isArray(data.savedFoods))data.savedFoods=[];
 if(!Number.isInteger(Number(data.fastHours))||!Number.isInteger(Number(data.eatHours))||Number(data.fastHours)+Number(data.eatHours)!==24){data.fastHours=16;data.eatHours=8;}
 $('authScreen').hidden=true;$('appShell').hidden=false;$('profileName').textContent=currentAccount;
 $('themeSelect').value=data.settings.theme||'dark';$('calTarget').value=data.settings.cal||2140;$('pTarget').value=data.settings.p||160;$('cTarget').value=data.settings.c||220;$('fTarget').value=data.settings.f||70;$('goalWeight').value=data.settings.goal||180;
 render();renderFast();
}
async function createAccount(username,password){
 const accounts=getAccounts();
 if(accounts.some(a=>a.username.toLowerCase()===username.toLowerCase()))throw new Error('That username is already taken on this device.');
 const salt=crypto.getRandomValues(new Uint8Array(16)),key=await deriveAccountKey(password,salt);
 let initial=DEFAULT_DATA(),legacy=localStorage.getItem(KEY);
 if(legacy){try{initial={...initial,...JSON.parse(legacy)}}catch{}}
 const encrypted=await encryptProfile(initial,key);
 accounts.push({username,admin:accounts.length===0,salt:bytesToB64(salt),...encrypted});putAccounts(accounts);
 if(legacy)localStorage.removeItem(KEY);
 currentAccount=username;accountKey=key;data=initial;if(!Array.isArray(data.savedFoods))data.savedFoods=[];
 $('authScreen').hidden=true;$('appShell').hidden=false;$('profileName').textContent=username;
 render();renderFast();
}

const EXERCISES=[
 {name:'Bodyweight squat',group:'Legs',equipment:'Bodyweight',dose:'3 sets × 8–12 reps',how:'Stand with feet about shoulder-width apart. Sit your hips back, keep your chest lifted and knees tracking over your toes. Use a chair as a target if helpful.',video:'aclHkVaku9U'},
 {name:'Reverse lunge',group:'Legs',equipment:'Bodyweight',dose:'2 sets × 8 each side',how:'Step one foot back, lower only as far as comfortable, then push through the front foot to stand. Hold a wall for balance.',video:'cfA133MhAYs'},
 {name:'Glute bridge',group:'Legs',equipment:'Bodyweight',dose:'3 sets × 10–15 reps',how:'Lie on your back with knees bent. Brace gently, squeeze your glutes and lift your hips without arching your lower back.',video:'8bbE64NuDTU'},
 {name:'Incline push-up',group:'Chest',equipment:'Bodyweight',dose:'3 sets × 6–10 reps',how:'Place hands on a sturdy raised surface. Keep your body in a straight line, lower your chest towards your hands and press away.',video:'4dF1DOWzf20'},
 {name:'Dumbbell floor press',group:'Chest',equipment:'Dumbbell',dose:'3 sets × 8–12 reps',how:'Lie on the floor with knees bent. Start with dumbbells over your chest, lower until upper arms touch the floor, then press up smoothly.',video:'T0Y3OBF1bNI'},
 {name:'One-arm dumbbell row',group:'Back',equipment:'Dumbbell',dose:'3 sets × 8–12 each side',how:'Support one hand on a bench or sturdy surface. Pull the dumbbell towards your hip, keeping your back steady, then lower slowly.',video:'pYcpY20QaE8'},
 {name:'Bird dog',group:'Core',equipment:'Bodyweight',dose:'2 sets × 8 each side',how:'Start on hands and knees. Extend opposite arm and leg while keeping hips level. Pause, return slowly and switch sides.',video:'ZTFwR6PU1ek'},
 {name:'Dead bug',group:'Core',equipment:'Bodyweight',dose:'2 sets × 8 each side',how:'Lie on your back with arms up and knees bent. Slowly lower opposite arm and leg while keeping your lower back gently supported.',video:'4XLEnwUr1d8'},
 {name:'Dumbbell shoulder press',group:'Shoulders',equipment:'Dumbbell',dose:'2 sets × 8–10 reps',how:'Stand or sit tall. Start dumbbells near shoulder height and press overhead without leaning back. Use a light weight.',video:'qEwKCR5JCog'},
 {name:'Dumbbell biceps curl',group:'Arms',equipment:'Dumbbell',dose:'2 sets × 10–12 reps',how:'Keep elbows close to your sides. Curl the weights without swinging, then lower slowly.',video:'ykJmrZ5v0Oo'},
 {name:'Triceps extension',group:'Arms',equipment:'Dumbbell',dose:'2 sets × 10 reps',how:'Use one light dumbbell with both hands overhead. Bend elbows carefully, then straighten without flaring them wide.',video:'T1EO7u2n7WU'}
];

const RECIPE_DB={
 protein:{chicken:['Chicken breast',160,264,50,0,6],turkey:['Turkey breast',160,216,46,0,2],beef:['Lean beef mince',150,255,39,0,10],pork:['Lean pork',150,216,39,0,6],tuna:['Tuna',130,150,33,0,1],salmon:['Salmon',140,291,31,0,18],eggs:['Eggs',2,144,13,1,10],tofu:['Firm tofu',180,259,31,5,15]},
 carb:{rice:['Rice (dry)',65,234,5,51,1],potato:['Potatoes',220,169,4,38,0],sweetpotato:['Sweet potato',200,172,3,40,0],pasta:['Pasta (dry)',70,250,9,50,1],wrap:['Wholemeal wrap',65,190,6,31,5],couscous:['Couscous (dry)',65,244,8,50,1],noodles:['Noodles (dry)',65,230,8,45,2]},
 veg:{broccoli:['Broccoli',100,34,3,7,0],peas:['Peas',80,65,4,12,0],pepper:['Peppers',80,25,1,5,0],spinach:['Spinach',60,14,2,2,0],carrot:['Carrots',80,33,1,8,0],tomato:['Tomatoes',100,18,1,4,0],onion:['Onion',50,20,1,5,0],mushroom:['Mushrooms',80,18,2,3,0]},
 extra:{yogurt:['Greek yoghurt',40,24,4,1,0],cheese:['Cheese',20,80,5,0,7],oliveoil:['Olive oil',5,45,0,0,5],beans:['Mixed beans',60,70,5,12,0]}
};
let activeRecipe=null;
function pickRecipeIngredient(group){
 const keyName=String(group).toLowerCase(),database=RECIPE_DB[keyName];
 if(!database)throw new Error('Recipe ingredient group is unavailable: '+keyName);
 const keys=[...document.querySelectorAll('input[name="recipe'+group+'"]:checked')].map(x=>x.value);
 const all=Object.keys(database),pool=(keys.length?keys:all).filter(key=>database[key]);
 if(!pool.length)throw new Error('Choose at least one '+keyName+' ingredient.');
 const key=pool[Math.floor(Math.random()*pool.length)],v=database[key];
 return {name:v[0],g:v[1],cal:v[2],p:v[3],c:v[4],f:v[5]};
}
function showRecipe(r){
 activeRecipe=r;
 $('recipeResult').innerHTML='<div class="recipe-output"><p class="eyebrow">YOUR GENERATED MEAL</p><h4>'+esc(r.name)+'</h4><div class="recipe-macros"><strong>'+Math.round(r.cal)+' kcal</strong><span>Protein '+Math.round(r.p)+'g · Carbs '+Math.round(r.c)+'g · Fat '+Math.round(r.f)+'g per serving</span></div><p class="tiny muted">Estimated values per serving; brands and cooking methods vary.</p><h4>Ingredients for '+r.servings+' serving(s)</h4><ul>'+r.ingredients.map(x=>'<li>'+x.g+'g '+esc(x.name)+'</li>').join('')+'</ul><h4>Method</h4><ol>'+r.steps.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol><div class="grid two"><button class="secondary" id="saveGeneratedRecipe" type="button">☆ Save recipe</button><button class="primary" id="logGeneratedRecipe" type="button">Add 1 serving to diary</button></div></div>';
}
function generateRecipe(){
 try{
 const p=pickRecipeIngredient('Protein'),c=pickRecipeIngredient('Carb'),v=pickRecipeIngredient('Veg');
 const extras=[...document.querySelectorAll('input[name="recipeExtra"]:checked')].map(x=>RECIPE_DB.extra[x.value]).filter(Boolean).slice(0,2).map(x=>({name:x[0],g:x[1],cal:x[2],p:x[3],c:x[4],f:x[5]}));
 const focus=$('recipeGoal').value;
 if(focus==='lower-calorie'){const ratio=.8;c.g=Math.round(c.g*ratio);for(const key of ['cal','p','c','f'])c[key]*=ratio;}
 if(focus==='high-protein'){const ratio=1.2;p.g=Math.round(p.g*ratio);for(const key of ['cal','p','c','f'])p[key]*=ratio;}
 const parts=[p,c,v,...extras],servings=Number($('recipeServings').value)||1;
 const totals=parts.reduce((t,x)=>({cal:t.cal+x.cal,p:t.p+x.p,c:t.c+x.c,f:t.f+x.f}),{cal:0,p:0,c:0,f:0});
 const style=$('recipeStyle').value==='any'?['bowl','stir-fry','tray'][Math.floor(Math.random()*3)]:$('recipeStyle').value;
 const title=p.name+' '+(style==='stir-fry'?'stir-fry':style==='tray'?'one-pan plate':'power bowl');
 const steps=style==='stir-fry'?['Prepare and chop the ingredients.','Cook the protein in a non-stick pan until safely cooked through.','Add vegetables and cook until tender-crisp.','Prepare the '+c.name.toLowerCase()+' according to the packet instructions.','Combine, season with herbs, spices or a little sauce, and serve.']:style==='tray'?['Heat oven to 200°C (180°C fan).','Prepare and chop the vegetables and carbohydrate.','Roast until tender, adding the protein as appropriate.','Ensure the protein is safely cooked through.','Season and serve.']:['Prepare the '+c.name.toLowerCase()+' according to the packet instructions.','Cook the protein in a pan until safely cooked through.','Steam, boil or pan-cook the vegetables until tender.','Add your selected extras and season to taste.','Arrange in a bowl and serve.'];
 if($('recipeTime').value==='quick')steps.push('Shortcut: use microwave rice or pre-chopped vegetables to save time.');
 showRecipe({name:title,servings,ingredients:parts.map(x=>({name:x.name,g:Math.round(x.g*servings)})),steps,cal:totals.cal,p:totals.p,c:totals.c,f:totals.f,createdAt:today()});
 }catch(error){
  console.error('FitTrack recipe generation failed:',error);
  $('recipeResult').innerHTML='<p class="tiny" role="alert">Sorry, the meal could not be generated. Check your ingredient selections and try again.</p>';
 }
}
function renderSavedRecipes(){
 const list=data.savedRecipes||[];$('savedRecipes').innerHTML=list.map((r,i)=>'<div class="food-log-item"><div><strong>'+esc(r.name)+'</strong><small>'+Math.round(r.cal)+' kcal · '+Math.round(r.p)+'g protein per serving</small></div><button class="secondary recipe-view" type="button" data-recipe-view="'+i+'">View</button></div>').join('')||'<p class="muted">Save a recipe to keep it here.</p>';
}
function renderWorkoutPlan(){
 const p=data.trainingPlan;if(!p){$('trainingPlanResult').innerHTML='<p class="muted">Your schedule will appear here once generated.</p>';return;}
 const start=new Date(p.startDate+'T12:00:00'),week=Math.max(1,Math.floor((Date.now()-start.getTime())/604800000)+1),recovery=week%4===0,scale=recovery?.9:Math.min(1.3,1+(week-1)*.05);
 const weights=data.logs.filter(x=>x.type==='weight'&&Number(x.weight)>0),latest=weights[weights.length-1],goal=Number(data.settings.goal)||180;
 const due=!latest||Math.floor((Date.now()-new Date(latest.date+'T12:00:00').getTime())/86400000)>=7,walkMinutes=Math.min(30,10+Math.floor((week-1)/2)*5);
 const sessions=p.days.map((d,i)=>{
  const date=new Date(start);date.setDate(date.getDate()+((d.index+7-start.getDay())%7)+7*(week-1));
  const dateText=date.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
  const sessionDate=date.toISOString().slice(0,10),done=data.logs.some(x=>x.type==='workout'&&x.date===sessionDate&&x.label===d.name+' training plan');
  return '<div class="plan-day"><div class="section-head"><div><strong>'+esc(d.name)+'</strong><small>'+dateText+' · '+esc(p.time)+'</small></div><span class="pill">'+d.minutes+' min</span></div><ul>'+d.exercises.map(x=>'<li><strong>'+esc(x.name)+'</strong><span>'+x.sets+' sets × '+Math.max(5,Math.round(x.reps*scale))+' reps'+(x.side?' each side':'')+'</span><small>'+esc(x.how)+'</small></li>').join('')+'</ul><button class="secondary full plan-complete" data-plan-day="'+i+'" data-plan-date="'+sessionDate+'" type="button" '+(done?'disabled':'')+'>'+(done?'✓ Completed':'Mark session complete')+'</button></div>';
 }).join('');
 $('trainingPlanResult').innerHTML='<p class="tiny muted" id="planSaveStatus">Your plan has been generated.</p><div class="plan-summary"><strong>Week '+week+' · '+(recovery?'Recovery week':week===1?'Foundation week':'Progressive training')+'</strong><span>Current weight: '+(latest?Number(latest.weight).toFixed(1)+' lb':'Not logged')+' · Target: '+goal+' lb</span><span>'+p.days.length+' training days · '+esc(p.level)+' · '+esc(p.equipment)+'</span></div>'+(due?'<div class="weekly-checkin"><strong>Weekly weigh-in</strong><p class="tiny muted">Log this week’s weight to keep your progress up to date.</p><button class="secondary full" id="planWeighIn" type="button">＋ Log weekly weight</button></div>':'')+(p.goal==='fat-loss'?'<div class="weekly-checkin"><strong>Optional daily movement</strong><p class="tiny muted">Aim for an easy '+walkMinutes+' minute walk on non-training days. This gradually builds by 5 minutes every two weeks, up to 30 minutes. Keep it comfortable and adjust for recovery.</p></div>':'')+'<p class="tiny muted">Rest days: take a break or choose gentle walking and mobility.</p>'+sessions+'<button class="secondary full" id="rebuildPlan" type="button">Update plan settings</button>';
}
function createTrainingPlan(){
 try{
 const button=$('generatePlan');button.disabled=true;button.textContent='Building your plan…';
 const count=Number($('planDays').value)||3,dayIndexes=[1,3,5,0,2,4].slice(0,count),equipment=$('planEquipment').value,level=$('planLevel').value,goal=$('planGoal').value,minutes=Number($('planMinutes').value)||30;
 const pool=EXERCISES.filter(x=>equipment==='none'?x.equipment==='Bodyweight':equipment==='basic'?['Bodyweight','Dumbbell'].includes(x.equipment):true);
 const wanted=goal==='muscle'||goal==='strength'?['Legs','Chest','Back','Shoulders','Arms','Core']:['Legs','Chest','Back','Core'];
 const days=dayIndexes.map((index,i)=>{
  const candidates=pool.filter(x=>wanted.includes(x.group));
  const picked=candidates.filter((x,j)=>j%count===i).slice(0,4);
  const fallback=candidates.slice(i*2,i*2+4);
  const exercises=(picked.length?picked:fallback.length?fallback:candidates.slice(0,4));
  return {index,name:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][index],minutes,exercises:exercises.map(x=>({name:x.name,how:x.how,sets:level==='beginner'?2:3,reps:level==='beginner'?8:10,side:/each side/.test(x.dose)}))};
 });
 if(!days.length||days.some(day=>!day.exercises.length))throw new Error('No suitable exercises were found for these settings.');
 data.trainingPlan={goal,location:$('planLocation').value,equipment,level,minutes,time:$('planTime').value||'06:00',startDate:$('planStart').value||today(),days};
 renderWorkoutPlan();
 save().then(saved=>{
  const status=$('planSaveStatus');
  if(status)status.textContent=saved?'Your plan is saved to this profile.':'Your plan is displayed, but could not be saved. Check device storage.';
 }).catch(error=>{console.error('FitTrack plan save failed:',error);});
 }catch(error){
  console.error('FitTrack training plan generation failed:',error);
  const detail=error&&error.message?error.message:String(error);
  $('trainingPlanResult').innerHTML='<p class="tiny" role="alert">Plan generation error: '+esc(detail)+'</p><p class="tiny muted">Please send this exact error message to support so it can be fixed.</p>';
 }finally{
  const button=$('generatePlan');button.disabled=false;button.textContent='Create my weekly plan';
 }
}
$('generateRecipe').onclick=generateRecipe;
$('recipeResult').addEventListener('click',async e=>{
 if(e.target.id==='saveGeneratedRecipe'&&activeRecipe){data.savedRecipes=data.savedRecipes||[];data.savedRecipes.unshift(activeRecipe);await save();renderSavedRecipes();e.target.textContent='✓ Saved';}
 if(e.target.id==='logGeneratedRecipe'&&activeRecipe){const r=activeRecipe;data.logs.push({type:'food',date:today(),label:r.name+' (1 serving)',detail:Math.round(r.cal)+' kcal',cal:r.cal,p:r.p,c:r.c,f:r.f,amountLabel:'1 serving'});await save();renderFoodDiary();e.target.textContent='✓ Added';}
});
$('savedRecipes').addEventListener('click',e=>{const b=e.target.closest('[data-recipe-view]');if(b){const r=(data.savedRecipes||[])[Number(b.dataset.recipeView)];if(r)showRecipe(r);}});
$('generatePlan').onclick=createTrainingPlan;
$('trainingPlanResult').addEventListener('click',async e=>{
 if(e.target.id==='planWeighIn'){openEntry('weight');return;}
 if(e.target.id==='rebuildPlan'){return;}
 const b=e.target.closest('[data-plan-day]');if(b){const d=data.trainingPlan.days[Number(b.dataset.planDay)];data.logs.push({type:'workout',date:b.dataset.planDate,label:d.name+' training plan',duration:d.minutes,detail:d.minutes+' min',notes:d.exercises.map(x=>x.name).join(', ')});await save();b.textContent='✓ Completed';b.disabled=true;}
});

function renderExercises(){
 const group=$('exerciseFilter').value,equipment=$('equipmentFilter').value;
 const list=EXERCISES.filter(x=>(group==='all'||x.group===group)&&(equipment==='all'||x.equipment===equipment));
 $('exerciseList').innerHTML=list.map((x,i)=>'<div class="exercise-card"><div class="exercise-meta">'+esc(x.group.toUpperCase())+' · '+esc(x.equipment.toUpperCase())+'</div><h4>'+esc(x.name)+'</h4><strong class="tiny">'+esc(x.dose)+'</strong><div class="exercise-actions"><button class="primary" type="button" data-exercise-log="'+esc(x.name)+'">Log this exercise</button><button class="secondary" type="button" data-exercise-how="'+i+'" aria-expanded="false">How to do this exercise</button></div><div class="exercise-how" data-exercise-instructions="'+i+'" hidden><p>'+esc(x.how)+'</p><div class="video-frame"><iframe data-video-id="'+esc(x.video)+'" title="How to do '+esc(x.name)+'" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="video-link" href="https://www.youtube.com/watch?v='+esc(x.video)+'" target="_blank" rel="noopener noreferrer">Open this demonstration on YouTube ↗</a><p class="tiny muted">Start with a comfortable range and controlled movement. Stop if you feel pain, and choose a lighter option if needed.</p></div></div>').join('')||'<p class="muted">No exercises match those filters.</p>';
}
function renderWorkoutHistory(){
 const items=data.logs.filter(x=>x.type==='workout').slice().reverse();
 $('workoutHistory').innerHTML=items.map(x=>'<div class="recent-item"><span>'+esc(x.date+' · '+x.label)+'</span><strong>'+esc(x.detail)+'</strong></div>').join('')||'<p class="muted">No workouts logged yet.</p>';
}
function renderFoodDiary(){
 const items=dayLogs().filter(x=>x.type==='food');
 const totals=items.reduce((n,x)=>({cal:n.cal+(Number(x.cal)||0),p:n.p+(Number(x.p)||0),c:n.c+(Number(x.c)||0),f:n.f+(Number(x.f)||0)}),{cal:0,p:0,c:0,f:0});
 $('foodDayTotal').textContent=fmt(totals.cal)+' kcal';
 $('foodDayMacros').textContent='Protein '+totals.p.toFixed(1)+'g · Carbs '+totals.c.toFixed(1)+'g · Fat '+totals.f.toFixed(1)+'g';
 $('foodDiary').innerHTML=items.slice().reverse().map(x=>'<div class="food-log-item"><div><strong>'+esc(x.label)+'</strong><small>'+esc(x.amountLabel||'')+' · '+fmt(x.cal)+' kcal</small><small class="muted">P '+(Number(x.p)||0).toFixed(1)+'g · C '+(Number(x.c)||0).toFixed(1)+'g · F '+(Number(x.f)||0).toFixed(1)+'g</small></div><button class="icon-btn food-delete" type="button" data-food-delete="'+data.logs.indexOf(x)+'" aria-label="Delete '+esc(x.label)+'">×</button></div>').join('')||'<p class="muted">Nothing logged yet.</p>';
 $('savedFoods').innerHTML=(data.savedFoods||[]).map((x,i)=>'<div class="food-log-item"><div><strong>'+esc(x.label)+'</strong><small>'+fmt(x.cal)+' kcal · P '+(Number(x.p)||0)+'g · C '+(Number(x.c)||0)+'g · F '+(Number(x.f)||0)+'g per 100'+(x.basis==='100ml'?' ml':' g')+'</small></div><div class="food-saved-actions"><button class="secondary food-quick-add" type="button" data-food-add="'+i+'">＋ Add</button><button class="icon-btn food-delete" type="button" data-food-remove="'+i+'" aria-label="Remove '+esc(x.label)+' from saved foods">×</button></div></div>').join('')||'<p class="muted">No saved foods yet. Add a food below, then tap “Save food for later”.</p>';
}
function renderProgress(){
 const weights=data.logs.filter(x=>x.type==='weight'&&Number(x.weight)>0).slice().sort((a,b)=>a.date.localeCompare(b.date));
 const latest=weights[weights.length-1],first=weights[0],goal=Number(data.settings.goal)||180;
 $('progressWeightCount').textContent=weights.length+' entries';
 $('progressLatest').textContent=latest?Number(latest.weight).toFixed(1)+' lb':'—';
 $('progressGoal').textContent=goal+' lb';
 const change=latest&&first?Number(latest.weight)-Number(first.weight):null;
 $('progressChange').textContent=change===null?'—':(change>0?'+':'')+change.toFixed(1)+' lb';
 $('progressToGoal').textContent=latest?Math.abs(Number(latest.weight)-goal).toFixed(1)+' lb '+(Number(latest.weight)>goal?'to lose':Number(latest.weight)<goal?'below goal':'at goal'):'—';
 const cutoff=new Date();cutoff.setDate(cutoff.getDate()-6);const cutoffDate=cutoff.toISOString().slice(0,10);
 const recentWeights=weights.filter(x=>x.date>=cutoffDate);
 const avg=recentWeights.length?recentWeights.reduce((n,x)=>n+Number(x.weight),0)/recentWeights.length:null;
 $('progressWeeklyAverage').textContent=avg===null?'—':avg.toFixed(1)+' lb';
 $('progressWeeklyCount').textContent=recentWeights.length?recentWeights.length+' weigh-in'+(recentWeights.length===1?'':'s')+' in last 7 days':'No weigh-ins in last 7 days';
 const weekLogs=data.logs.filter(x=>x.date>=cutoffDate);
 $('progressWorkouts').textContent=weekLogs.filter(x=>x.type==='workout').length;
 const sleep=weekLogs.filter(x=>x.type==='sleep'&&Number(x.sleep)>0);
 $('progressSleep').textContent=sleep.length?(sleep.reduce((n,x)=>n+Number(x.sleep),0)/sleep.length).toFixed(1)+'h':'—';
 const measures=data.logs.filter(x=>x.type==='weight'&&Number(x.waist)>0).slice().sort((a,b)=>a.date.localeCompare(b.date));
 const latestWaist=measures[measures.length-1],firstWaist=measures[0];
 $('progressWaist').textContent=latestWaist?Number(latestWaist.waist).toFixed(1)+' in':'—';
 $('progressWaistChange').textContent=measures.length>1?((Number(latestWaist.waist)-Number(firstWaist.waist)>0?'+':'')+(Number(latestWaist.waist)-Number(firstWaist.waist)).toFixed(1)+' in since first'): 'Log more measurements to see change';
 $('weightHistory').innerHTML=weights.slice().reverse().slice(0,12).map(x=>'<div class="recent-item"><span>'+esc(x.date)+'</span><strong>'+Number(x.weight).toFixed(1)+' lb</strong></div>').join('')||'<p class="muted">Log your first weigh-in to start your history.</p>';
 $('measurementHistory').innerHTML=measures.slice().reverse().map(x=>'<div class="recent-item"><span>'+esc(x.date)+'</span><strong>'+Number(x.waist).toFixed(1)+' in</strong></div>').join('')||'<p class="muted">No measurements recorded yet.</p>';
 const chart=$('weightChart');
 if(!weights.length){chart.innerHTML='<p class="muted chart-empty">Your weight chart will appear after your first weigh-in.</p>';return;}
 const points=weights.slice(-12),vals=points.map(x=>Number(x.weight)),min=Math.min(...vals,goal),max=Math.max(...vals,goal),span=Math.max(2,max-min),low=min-span*.12,high=max+span*.12;
 const x=i=>points.length===1?160:18+i*(284/(points.length-1)),y=v=>12+(high-v)/(high-low)*104;
 const coords=points.map((p,i)=>x(i)+','+y(Number(p.weight))).join(' ');
 const goalVisible=goal>=low&&goal<=high,goalY=y(goal);
 const circles=points.map((p,i)=>'<circle cx="'+x(i)+'" cy="'+y(Number(p.weight))+'" r="3.5" fill="var(--accent)"><title>'+esc(p.date)+': '+Number(p.weight).toFixed(1)+' lb</title></circle>').join('');
 const firstLabel=points[0].date.slice(5),lastLabel=points[points.length-1].date.slice(5);
 chart.innerHTML='<svg class="weight-chart" viewBox="0 0 320 150" role="img" aria-label="Weight trend from '+esc(points[0].date)+' to '+esc(points[points.length-1].date)+'"><line x1="18" y1="116" x2="302" y2="116" stroke="var(--line)"/>'+(goalVisible?'<line x1="18" y1="'+goalY+'" x2="302" y2="'+goalY+'" stroke="var(--muted)" stroke-dasharray="4 4"/><text x="300" y="'+(goalY-5)+'" text-anchor="end" fill="var(--muted)" font-size="8">Goal '+goal+' lb</text>':'')+'<polyline points="'+coords+'" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'+circles+'<text x="18" y="140" fill="var(--muted)" font-size="9">'+esc(firstLabel)+'</text><text x="302" y="140" text-anchor="end" fill="var(--muted)" font-size="9">'+esc(lastLabel)+'</text></svg>';
}
function renderMore(){
 $('moreWaterCount').textContent=data.water.count+' glasses';
 $('moreWaterGlasses').innerHTML=waterDroplets();
 $('moreStepsValue').textContent=fmt(data.steps.count);
 $('moreStepsInput').value=data.steps.count||'';
 const sleeps=data.logs.filter(x=>x.type==='sleep').slice().reverse();
 $('sleepHistory').innerHTML=sleeps.slice(0,5).map(x=>'<div class="recent-item"><span>'+esc(x.date)+'</span><strong>'+esc(x.sleep)+' hours</strong></div>').join('')||'<p class="muted">No sleep entries yet.</p>';
}
function renderPages(){renderFoodDiary();renderWorkoutHistory();renderProgress();renderMore();renderSavedRecipes();renderWorkoutPlan();}
function nutritionTotals(){
 const amount=Math.max(0,Number($('foodAmount').value)||0),factor=amount/100;
 const cal=(Number($('foodCal').value)||0)*factor,p=(Number($('foodP').value)||0)*factor,c=(Number($('foodC').value)||0)*factor,f=(Number($('foodF').value)||0)*factor;
 $('foodTotalCal').textContent=fmt(cal)+' kcal';$('foodTotalMacros').textContent='P '+p.toFixed(1)+'g · C '+c.toFixed(1)+'g · F '+f.toFixed(1)+'g';
 return {cal:Math.round(cal*10)/10,p:Math.round(p*10)/10,c:Math.round(c*10)/10,f:Math.round(f*10)/10};
}
['foodAmount','foodCal','foodP','foodC','foodF'].forEach(id=>$(id).addEventListener('input',nutritionTotals));
function currentFoodTemplate(){
 return {label:$('foodName').value.trim(),basis:$('foodBasis').value,cal:Number($('foodCal').value)||0,p:Number($('foodP').value)||0,c:Number($('foodC').value)||0,f:Number($('foodF').value)||0};
}
function addFoodLog(template,amount){
 const factor=amount/100,cal=Math.round(template.cal*factor*10)/10,p=Math.round(template.p*factor*10)/10,c=Math.round(template.c*factor*10)/10,f=Math.round(template.f*factor*10)/10;
 data.logs.push({type:'food',date:today(),label:template.label,detail:fmt(cal)+' kcal',cal,p,c,f,amount,basis:template.basis,amountLabel:amount+' '+(template.basis==='100ml'?'ml':'g')});
 // Update the Food page's nutrition totals and diary directly; do not rely on
 // the dashboard render cycle to refresh this separate page.
 renderFoodDiary();
 render();
}
let labelPhotoUrl=null;
function clearLabelPhoto(){
 if(labelPhotoUrl){URL.revokeObjectURL(labelPhotoUrl);labelPhotoUrl=null;}
 $('labelPreview').removeAttribute('src');
 $('labelPreview').hidden=true;
 $('labelPhoto').value='';
 $('labelPhotoClear').hidden=true;
}
function resetFoodFields(){
 $('foodName').value='';
 ['foodCal','foodP','foodC','foodF'].forEach(id=>$(id).value=0);
 $('foodAmount').value=100;
 nutritionTotals();
}
$('saveFood').onclick=async()=>{
 const button=$('saveFood'),template=currentFoodTemplate(),amount=Number($('foodAmount').value);
 if(!template.label||!Number.isFinite(amount)||amount<=0){alert('Enter a food name and a valid amount.');return;}
 button.disabled=true;button.textContent='Adding…';
 try{
  addFoodLog(template,amount);
  const saved=await save();
  resetFoodFields();
  clearLabelPhoto();
  $('foodSaveStatus').textContent=saved?'Added to today’s diary.':'Added on screen, but not saved to this device. Please try again.';
 }finally{button.disabled=false;button.textContent="Add to today's diary";}
};
$('saveFoodFavourite').onclick=async()=>{
 const button=$('saveFoodFavourite'),template=currentFoodTemplate();
 if(!template.label){alert('Enter a food name first.');return;}
 if([template.cal,template.p,template.c,template.f].some(v=>!Number.isFinite(v)||v<0)){alert('Check the nutrition values before saving.');return;}
 button.disabled=true;
 try{
  const existing=(data.savedFoods||[]).findIndex(x=>x.label.toLowerCase()===template.label.toLowerCase()&&x.basis===template.basis);
  if(existing>=0)data.savedFoods[existing]=template;else data.savedFoods.push(template);
  renderFoodDiary();
  const saved=await save();
  $('foodSaveStatus').textContent=saved?(existing>=0?'Updated':'Saved')+' “'+template.label+'” in Saved foods below.':'Could not save this food to your profile. Please try again.';
 }finally{button.disabled=false;}
};
$('savedFoods').addEventListener('click',async e=>{
 const remove=e.target.closest('[data-food-remove]');
 if(remove){
  const index=Number(remove.dataset.foodRemove),item=data.savedFoods?.[index];if(!item)return;
  data.savedFoods.splice(index,1);renderFoodDiary();const saved=await save();$('foodSaveStatus').textContent=saved?'Removed from saved foods.':'Could not save that change. Please try again.';return;
 }
 const button=e.target.closest('[data-food-add]');if(!button)return;
 const item=data.savedFoods?.[Number(button.dataset.foodAdd)];if(!item)return;
 const amount=Number(prompt('How much did you have? Enter '+(item.basis==='100ml'?'ml':'g')+'.','100'));
 if(!Number.isFinite(amount)||amount<=0)return;
 addFoodLog(item,amount);renderFoodDiary();await save();
 $('foodSaveStatus').textContent='Added '+item.label+' to today’s diary.';
});
$('foodDiary').addEventListener('click',async e=>{
 const button=e.target.closest('[data-food-delete]');if(!button)return;
 const index=Number(button.dataset.foodDelete),item=data.logs[index];
 if(!item||item.type!=='food')return;
 if(!confirm('Remove '+item.label+' from today’s diary?'))return;
 data.logs.splice(index,1);renderFoodDiary();await save();
});
$('manualFood').onclick=()=>{
 resetFoodFields();clearLabelPhoto();$('foodSaveStatus').textContent='';
 $('ocrStatus').textContent='Your photo is processed in your browser. No image is uploaded.';
};
$('labelPhotoClear').onclick=()=>{
 clearLabelPhoto();$('ocrStatus').textContent='Photo removed. Your scanned nutrition values are unchanged.';
};
$('labelPhoto').addEventListener('change',async e=>{
 const file=e.target.files?.[0];if(!file)return;
 if(labelPhotoUrl)URL.revokeObjectURL(labelPhotoUrl);
 labelPhotoUrl=URL.createObjectURL(file);
 $('labelPreview').src=labelPhotoUrl;$('labelPreview').hidden=false;$('labelPhotoClear').hidden=false;
 if(!window.Tesseract){
  $('ocrStatus').textContent='Text recognition is unavailable. Enter the values manually.';
  clearLabelPhoto();return;
 }
 $('ocrStatus').textContent='Reading label…';
 try{
  const result=await Tesseract.recognize(file,'eng',{logger:m=>{if(m.status==='recognizing text')$('ocrStatus').textContent='Reading label… '+Math.round((m.progress||0)*100)+'%';}});
  const lines=result.data.text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const read=(patterns)=>{for(const line of lines){if(patterns.test(line)){const match=line.match(/([0-9]+(?:[.,][0-9]+)?)/);if(match)return Number(match[1].replace(',','.'));}}return null;};
  const readKcal=()=>{for(const line of lines){const match=line.match(/([0-9]+(?:[.,][0-9]+)?)\s*kcal/i);if(match)return Number(match[1].replace(',','.'));}return read(/calories/i);};
  const cal=readKcal(),protein=read(/protein/i),carbs=read(/carbohydrate|carbs/i),fat=read(/fat(?!ty)/i);
  if(cal!==null)$('foodCal').value=cal;if(protein!==null)$('foodP').value=protein;if(carbs!==null)$('foodC').value=carbs;if(fat!==null)$('foodF').value=fat;
  $('ocrStatus').textContent='Scan complete. Check every value against the label; OCR may misread numbers or units.';
  nutritionTotals();
 }catch(err){$('ocrStatus').textContent='Could not read that image. Please enter the values manually.';}
 finally{clearLabelPhoto();}
});
$('exerciseFilter').onchange=renderExercises;$('equipmentFilter').onchange=renderExercises;
$('exerciseList').addEventListener('click',e=>{
 const logButton=e.target.closest('[data-exercise-log]');
 if(logButton){$('workoutName').value=logButton.dataset.exerciseLog;$('workoutName').scrollIntoView({behavior:'smooth',block:'center'});return;}
 const howButton=e.target.closest('[data-exercise-how]');
 if(howButton){const panel=$('exerciseList').querySelector('[data-exercise-instructions="'+howButton.dataset.exerciseHow+'"]');if(!panel)return;const opening=panel.hidden;panel.hidden=!opening;howButton.setAttribute('aria-expanded',String(opening));howButton.textContent=opening?'Hide exercise instructions':'How to do this exercise';if(opening){const frame=panel.querySelector('iframe[data-video-id]');if(frame&&!frame.getAttribute('src'))frame.src='https://www.youtube-nocookie.com/embed/'+frame.dataset.videoId;}}
});
$('saveWorkout').onclick=()=>{
 const name=$('workoutName').value.trim();if(!name){alert('Enter a workout name first.');return;}
 const duration=Math.max(0,Number($('workoutDuration').value)||0);
 data.logs.push({type:'workout',date:today(),label:name,duration,notes:$('workoutNotes').value,detail:duration+' min'});
 $('workoutName').value='';$('workoutNotes').value='';save();renderWorkoutHistory();
};
$('logWeight').onclick=()=>openEntry('weight');$('logMeasurement').onclick=()=>openEntry('weight');$('logSleep').onclick=()=>openEntry('sleep');
$('openSettings').onclick=()=>$('settingsDialog').showModal();
$('exportMore').onclick=()=>$('exportData').click();

$('page-food').addEventListener('focusin',()=>nutritionTotals());

$('themeSelect').value=data.settings.theme;$('calTarget').value=data.settings.cal;$('pTarget').value=data.settings.p;$('cTarget').value=data.settings.c;$('fTarget').value=data.settings.f;$('goalWeight').value=data.settings.goal;
 render();renderFast();
$('authModeToggle').onclick=()=>setAuthMode(getAccounts().length===0?true:$('authForm').dataset.mode!=='create');
$('authForm').onsubmit=async e=>{
 e.preventDefault();const create=$('authForm').dataset.mode==='create',password=$('authPassword').value;
 $('authSubmit').disabled=true;$('authMessage').textContent=create?'Creating encrypted profile…':'Unlocking profile…';
 try{
  if(password.length<8)throw new Error('Use a password with at least 8 characters.');
  if(create){
   const username=$('newUsername').value.trim();
   if(!/^[a-zA-Z0-9 _-]{3,24}$/.test(username))throw new Error('Username must be 3–24 characters (letters, numbers, spaces, _ or -).');
   if(password!==$('confirmPassword').value)throw new Error('Your passwords do not match.');
   await createAccount(username,password);
  }else{
   const username=$('authUsername').value;if(!username)throw new Error('Create a profile first.');
   await unlockAccount(username,password);
  }
 }catch(err){$('authMessage').textContent=err.message==='OperationError'?'Incorrect password, or this profile data is damaged.':err.message;}
 finally{$('authSubmit').disabled=false;}
};
$('logoutBtn').onclick=async()=>{
 await saveQueue;currentAccount=null;accountKey=null;data=DEFAULT_DATA();
 $('appShell').hidden=true;$('authScreen').hidden=false;refreshAccountChoices();setAuthMode(false);
};

// Keep the saved daily cycle valid: a fasting window plus an eating window equals 24 hours.
const clampHours=value=>Math.max(1,Math.min(23,Math.round(Number(value)||1)));
if(!Number.isFinite(Number(data.fastHours))||!Number.isFinite(Number(data.eatHours))||Number(data.fastHours)+Number(data.eatHours)!==24){data.fastHours=16;data.eatHours=8;}
function save(){
 render();
 if(!currentAccount||!accountKey)return Promise.resolve(true);
 // Recover the queue after an earlier failure, but report this save's own result.
 const pending=saveQueue.catch(()=>{}).then(()=>persistCurrentAccount());
 saveQueue=pending;
 return pending.then(()=>true).catch(err=>{
  console.error('FitTrack profile save failed:',err);
  const message='Could not save your encrypted profile. Check device storage and try again.';
  $('authMessage').textContent=message;
  if($('foodSaveStatus'))$('foodSaveStatus').textContent=message;
  return false;
 });
}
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
 if(!data.water||data.water.date!==today())data.water={date:today(),count:0};
 if(!data.steps||data.steps.date!==today())data.steps={date:today(),count:0};
 renderWaterTrackers();
 $('stepsValue').textContent=fmt(data.steps.count);$('stepsInput').value=data.steps.count||'';$('moreStepsValue').textContent=fmt(data.steps.count);$('moreStepsInput').value=data.steps.count||'';
 $('recentList').innerHTML=dayLogs().slice().reverse().slice(0,5).map(x=>`<div class="recent-item"><span>${esc(x.label)}</span><strong>${esc(x.detail)}</strong></div>`).join('')||'<p class="muted">Your entries will appear here.</p>';
 $('fastHours').value=data.fastHours||16;$('eatHours').value=data.eatHours||8;renderFast();validateFastSchedule(false);renderPages();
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
 if(currentAccount&&accountKey)saveQueue=saveQueue.then(()=>persistCurrentAccount()).catch(console.error);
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
function waterDroplets(limit){
 const count=Math.max(0,Math.floor(Number(data.water?.count)||0));
 return Array.from({length:Math.min(count,limit)},()=>'<span class="glass filled" aria-hidden="true">💧</span>').join('');
}
function renderWaterTrackers(){
 const count=Math.max(0,Math.floor(Number(data.water?.count)||0));
 $('waterCount').textContent=count+' glasses';
 $('moreWaterCount').textContent=count+' glasses';
 $('waterGlasses').innerHTML=waterDroplets(18);
 $('moreWaterGlasses').innerHTML=waterDroplets(28);
}
function addWaterGlass(){data.water={date:today(),count:Math.max(0,Math.floor(Number(data.water?.count)||0))+1};save();}
function removeWaterGlass(){data.water={date:today(),count:Math.max(0,Math.floor(Number(data.water?.count)||0)-1)};save();}
$('waterAdd').onclick=addWaterGlass;
$('waterRemove').onclick=removeWaterGlass;
$('moreWaterAdd').onclick=addWaterGlass;
$('moreWaterRemove').onclick=removeWaterGlass;
function saveSteps(value){const parsed=Number(value);data.steps={date:today(),count:Number.isFinite(parsed)?Math.max(0,Math.floor(parsed)):0};$('stepsValue').textContent=fmt(data.steps.count);$('moreStepsValue').textContent=fmt(data.steps.count);$('stepsInput').value=data.steps.count||'';$('moreStepsInput').value=data.steps.count||'';save();}
$('stepsSave').onclick=()=>saveSteps($('stepsInput').value);
$('moreStepsSave').onclick=()=>saveSteps($('moreStepsInput').value);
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

function showPage(name){
 document.querySelectorAll('main>.page').forEach(page=>page.hidden=page.id!=='page-'+name);
 document.querySelectorAll('.bottom-nav [data-tab]').forEach(button=>button.classList.toggle('active',button.dataset.tab===name));
 window.scrollTo({top:0,behavior:'smooth'});
 if(name==='food')renderFoodDiary();
 if(name==='workout'){renderExercises();renderWorkoutHistory();renderWorkoutPlan();}
 if(name==='progress')renderProgress();
 if(name==='more')renderMore();
}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{
 const t=b.dataset.tab;
 if(t==='weight'){showPage('progress');openEntry('weight');return;}
 if(t==='sleep'){showPage('more');openEntry('sleep');return;}
 if(['home','food','workout','progress','more'].includes(t))showPage(t);
}));

function showProgress(){const w=data.logs.filter(x=>x.type==='weight');alert('Weight entries: '+w.length+'\n'+(w.length?w.map(x=>x.date+': '+x.weight+' lb').join('\n'):'No weight entries yet.'))}
$('settingsBtn').onclick=()=>{renderAccountAdminPanel();$('settingsDialog').showModal();};
$('settingsDialog').querySelector('form').onsubmit=e=>{if(e.submitter?.value==='cancel')return;e.preventDefault();data.settings={theme:$('themeSelect').value,cal:Number($('calTarget').value)||2140,p:Number($('pTarget').value)||160,c:Number($('cTarget').value)||220,f:Number($('fTarget').value)||70,goal:Number($('goalWeight').value)||180};$('settingsDialog').close();save()};
$('settingsDialog').addEventListener('close',()=>{});
$('exportData').onclick=()=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='fittrack-backup.json';a.click();URL.revokeObjectURL(url)};
$('clearData').onclick=()=>{if(confirm('Delete all fitness data in this profile? Your other profiles will not be affected. This cannot be undone.')){data=DEFAULT_DATA();save();$('settingsDialog').close()}};
$('accountAdminPanel').addEventListener('click',e=>{
 const claim=e.target.closest('#claimLocalAdmin');
 if(claim){
  const accounts=getAccounts();
  if(accounts.some(a=>a.admin)){renderAccountAdminPanel();return;}
  if(!confirm('Make '+currentAccount+' the administrator for this browser?'))return;
  const target=accounts.find(a=>a.username.toLowerCase()===currentAccount.toLowerCase());
  if(target){target.admin=true;putAccounts(accounts);renderAccountAdminPanel();}
  return;
 }
 const toggle=e.target.closest('[data-admin-toggle]');
 if(toggle){
  const accounts=getAccounts(),target=accounts.find(a=>a.username.toLowerCase()===toggle.dataset.adminToggle.toLowerCase());
  if(!target)return;
  if(target.admin&&accounts.filter(a=>a.admin).length<=1){alert('At least one local administrator must remain.');return;}
  target.admin=!target.admin;putAccounts(accounts);renderAccountAdminPanel();return;
 }
 const remove=e.target.closest('[data-account-delete]');
 if(remove){
  const accounts=getAccounts(),target=accounts.find(a=>a.username.toLowerCase()===remove.dataset.accountDelete.toLowerCase());
  if(!target||target.username.toLowerCase()===String(currentAccount).toLowerCase())return;
  if(target.admin&&accounts.filter(a=>a.admin).length<=1){alert('You cannot remove the last local administrator.');return;}
  if(!confirm('Permanently remove the local profile "'+target.username+'" and its encrypted data from this browser? This cannot be undone.'))return;
  putAccounts(accounts.filter(a=>a.username.toLowerCase()!==target.username.toLowerCase()));
  refreshAccountChoices();renderAccountAdminPanel();
 }
});
$('checkAppUpdate').onclick=async()=>{
 const status=$('appUpdateStatus');status.textContent='Checking for updates…';
 try{
  const registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  await registration.update();
  status.textContent='Update check complete. If a new version was found, FitTrack will refresh automatically.';
 }catch(error){status.textContent='Could not check for updates. Please check your connection and reload.';}
};
$('themeSelect').value=data.settings.theme;$('calTarget').value=data.settings.cal;$('pTarget').value=data.settings.p;$('cTarget').value=data.settings.c;$('fTarget').value=data.settings.f;$('goalWeight').value=data.settings.goal;
refreshAccountChoices();setAuthMode(getAccounts().length===0);timerInterval=setInterval(()=>{if(currentAccount)renderFast()},1000);
showPage('home');
if('serviceWorker'in navigator)window.addEventListener('load',()=>{
 let refreshing=false;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!refreshing){refreshing=true;window.location.reload();}});
 navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>registration.update()).catch(()=>{});
});
