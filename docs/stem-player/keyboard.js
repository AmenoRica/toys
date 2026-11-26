'use strict';
let octave=3, midiAccess=null;
const voices=new Map();
const pitchNames=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const majorSteps=[0,2,4,5,7,9,11],minorSteps=[0,2,3,5,7,8,10];
const keyRoots=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
for(const [mode,label] of [['major','장조'],['minor','단조']]){
  const group=document.createElement('optgroup');group.label=label;
  keyRoots.forEach((name,pc)=>{
    if(mode==='minor')name=({1:'C♯',6:'F♯',8:'G♯',10:'B♭'})[pc]||name;
    group.append(new Option(name+' '+label,mode+'-'+pc));
  });
  $('tonality').append(group);
}
function paintScale(){
  const [mode,root]=$('tonality').value.split('-');
  const steps=mode==='major'?majorSteps:minorSteps;
  for(const key of $('piano').children){
    const degree=(Number(key.dataset.note)-Number(root)+120)%12;
    key.classList.toggle('scale-note',!!mode&&steps.includes(degree));
    key.classList.toggle('tonic',!!mode&&degree===0);
  }
}
$('tonality').onchange=()=>{paintScale();saveSession();};
function highlightKeys(){
  const active=new Set(Array.from(voices.values(),v=>v.note));
  for(const key of $('piano').children)key.classList.toggle('held',active.has(+key.dataset.note));
}
function releaseVoice(id){
  const v=voices.get(id);
  if(!v)return;
  if(v.source){
    v.gate.gain.setTargetAtTime(0,ctx.currentTime,v.release);
    v.source.stop(ctx.currentTime+v.release*6);
  }
  voices.delete(id);highlightKeys();
}
function silence(prefix=''){
  for(const id of voices.keys())if(id.startsWith(prefix))releaseVoice(id);
}
const sampleCache=new Map();
function loadSample(bank,root){
  const url='samples/'+(bank==='guitar'?'guitar-electric':bank)+'/'+root+'.mp3';
  if(!sampleCache.has(url)){
    const decoded=fetch(url).then(response=>{
      if(!response.ok)throw Error();
      return response.arrayBuffer();
    }).then(data=>ctx.decodeAudioData(data)).catch(error=>{sampleCache.delete(url);throw error;});
    sampleCache.set(url,decoded);
  }
  return sampleCache.get(url);
}
async function sound(id,note,velocity){
  releaseVoice(id);
  ctx??=new AudioContext();
  const bank=$('instrument').value, voice={note,velocity,release:bank==='bass'?.03:.045};
  voices.set(id,voice);highlightKeys();
  let source;
  if(bank==='sine'){
    source=ctx.createOscillator();source.type='sine';source.frequency.value=440*2**((note-69)/12);
  }else{
    const root=sampleBanks[bank].reduce((best,n)=>Math.abs(n-note)<Math.abs(best-note)?n:best);
    let buffer;
    try{buffer=await loadSample(bank,root);}
    catch{
      if(voices.get(id)===voice){releaseVoice(id);$('status').textContent='악기 샘플을 열 수 없습니다.';}
      return;
    }
    if(voices.get(id)!==voice)return;
    source=ctx.createBufferSource();source.buffer=buffer;source.playbackRate.value=2**((note-root)/12);
  }
  const gate=ctx.createGain(),now=ctx.currentTime;
  gate.gain.setValueAtTime(0,now);
  gate.gain.linearRampToValueAtTime((bank==='sine'?.14:.55)*velocity/127,now+.003);
  source.connect(gate).connect(ctx.destination);
  voice.source=source;voice.gate=gate;
  source.onended=()=>{source.disconnect();gate.disconnect();voice.source=null;};
  source.start();
}
$('instrument').onchange=()=>{
  for(const [id,v] of [...voices])sound(id,v.note,v.velocity);
  saveSession();
};
function wakeAudio(){ctx??=new AudioContext();ctx.resume().catch(()=>{});}
function renderKeys(){
  silence('key:');$('piano').replaceChildren();
  $('oct').value='C'+octave+'–B'+(octave+1);
  $('octDown').disabled=octave===0;$('octUp').disabled=octave===7;
  let whites=0;
  for(let i=0;i<24;i++){
    const note=12*(octave+1)+i, label=pitchNames[i%12]+(octave+Math.floor(i/12));
    const black=label.includes('♯'),key=document.createElement('button');
    key.className=black?'black':'white';key.dataset.note=note;key.setAttribute('aria-label',label);
    if(black)key.style.left=(whites/14*100)+'%';else whites++;
    if(i%12===0)key.textContent=label;
    key.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();wakeAudio();key.setPointerCapture(e.pointerId);playNote('key:'+e.pointerId,note,95);};
    key.onlostpointercapture=e=>silence('key:'+e.pointerId+'/');
    key.onkeydown=e=>{if(['Space','Enter'].includes(e.code)){e.preventDefault();if(!e.repeat){wakeAudio();playNote('key:k'+note,note,95);}}};
    key.onkeyup=e=>{if(['Space','Enter'].includes(e.code))silence('key:k'+note+'/');};
    key.onblur=()=>silence('key:k'+note+'/');
    $('piano').append(key);
  }
  paintScale();highlightKeys();
}
$('octDown').onclick=()=>{octave--;renderKeys();};
$('octUp').onclick=()=>{octave++;renderKeys();};
$('keysToggle').onclick=()=>{
  const open=$('keyboard').hidden;$('keyboard').hidden=!open;
  $('keysToggle').setAttribute('aria-expanded',open);
  if(open){wakeAudio();renderKeys();}else resetKeyboard();
};
function handleMidi(port,data){
  const [status,note,velocity]=data,type=status&240,prefix='midi:'+port+':'+(status&15)+':';
  if(type===128||type===144&&!velocity)silence(prefix+note+'/');
  else if(type===144&&!$('keyboard').hidden)playNote(prefix+note,note,velocity);
  else if(type===176&&[120,123].includes(note))silence(prefix);
}
function bindInputs(){
  for(const input of midiAccess.inputs.values()){
    if(input.state==='connected')input.onmidimessage=e=>handleMidi(input.id,e.data);
  }
}
$('midi').onclick=async()=>{
  if(midiAccess){
    midiAccess.onstatechange=null;for(const input of midiAccess.inputs.values())input.onmidimessage=null;
    midiAccess=null;silence('midi:');$('midi').setAttribute('aria-pressed','false');return;
  }
  wakeAudio();$('midi').disabled=true;
  try{
    if(!navigator.requestMIDIAccess)throw Error();
    midiAccess=await navigator.requestMIDIAccess({sysex:false});bindInputs();
    midiAccess.onstatechange=e=>{if(e.port.state==='disconnected')silence('midi:'+e.port.id+':');else bindInputs();};
    $('midi').setAttribute('aria-pressed','true');
  }catch{$('status').textContent='MIDI 연결을 열 수 없습니다. Chrome의 MIDI 권한을 확인하세요.';}
  finally{$('midi').disabled=false;}
};
window.addEventListener('blur',resetKeyboard);

