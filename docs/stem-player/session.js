const stateKey='stem-toy-session-v1';
let cacheDB, restoring=true, previousState='', songId='legacy';
const songKey=id=>'song:'+id;
const settingsKey=()=>songId==='legacy'?stateKey:stateKey+':'+songId;
const songAudioRange=id=>id==='legacy'?IDBKeyRange.bound(0,Infinity):IDBKeyRange.bound([id],[id,[]]);
function writeAudio(change){
  return new Promise((resolve,reject)=>{
    const tx=cacheDB.transaction('audio','readwrite');
    change(tx.objectStore('audio'));
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('저장 실패'));
  });
}
function openCache(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('stem-toy',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('audio',{autoIncrement:true});
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
async function cacheTrack(t,filename){
  if(!cacheDB)throw Error('이 브라우저에 자동 저장할 수 없습니다.');
  const channels=Array.from({length:t.buffer.numberOfChannels},(_,i)=>t.buffer.getChannelData(i));
  let request;
  await writeAudio(store=>{
    const value={filename,rate:t.buffer.sampleRate,channels};
    request=songId==='legacy'?store.add(value):store.add(value,[songId,crypto.randomUUID()]);
  });
  t.cacheId=request.result;
  saveSession();
}
function saveSession(){
  if(restoring||!cacheDB)return;
  const mix={};
  for(const t of tracks)if(t.cacheId)mix[t.cacheId]={name:t.name,color:t.color,solo:t.solo,mute:t.mute,volume:t.volume};
  const json=JSON.stringify({mix,order:tracks.map(t=>t.cacheId).filter(Boolean),bpm,meter:$('meter').value,offset,first,last,loopUnit,speed,quality:$('quality').value,instrument:$('instrument').value,tonality:$('tonality').value,repeating,position:elapsed(),scroll:board.scrollLeft});
  if(json===previousState)return;
  try{localStorage.setItem(settingsKey(),json);previousState=json;}
  catch{$('status').textContent='재생 설정을 저장할 수 없습니다.';}
}
function readEntry(store,method,key){
  return new Promise((resolve,reject)=>{
    const req=cacheDB.transaction(store).objectStore(store)[method](...(key===undefined?[]:[key]));
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
async function listSongs(){
  let records=await readEntry('audio','getAll',IDBKeyRange.bound('song:','song:\uffff'));
  if(!records.length){
    const initial={id:'legacy',name:'곡 1'};
    await writeAudio(store=>store.put(initial,songKey(initial.id)));
    records=[initial];
  }
  $('songs').replaceChildren(...records.map(s=>new Option(s.name,s.id)));
  return records;
}
async function openSong(id){
    const state=JSON.parse(localStorage.getItem(id==='legacy'?stateKey:stateKey+':'+id)||'{}');
    const keys=await readEntry('audio','getAllKeys',songAudioRange(id));
    const rank=new Map((state.order||[]).map((key,i)=>[String(key),i]));
    keys.sort((a,b)=>(rank.get(String(a))??Infinity)-(rank.get(String(b))??Infinity));
    stop();selection=null;
    for(const t of tracks)t.gain.disconnect();
    tracks.length=0;duration=0;$('tracks').replaceChildren();
    songId=id;previousState='';
    $('songs').value=id;localStorage.setItem('stem-active-song',id);
    for(const key of keys){
      const {channels,rate,filename}=await readEntry('audio','get',key);
      ctx??=new AudioContext();
      const buffer=ctx.createBuffer(channels.length,channels[0].length,rate);
      channels.forEach((pcm,i)=>buffer.copyToChannel(pcm,i));
      addTrack(buffer,filename,state.mix?.[key]).cacheId=key;
    }
    if(typeof resetKeyboard==='function')resetKeyboard();
    $('quality').value=state.quality||'single';
    if(!$('keyboard').hidden&&typeof renderKeys==='function')renderKeys();
    $('instrument').value=({bass:'bass',guitar:'guitar',sine:'sine',triangle:'sine'})[state.instrument]||'piano';
    $('tonality').value=state.tonality||'';if(typeof paintScale==='function')paintScale();
    bpm=state.bpm||120;$('bpm').value=bpm;
    $('meter').value=state.meter||'4/4';
    const [n,d]=$('meter').value.split('/').map(Number);beats=n*4/d;
    offset=state.offset||0;$('offset').value=offset;
    loopUnit=state.loopUnit||1;speed=state.speed||1;
    $('speed').value=speed;$('rate').textContent=speed+'×';
    const max=Math.max(0,(Math.ceil((duration-offset)/measure()/loopUnit)-1)*loopUnit);
    first=Math.min(state.first||0,max);last=Math.min(state.last||0,max);
    repeating=!!state.repeating;position=Math.min(duration,state.position||0);
    refresh();board.scrollLeft=state.scroll||0;
}
async function manageSong(action){
  if(loading)return;
  saveSession();
  loading=restoring=true;
  for(const el of document.querySelectorAll('main > *'))el.inert=true;
  try{await action();}
  catch(e){$('status').textContent=e.message||'곡을 열 수 없습니다.';}
  finally{
    loading=restoring=false;
    for(const el of document.querySelectorAll('main > *'))el.inert=false;
    $('songs').value=songId;
  }
}
function restoreSession(){
  return manageSong(async()=>{
    cacheDB=await openCache();
    const songs=await listSongs(), lastId=localStorage.getItem('stem-active-song');
    await openSong(songs.some(s=>s.id===lastId)?lastId:songs[0].id);
  });
}
function bindSongs(){
  $('songs').onchange=()=>{
    const id=$('songs').value;
    if(loading){$('songs').value=songId;return;}
    manageSong(()=>openSong(id));
  };
  $('newSong').onclick=()=>{
    if(loading)return;
    const name=prompt('새 곡 이름','곡 '+($('songs').length+1))?.trim();
    if(!name)return;
    manageSong(async()=>{
      const id=crypto.randomUUID();
      await writeAudio(store=>store.add({id,name},songKey(id)));
      await listSongs();await openSong(id);
    });
  };
  $('deleteSong').onclick=()=>{
    if(loading||!confirm('「'+$('songs').selectedOptions[0].text+'」 곡 삭제?'))return;
    manageSong(async()=>{
      await writeAudio(store=>{store.delete(songAudioRange(songId));store.delete(songKey(songId));});
      localStorage.removeItem(settingsKey());
      const songs=await listSongs();await openSong(songs[0].id);
    });
  };
}
function trackAction(t,action){
  if(loading)return;
  const i=tracks.indexOf(t);
  if(i<0)return;
  if(action==='delete'){
    if(!confirm('「'+t.name+'」 트랙 삭제?'))return;
    manageSong(async()=>{
      if(t.cacheId)await writeAudio(store=>store.delete(t.cacheId));
      const was=playing;stop();
      tracks.splice(i,1);t.lane.parentElement.remove();t.gain.disconnect();
      duration=tracks.reduce((max,tr)=>Math.max(max,tr.buffer.duration),0);
      offset=Math.min(offset,Math.max(0,duration-.01));$('offset').value=offset;
      last=Math.min(last,count()-1);first=Math.min(first,last);
      position=Math.min(position,duration);repeating=repeating&&!!tracks.length;
      updateMix();refresh();if(was&&duration)start(position);
    }).then(saveSession);
    return;
  }
  const dest=i+(action==='up'?-1:1);
  if(dest<0||dest>=tracks.length)return;
  tracks.splice(i,1);tracks.splice(dest,0,t);
  const rows=$('tracks');rows.insertBefore(t.lane.parentElement,tracks[dest+1]?.lane.parentElement||null);
  saveSession();
}
for(const event of ['click','input','change','pointerup','keyup','focusout'])document.addEventListener(event,()=>queueMicrotask(saveSession));
window.addEventListener('pagehide',saveSession);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveSession();});
