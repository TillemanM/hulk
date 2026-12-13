/* Hulk: gedeelde planningslogica voor de app en de Telegram-berichten */
(function(root){
const DAYL=['Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag','Zondag'];
const MON=['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
const CITY={B:'Brussel',G:'Gent',A:'Antwerpen',H:'Thuiswerk',O:'Vrije dag'};
const T=(h,m=0)=>h*60+m;
const fmt=m=>{m=((Math.round(m)%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const dur=m=>{m=Math.max(0,Math.round(m/15)*15);const h=Math.floor(m/60),r=m%60;return h?(h+' uur'+(r?' '+r:'')):r+' minuten'};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const WARM='Opwarmen: 5 minuten fiets of roeitoestel, daarna 2 à 3 opwarmsets van de eerste oefening (50, 70 en 85 procent van je werkgewicht).';
const PROG='Progressie: haal je bij alle sets het hoogste aantal herhalingen, doe er de volgende keer 2,5 kg bij (bij dumbbells 1 à 2 kg).';
const SESS=[
 {n:'Bovenlichaam: duwen',ex:[['Bankdrukken',4,'6 tot 8','2 à 3 min','Schouderbladen samen, voeten plat, gecontroleerd zakken'],['Roeien met één dumbbell',3,'8 tot 10 per arm','90 sec','Elleboog langs je lichaam naar je heup'],['Schuin drukken met dumbbells',3,'8 tot 12','90 sec','Bank op 30 graden'],['Lat pulldown',3,'10 tot 12','90 sec','Borst vooruit, trek naar je sleutelbeen'],['Zijwaarts heffen',3,'12 tot 15','60 sec','Licht gewicht, geen zwaai'],['Triceps aan de kabel en biceps curls, afwisselend',2,'12 tot 15','60 sec','Laatste set tot net voor het falen']]},
 {n:'Onderlichaam: squat',ex:[['Squat',4,'5 tot 8','3 min','Diep tot je heupen onder je knieën zitten, rug neutraal'],['Roemeense deadlift',3,'8 tot 10','2 min','Heupen naar achter, halter langs je benen'],['Bulgaarse split squat',3,'8 tot 10 per been','90 sec','Achterste voet op de bank, romp licht voorover'],['Hamstring curl',3,'10 tot 12','60 sec','Traag terug, 3 seconden'],['Kuiten staand',3,'10 tot 15','60 sec','Volledige rek onderaan, 1 seconde pauze'],['Hangend knieën heffen',3,'10 tot 15','60 sec','Bekken kantelen, niet zwaaien']]},
 {n:'Bovenlichaam: trekken',ex:[['Optrekken',4,'6 tot 10','2 à 3 min','Haal je 10 bij alle sets: hang er gewicht aan'],['Schouderdrukken staand',3,'6 tot 8','2 min','Billen en buik aanspannen, niet achterover hangen'],['Roeien aan de kabel',3,'10 tot 12','90 sec','Even vasthouden met de schouderbladen samen'],['Dips',3,'8 tot 12','90 sec','Licht voorover, tot je schouders net onder je ellebogen'],['Face pulls',3,'15','60 sec','Trek naar je voorhoofd, duimen naar achter'],['Hamer curls',3,'10 tot 12','60 sec','Ellebogen stil']]},
 {n:'Onderlichaam: heupen',ex:[['Deadlift',3,'5','3 min','Halter tegen je scheenbenen, rug neutraal, duw de vloer weg'],['Beenpers',3,'10 tot 12','2 min','Voeten op schouderbreedte, knieën niet op slot'],['Hip thrust',3,'8 tot 12','90 sec','Kin in, 1 seconde vasthouden bovenaan'],['Lunges al wandelend',2,'12 per been','90 sec','Grote pas, achterste knie net boven de grond'],['Beenstrekken',2,'12 tot 15','60 sec','Traag terug'],['Kuiten zittend',3,'12 tot 15','60 sec','Volledige beweging']]}];
const KIND={gym:['Gym','gym'],z2:['Fietsen','duur'],intv:['Fietsen','duur'],run:['Lopen','duur'],swim:['Zwemmen','duur']};
const NOTE={run:['5 minuten wandelen en rustig inlopen','Rustig duurtempo: je kan nog in volzinnen praten','Op het einde 4 keer 20 seconden versnellen, telkens 1 minuut wandelen'],
 swim:['300 meter inzwemmen, afwisselend crawl en schoolslag','6 keer 50 meter techniek (lang uitglijden, rustig ademen), 20 seconden rust','4 keer 200 meter crawl in een tempo dat je volhoudt, 30 seconden rust','200 meter uitzwemmen'],
 intv:['10 minuten inrijden, rustig opbouwend','4 keer 8 minuten stevig: zwaar maar vol te houden, praten lukt nog in korte zinnen','Telkens 4 minuten heel rustig tussen de blokken','10 minuten uitrijden'],
 z2:['Rustig duurtempo: je kan nog praten, ademhaling door je neus lukt bijna','Trapfrequentie rond 85 tot 95 omwentelingen per minuut','Drinken: een bidon per uur'],
 long:['Eerste 20 minuten rustig','3 keer 10 minuten iets steviger, telkens 5 minuten rustig','Rest van de rit rustig duurtempo','Eet onderweg: een banaan of reep na 45 minuten']};
const DEF={kg:60,cm:179,age:30,sleep:8,gyms:4,rot:0,gf:'Gent',kadj:0,jimsMax:2,jimsPrice:12};
function emptyWeek(){return{days:Array.from({length:7},()=>({c:'?',gf:false,rec:'',st:''}))}}
function norm(w){const e=emptyWeek();(w&&w.days||[]).slice(0,7).forEach((d,i)=>{e.days[i]={c:'BGAHO'.includes(d.c)?d.c:'?',gf:!!d.gf,rec:'gyr'.includes(d.rec||'x')?d.rec:'',st:['done','skip','edone'].includes(d.st)?d.st:''}});if(w&&w.rot!=null)e.rot=+w.rot;return e}
function HulkPlanner(S){
function base(d){
  if(!d||d.c==='?')return null;
  const c=d.c,gf=d.gf,r={c,gf};
  if(c==='B'){r.wake=T(6);r.work=[T(6,20),gf?T(19,15):T(19,30)];r.gym=gf?null:{at:T(19,45),min:45,light:1,where:'Gym, kort en licht'};if(gf)r.gfFrom=T(19,15)}
  if(c==='G'||c==='A'){r.wake=T(7);r.work=[T(7,30),gf?T(17,30):T(18,30)];r.gym=c==='G'?{at:T(17,45),min:gf?60:75,where:'Jims Gent',jims:1}:gf?{at:T(17,45),min:60,where:'Gym in Antwerpen'}:{at:T(18,45),min:75,where:'Gym'};if(gf)r.gfFrom=c==='G'?T(19):T(19,45)}
  if(c==='H'){r.wake=T(7);r.work=[T(8,30),T(17)];r.home=1;r.gym=gf?{at:T(17,15),min:60,where:'Gym'}:{at:T(17,30),min:75,where:'Gym'};if(gf)r.gfFrom=T(19,30)}
  if(c==='O'){r.wake=T(8,30);r.gym={at:T(10,30),min:90,where:'Gym'};if(gf)r.gfFrom=T(18)}
  return r}

function plan(){
  const b=S.week.days.map(base);
  const sc=b.map((x,i)=>{const st=S.week.days[i].st;if(!x||!x.gym)return null;if(st!=='done'&&(st==='skip'||S.week.days[i].rec==='r'))return null;let s=x.gym.min;if(x.c==='B')s-=20;if(x.gym.jims)s-=8;const nx=b[i+1];if(nx&&nx.wake<=T(6))s-=5;return s});
  const avail=sc.filter(v=>v!=null).length;let best=0,F=0;S.week.days.forEach((d,i)=>{if(d.st==='done'&&sc[i]!=null)F|=1<<i});
  for(let n=Math.max(Math.min(+S.prof.gyms,avail),[...F.toString(2)].filter(c=>c==='1').length);n>0&&!best;n--){let bs=-1e9;
    for(let m=1;m<128;m++){let cnt=0,s=0,ok=true;
      for(let i=0;i<7;i++)if(m>>i&1){if(sc[i]==null){ok=false;break}cnt++;s+=sc[i]}
      if(!ok||cnt!==n||(m&F)!==F)continue;let jc=0;for(let i=0;i<7;i++)if((m>>i&1)&&b[i].gym.jims&&!(F>>i&1))jc++;if(jc>+S.prof.jimsMax)continue;
      for(let i=0;i<6;i++)if((m>>i&1)&&(m>>(i+1)&1)){s-=20;if(i<5&&(m>>(i+2)&1))ok=false}
      if(ok&&s>bs){bs=s;best=m}}}
  let k=S.week.rot!=null?S.week.rot:+S.prof.rot,swim=0,intv=0,run=0;
  const hasGA=b.some((x,i)=>x&&'GA'.includes(x.c)&&!x.gf&&!(best>>i&1));
  return b.map((x,i)=>{
    const d=S.week.days[i];if(!x)return{x:null,d,i};
    let a;
    if(best>>i&1){a={kind:'gym',s:SESS[k++%4],at:x.gym.at,min:x.gym.min,light:x.gym.light,where:x.gym.where,jims:x.gym.jims};if(a.jims&&!x.gf)a.homeAt=a.at+a.min+45}
    else if(d.rec==='r')a={kind:'z2',n:'Rustige Zwift-rit',at:x.gf?T(17,45):(x.gym?x.gym.at:T(19,45)),min:30};
    else if(x.c==='B')a=x.gf?{kind:'run',n:'Rustige loop in '+S.prof.gf,at:T(19,15),min:30}:{kind:'z2',n:'Zwift duurrit',at:T(19,45),min:40};
    else if(x.c==='H'){if(!swim){swim=1;a={kind:'swim',n:'Zwemmen, 1.500 tot 2.000 meter',at:T(17,30),min:x.gf?40:50}}else if(!intv){intv=1;a={kind:'intv',n:'Zwift intervallen',at:x.gym.at,min:60}}else a={kind:'z2',n:'Zwift duurrit',at:x.gym.at,min:60}}
    else if(x.c==='O'){if(!run&&!hasGA){run=1;a={kind:'run',n:'Duurloop',at:T(10,30),min:60}}else a={kind:'z2',n:'Lange Zwift-rit',at:T(10,30),min:90,long:1}}
    else if(x.gf)a={kind:'run',n:'Rustige loop in '+S.prof.gf,at:T(17,45),min:35};
    else{run=1;a={kind:'run',n:'Duurloop',at:T(18,45),min:40}}
    a.name=a.kind==='gym'?a.s.n:a.n;
    return{x,d,a,i}})}

function lightsOut(pl,i){const nx=pl[i+1]&&pl[i+1].x;return(nx?nx.wake:T(7))+1440-S.prof.sleep*60-15}

function food(p){
  const {x,a}=p,kg=+S.prof.kg,cm=+S.prof.cm,age=+S.prof.age;
  const bmr=10*kg+6.25*cm-5*age+5,rate={gym:a.light?4.5:5,z2:8,intv:10,run:10,swim:8}[a.kind]||0;
  const kcal=Math.round((bmr*1.4+rate*a.min+350+(+S.prof.kadj||0))/50)*50,P=Math.round(2*kg),F=Math.round(kcal*.275/9),C=Math.round((kcal-P*4-F*9)/4);
  const m=[],ev=a.at>=T(16),end=a.at+a.min,gf=x.gf,work='BGA'.includes(x.c);
  if(x.c==='B')m.push([T(6,40),'Ontbijt onderweg','Worstenbroodje en koffie',.12]);
  else if(work)m.push([T(7,45),'Ontbijt onderweg','Worstenbroodje of croissant',.12]);
  else if(x.c==='H')m.push([T(8,30),'Klein ontbijt','2 boterhammen met kaas of choco',.12]);
  else m.push([x.wake+30,'Ontbijt voor de training','Boterhammen met choco of confituur, en een banaan',.16]);
  if(work)m.push([T(10,30),'Tussendoortje','Cafetaria: broodje kaas-hesp of eiwitreep',.1],[T(12,30),'Lunch in de cafetaria','Warme maaltijd met vlees of vis, aardappelen, rijst of pasta. Neem een grote portie',.28]);
  else if(x.c==='H')m.push([T(12,30),'Lunch zonder koken','Broodjes met kip of tonijn, en fruit',.24]);
  else m.push([Math.max(end+30,T(13)),'Lunch na de training','Kip met rijst of pasta',.26]);
  m.push(ev?[a.at-75,'Eten voor de training',work?'Cafetaria of automaat: banaan en een koek':'Banaan en rijstwafels met honing',.12]:[T(16),'Tussendoortje','Banaan en een handje noten',.1]);
  m.push(gf?[Math.max(x.gfFrom+30,ev&&a.at>=x.gfFrom-30?end+15:0),'Avondeten bij je vriendin','Vrij kiezen, mik op 40 gram eiwit',.32]:[a.homeAt?a.homeAt+15:x.c==='B'?Math.max(end+20,T(20,15)):ev?end+30:T(19),'Avondeten','Zalm of kip, met rijst, aardappelen of pasta, en groenten',.32]);
  if(!gf)m.push([T(22),'Kwark voor het slapen','Eiwit voor je spieren tijdens de nacht',.08]);
  const tot=m.reduce((s,v)=>s+v[3],0);m.sort((p,q)=>p[0]-q[0]);
  return{kcal,P,F,C,meals:m.map(v=>({t:v[0],n:v[1],s:v[2],k:Math.round(kcal*v[3]/tot/10)*10}))}}

function evenings(pl){
  return pl.map((p,i)=>{if(!p.x)return null;const nx=pl[i+1]&&pl[i+1].x,why=[];
    let s={G:3,O:3,H:2,A:1.5,B:.5}[p.x.c];
    why.push({G:'je bent al in '+S.prof.gf,O:'vrije dag',H:'thuis klaar om 17:00',A:'vanuit Antwerpen nog 50 minuten naar '+S.prof.gf,B:'lange dag in Brussel'}[p.x.c]);
    if(i>=4)s+=1,why.push('weekend');
    if(nx&&nx.wake<=T(6))s-=2,why.push('de dag erna om 06:00 op');
    else if(nx&&nx.c==='G')s+=.5,why.push('de dag erna vertrek je vanuit '+S.prof.gf);
    if(p.a.kind==='gym'&&p.a.at>=T(18,30)&&!p.x.gf)s-=.5,why.push('training tot '+fmt(p.a.at+p.a.min));
    return{i,s,why,on:p.x.gf}}).filter(Boolean).sort((a,b)=>b.on-a.on||b.s-a.s)}

return{base,plan,lightsOut,food,evenings}}
const api={DAYL,MON,CITY,T,fmt,dur,esc,WARM,PROG,SESS,KIND,NOTE,DEF,emptyWeek,norm,HulkPlanner};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.HulkCore=api;
})(this);