const intervals={
  single:[0],maj:[0,4,7],m:[0,3,7],'5':[0,7],dim:[0,3,6],aug:[0,4,8],
  sus2:[0,2,7],sus4:[0,5,7],'6':[0,4,7,9],m6:[0,3,7,9],
  '7':[0,4,7,10],maj7:[0,4,7,11],m7:[0,3,7,10],mmaj7:[0,3,7,11],
  dim7:[0,3,6,9],m7b5:[0,3,6,10],'7sus4':[0,5,7,10],
  add9:[0,4,7,14],madd9:[0,3,7,14],'9':[0,4,7,10,14],maj9:[0,4,7,11,14],m9:[0,3,7,10,14],
  '11':[0,4,7,10,14,17],m11:[0,3,7,10,14,17],'13':[0,4,7,10,14,21],m13:[0,3,7,10,14,21]
};
function holding(){return $('hold').getAttribute('aria-pressed')==='true';}
function resetKeyboard(){
  silence();$('hold').setAttribute('aria-pressed','false');
}
function playNote(id,root,velocity){
  const quality=$('quality').value;
  if(holding()){
    if(quality==='single'){
      const key='hold:'+root;
      if(voices.has(key))releaseVoice(key);else sound(key,root,velocity);
      return;
    }
    silence('hold:');id='hold:chord';
  }
  silence(id+'/');
  for(const interval of intervals[quality]){
    const note=root+interval;
    if(note<=127)sound(id+'/'+interval,note,velocity);
  }
}
$('quality').onchange=()=>{silence();saveSession();};
$('hold').onclick=()=>{
  if(holding()){resetKeyboard();return;}
  const pressed=new Map(Array.from(voices.values(),v=>[v.note,v.velocity]));
  silence();$('hold').setAttribute('aria-pressed','true');
  for(const [note,velocity] of pressed)sound('hold:'+note,note,velocity);
};
