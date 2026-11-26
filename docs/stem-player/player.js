'use strict';
const $ = id => document.getElementById(id);
const tracks = [], nodes = new Set(), barWidth = 72;
let ctx, duration=0, position=0, playing=false, repeating=false, first=0, last=0;
let bpm=120, beats=4, offset=0, origin=0, startTime=0, nextTime=0, nextOffset=0, timer, loading=false;
let speed=1,loopUnit=1,beatMode=false,previousGrain=null;
const beatUnit=()=>1/Number($('meter').value.split('/')[0]);
const measure=()=>60/bpm*beats;
const count=()=>Math.max(1,Math.ceil((duration-offset)/measure()));
const startBar=n=>offset+n*measure();
const bounds=()=>repeating?[startBar(first),Math.min(duration,startBar(last+loopUnit))]:[0,duration];
const elapsed=()=>{
  if(!playing)return position;
  const [a,b]=bounds(), t=origin+speed*Math.max(0,ctx.currentTime-startTime);
  return repeating && t>=b ? a+(t-b)%(b-a) : Math.min(t,duration);
};
function stop(){
  position=elapsed(); playing=false; clearInterval(timer);
  for(const source of nodes){source.onended=null;source.stop();source.disconnect();}
  nodes.clear(); $('play').textContent='재생';
}
// All stems share the same overlap and alignment to keep their transients together.
const hop=.032;
function alignedOffset(target,limit,end){
  const lo=Math.max(limit,target-.012),hi=Math.min(end-2*hop,target+.012);
  if(!previousGrain||lo>=hi)return Math.max(limit,Math.min(target,end-2*hop));
  const ref=previousGrain.track;
  if(!ref)return target;
  const pcm=ref.buffer.getChannelData(0),sr=ref.buffer.sampleRate;
  const prev=Math.round((previousGrain.offset+hop)*sr);
  let best=target,bestScore=-Infinity;
  const stride=Math.max(1,Math.round(sr/6000));
  for(let pos=Math.ceil(lo*sr);pos<=hi*sr;pos+=2){
    let dot=0,power=0;
    for(let i=0;i<hop*sr;i+=stride){
      const sample=pcm[pos+i]||0;dot+=(pcm[prev+i]||0)*sample;power+=sample*sample;
    }
    const score=dot/Math.sqrt(power+1e-12)-Math.abs(pos/sr-target)*.0001;
    if(score>bestScore){bestScore=score;best=pos/sr;}
  }
  return best;
}
function schedule(){
  const [a,b]=bounds();
  while(nextTime<ctx.currentTime+.25 && nextOffset<b){
    const remaining=(b-nextOffset)/speed;
    const step=speed===1?remaining:Math.min(hop,remaining);
    const segmentStart=previousGrain?.start??nextOffset;
    const at=speed===1?nextOffset:alignedOffset(nextOffset,segmentStart,b);
    const length=speed===1?remaining:Math.min(2*hop,remaining,b-at);
    for(const t of tracks){
      const len=Math.min(length,t.buffer.duration-at);
      if(len<=0)continue;
      const source=ctx.createBufferSource();source.buffer=t.buffer;
      let envelope;
      if(speed!==1){
        envelope=ctx.createGain();const gain=envelope.gain;
        gain.setValueAtTime(previousGrain?0:1,nextTime);
        gain.linearRampToValueAtTime(1,nextTime+Math.min(hop,len));
        if(len>hop)gain.linearRampToValueAtTime(0,nextTime+len);
        source.connect(envelope);envelope.connect(t.gain);
      }else source.connect(t.gain);
      nodes.add(source);
      source.onended=()=>{nodes.delete(source);source.disconnect();envelope?.disconnect();};
      source.start(nextTime,at,len);
    }
    previousGrain=speed===1?null:{offset:at,start:segmentStart,track:tracks.find(t=>t.audible&&t.buffer.duration>at+2*hop)};
    nextTime+=step;
    if(step>=remaining){nextOffset=repeating?a:b;previousGrain=null;}
    else nextOffset+=step*speed;
  }
}
function start(at){
  const [a,b]=bounds();
  if(!(b>a))return;
  position=at>=b||at<a?a:at;
  playing=true;origin=position;startTime=ctx.currentTime+.03;
  previousGrain=null;nextTime=startTime;nextOffset=position;schedule();timer=setInterval(schedule,80);
  $('play').textContent='일시정지';
}
async function toggle(){
  if(!tracks.length)return;
  if(playing){stop();return;}
  await ctx.resume(); if(!playing)start(position);
}
function setLoop(i,j,unit=1){
  if(playing)stop();
  loopUnit=unit;first=Math.min(i,j);last=Math.max(i,j);repeating=true;position=startBar(first);
  refresh();ctx.resume().then(()=>{if(!playing&&repeating)start(position);});
}
function moveLoop(direction){
  if(!repeating||selection)return;
  const length=last-first+loopUnit;
  const next=Math.max(0,Math.min(Math.max(0,Math.ceil((duration-offset)/measure()/loopUnit)*loopUnit-length),first+direction*length));
  if(next===first)return;
  const resume=playing;
  if(resume)stop();
  first=next;last=next+length-loopUnit;position=startBar(next);
  refresh();
  const width=board.clientWidth-tracks[0].lane.offsetWidth;
  if(next*barWidth<board.scrollLeft||length*barWidth>=width)board.scrollLeft=next*barWidth;
  else if((last+loopUnit)*barWidth>board.scrollLeft+width)board.scrollLeft=(last+loopUnit)*barWidth-width;
  if(resume)start(position);
}
function refresh(){
  const total=count();
  $('board').style.setProperty('--timeline',total*barWidth+'px');
  $('empty').hidden=!!tracks.length;$('board').hidden=!tracks.length;
  $('play').disabled=$('loop').disabled=!tracks.length;
  $('loop').setAttribute('aria-pressed',repeating);
  $('loopBack').disabled=!repeating||first<=0;
  $('loopForward').disabled=!repeating||startBar(last+loopUnit)>=duration-.000001;
  const barBox=$('bars');barBox.replaceChildren();
  const times=$('times');times.replaceChildren();
  for(let i=0;i<total;i++){
    if(i%4===0){
      const mark=document.createElement('time'), tenths=Math.round(startBar(i)*10);
      mark.textContent=Math.floor(tenths/600)+':'+String(Math.floor(tenths/10)%60).padStart(2,'0')+(tenths%10?'.'+tenths%10:'');
      mark.style.left=i*barWidth+'px';times.append(mark);
    }
    const b=document.createElement('button');b.textContent=i+1;b.dataset.index=i;b.title=(i+1)+'마디 반복';
    b.classList.toggle('sel',repeating&&i+1>first&&i<last+loopUnit);
    b.onclick=e=>{if(e.detail===0)setLoop(i,i);};barBox.append(b);
  }
  tracks.forEach(draw);
}
let selection=null;
const board=$('board');
function barAt(x,unit=1){
  return Math.max(0,Math.min((Math.ceil((duration-offset)/measure()/unit)-1)*unit,Math.floor((x-$('bars').getBoundingClientRect().left)/barWidth/unit)*unit));
}
function updateSelection(){
  if(!selection?.dragging)return;
  const r=board.getBoundingClientRect(), left=r.left+tracks[0].lane.offsetWidth;
  if(selection.x>r.right-20)board.scrollLeft+=10;
  else if(selection.x<left+20)board.scrollLeft-=10;
  const end=barAt(Math.max(left,Math.min(r.right-1,selection.x)),selection.unit);
  if(end!==selection.end){
    selection.end=end;
    for(const btn of $('bars').children){
      const i=Number(btn.dataset.index);
      btn.classList.toggle('sel',i+1>Math.min(selection.anchor,end)&&i<Math.max(selection.anchor,end)+selection.unit);
    }
    tracks.forEach(draw);
  }
}
board.addEventListener('pointerdown',e=>{
  const header=e.target.closest('#bars button'), wave=e.target.closest('.wave');
  if(selection||e.button!==0||!e.isPrimary||(!header&&!wave)||(wave&&e.pointerType==='touch'))return;
  const unit=e.shiftKey||beatMode?beatUnit():1;
  selection={unit,id:e.pointerId,anchor:barAt(e.clientX,unit),x:e.clientX,startX:e.clientX,header:!!header,dragging:false,end:null};
  e.target.setPointerCapture(e.pointerId);
});
board.addEventListener('pointermove',e=>{
  if(selection?.id!==e.pointerId)return;
  selection.x=e.clientX;
  if(Math.abs(e.clientX-selection.startX)>4)selection.dragging=true;
});
board.addEventListener('pointerup',e=>{
  if(selection?.id!==e.pointerId)return;
  const {header,anchor,dragging,startX,unit}=selection;
  selection=null;
  if(header||unit!==1||dragging||Math.abs(e.clientX-startX)>4){
    setLoop(anchor,barAt(Math.max(board.getBoundingClientRect().left+tracks[0].lane.offsetWidth,e.clientX),unit),unit);
  }else seekWave(e.clientX);
});
board.addEventListener('pointercancel',()=>{selection=null;refresh();});
function seekWave(x){
  const at=Math.min(duration,startBar((x-$('bars').getBoundingClientRect().left)/barWidth));
  if(playing)stop();
  repeating=false;position=at;refresh();ctx.resume().then(()=>{if(!playing)start(position);});
}
function view(){return [offset,startBar(count())];}
function draw(t){
  const board=$('board'), canvas=t.canvas;
  const left=board.scrollLeft, width=Math.min(count()*barWidth-left,board.clientWidth-t.lane.offsetWidth);
  if(width<=0)return;
  canvas.style.left=left+'px';canvas.style.width=width+'px';
  const w=Math.max(1,Math.round(width*devicePixelRatio)),h=Math.max(1,Math.round(canvas.clientHeight*devicePixelRatio));
  canvas.width=w;canvas.height=h;
  const g=canvas.getContext('2d'), a=startBar(left/barWidth), b=startBar((left+width)/barWidth);
  const preview=selection?.dragging&&selection.end!==null;
  const loBar=preview?Math.min(selection.anchor,selection.end):first;
  const hiBar=preview?Math.max(selection.anchor,selection.end):last;
  const unit=preview?selection.unit:loopUnit;
  const px=w/width, xAt=i=>(i*barWidth-left)*px;
  if(repeating||preview){
    g.fillStyle='rgba(35,44,55,.08)';
    g.fillRect(xAt(loBar),0,(hiBar-loBar+unit)*barWidth*px,h);
  }
  for(let i=Math.floor(left/barWidth);i<Math.ceil((left+width)/barWidth);i++){
    if(beatMode||selection?.unit<1||repeating&&loopUnit<1){
      g.fillStyle='#e3e5e6';
      for(let n=1;n<1/beatUnit();n++)g.fillRect(Math.round(xAt(i+n*beatUnit())),0,px,h);
    }
    const major=i%4===0;
    g.fillStyle=major?'#9ca1a5':'#d7d9da';
    g.fillRect(Math.round(xAt(i)),0,major?2*px:px,h);
  }
  g.fillStyle=t.audible?'color-mix(in srgb, '+t.color+' 65%, #202329)':'#bbc0c3';
  const peakRate=t.buffer.sampleRate/128;
  for(let x=0;x<w;x++){
    const lo=Math.floor((a+(b-a)*x/w)*peakRate),hi=Math.min(t.peaks.length,Math.ceil((a+(b-a)*(x+1)/w)*peakRate));
    let peak=0;for(let i=lo;i<hi;i++)peak=Math.max(peak,t.peaks[i]);
    g.fillRect(x,h*(.5-.44*peak),1,Math.max(1,h*.88*peak));
  }
  if(repeating||preview){
    g.fillStyle='#394149';
    g.fillRect(xAt(loBar),0,2*px,h);
    g.fillRect(xAt(hiBar+unit)-2*px,0,2*px,h);
  }
}
function updateMix(){
  const any=tracks.some(t=>t.solo);
  for(const t of tracks){
    const gain=t.mute||(any&&!t.solo)?0:t.volume;
    t.gain.gain.setTargetAtTime(gain,ctx.currentTime,.006);
    if(t.audible!==(gain>0)){
      t.audible=gain>0;
      draw(t);
    }
  }
}
const palette=['#5683a7','#bb775d','#5b987c','#9475ac','#ad924c','#598e99','#b77494','#859755'];
function addTrack(buffer,filename,saved={}){
  const t={buffer,solo:saved.solo??false,mute:saved.mute??false,volume:saved.volume??1,gain:ctx.createGain(),peaks:new Float32Array(Math.ceil(buffer.length/128))};
  t.gain.connect(ctx.destination);
  for(let c=0;c<buffer.numberOfChannels;c++){
    const pcm=buffer.getChannelData(c);
    for(let k=0;k<t.peaks.length;k++){
      let peak=t.peaks[k];for(let i=k*128,end=Math.min(pcm.length,i+128);i<end;i++)peak=Math.max(peak,Math.abs(pcm[i]));
      t.peaks[k]=peak;
    }
  }
  const row=document.createElement('div');row.className='row';
  row.innerHTML='<div class="lane"><div class="identity"><input class="swatch" type="color" aria-label="트랙 색"><input class="name" aria-label="트랙 이름" spellcheck="false"></div><div class="mix"><button>S</button><button>M</button><input type="range" min="0" max="1" step=".01" value="1"></div></div><div class="wave"><canvas></canvas><i hidden></i></div>';
  const mobileEdit=document.createElement('button');mobileEdit.className='mobile-track';
  const name=row.querySelector('.name'),swatch=row.querySelector('.swatch');
  const slider=row.querySelector('input[type=range]'), buttons=row.querySelectorAll('button');
  let trackName=saved.name||filename.replace(/\.[^.]+$/,'')||filename;
  function applyName(){
    trackName=name.value.trim()||trackName;
    mobileEdit.textContent=trackName;mobileEdit.setAttribute('aria-label',trackName+' 설정');t.name=trackName;name.value=trackName;name.title=trackName;
    swatch.setAttribute('aria-label',trackName+' 색');
    slider.setAttribute('aria-label',trackName+' 음량');
    buttons.forEach((btn,i)=>{
      btn.title=trackName+' '+(i?'음소거':'솔로');
      btn.setAttribute('aria-label',btn.title);
    });
  }
  name.value=trackName;applyName();name.onblur=()=>{applyName();saveSession();};
  name.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape')name.value=trackName;
    if(e.key==='Escape'||e.key==='Enter')name.blur();
  };
  t.color=saved.color||palette[tracks.length%palette.length];swatch.value=t.color;
  row.style.setProperty('--track',t.color);
  swatch.oninput=()=>{
    t.color=swatch.value;row.style.setProperty('--track',t.color);draw(t);
  };
  buttons.forEach((btn,i)=>{
    const key=i?'mute':'solo';btn.setAttribute('aria-pressed',t[key]);
    btn.onclick=()=>{t[key]=!t[key];btn.setAttribute('aria-pressed',t[key]);updateMix();};
  });
  slider.value=t.volume;slider.oninput=()=>{t.volume=+slider.value;updateMix();};
  t.lane=row.querySelector('.lane');t.canvas=row.querySelector('canvas');t.cursor=row.querySelector('i');
  // Browsers suppress click during native scrolling. Accept touch taps even
  // when WebKit dispatches the resulting click as a MouseEvent.
  const wave=row.querySelector('.wave');
  let touchTap=false;
  wave.addEventListener('pointerdown',e=>{touchTap=e.pointerType==='touch';});
  wave.addEventListener('pointercancel',()=>{touchTap=false;});
  wave.onclick=e=>{if(touchTap)seekWave(e.clientX);touchTap=false;};
  const edit=document.createElement('div');edit.className='track-edit';
  for(const [action,icon,label] of [['up','↑','위로'],['down','↓','아래로'],['delete','×','트랙 삭제']]){
    const button=document.createElement('button');button.textContent=icon;button.title=label;button.setAttribute('aria-label',label);
    button.onclick=()=>trackAction(t,action);edit.append(button);
  }
  t.lane.prepend(mobileEdit);t.lane.append(edit);
  mobileEdit.onclick=()=>{
    const sheet=$('trackSheet'),body=$('sheetBody');
    const identity=name.parentElement,mix=slider.parentElement;
    body.append(identity,slider,edit);
    sheet.onclose=()=>{mix.before(identity);mix.append(slider);t.lane.append(edit);};
    sheet.showModal();
  };
  edit.addEventListener('click',()=>{if($('trackSheet').open)$('trackSheet').close();});
  tracks.push(t);duration=Math.max(duration,buffer.duration);$('tracks').append(row);updateMix();return t;
}
async function loadFiles(files){
  if(loading||!files.length)return;
  loading=true;$('add').disabled=true;
  if(playing)stop();
  const errors=[];
  try{
    ctx??=new AudioContext();await ctx.resume();
    for(const file of files){
      $('status').textContent=file.name+' 여는 중…';
      try{
        await importFile(file,errors);
      }catch(e){errors.push(file.name+' — '+(e.message||'열 수 없는 파일'));}
    }
    refresh();
  }catch(e){errors.push(e.message);}finally{
    if(decoder){decoder.terminate();decoder=null;}
    $('status').textContent=errors.join('\n');$('add').disabled=false;loading=false;$('files').value='';
  }
}
$('empty').onclick=()=>$('files').click();
$('files').onchange=e=>loadFiles([...e.target.files]);$('add').onclick=()=>$('files').click();
window.ondragover=e=>{e.preventDefault();$('desk').classList.add('drag');};
window.ondragleave=e=>{if(!e.relatedTarget)$('desk').classList.remove('drag');};
window.ondrop=e=>{e.preventDefault();$('desk').classList.remove('drag');loadFiles([...e.dataTransfer.files]);};
$('sheetClose').onclick=()=>$('trackSheet').close();
$('trackSheet').onclick=e=>{if(e.target===e.currentTarget)$('trackSheet').close();};
matchMedia('(max-width:700px), (pointer:coarse)').addEventListener('change',()=>{if($('trackSheet').open)$('trackSheet').close();});
$('loopBack').onclick=()=>moveLoop(-1);
$('loopForward').onclick=()=>moveLoop(1);
$('play').onclick=toggle;
$('loop').onclick=()=>{const was=playing;if(was)stop();repeating=!repeating;if(repeating)position=startBar(first);refresh();if(was)start(position);};
$('speed').oninput=()=>{
  const was=playing;if(was)stop();
  speed=Number($('speed').value);$('rate').textContent=speed+'×';
  if(was)start(position);
};
$('beatMode').onclick=()=>{beatMode=!beatMode;$('beatMode').setAttribute('aria-pressed',beatMode);tracks.forEach(draw);};
for(const id of ['bpm','meter','offset'])$(id).onchange=()=>{
  const was=playing;if(was)stop();
  bpm=Math.min(500,Math.max(10,Number($('bpm').value)||120));$('bpm').value=bpm;
  const [n,d]=$('meter').value.split('/').map(Number);beats=n*4/d;
  offset=Math.max(0,Math.min(Number($('offset').value)||0,Math.max(0,duration-.01)));$('offset').value=offset;
  if(loopUnit!==1)loopUnit=beatUnit();
  const max=Math.max(0,(Math.ceil((duration-offset)/measure()/loopUnit)-1)*loopUnit);
  first=Math.min(max,Math.round(first/loopUnit)*loopUnit);last=Math.min(max,Math.round(last/loopUnit)*loopUnit);refresh();if(was)start(position);
};
window.onkeydown=e=>{
  if(repeating&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&
     !e.target.closest('input,select,textarea,[contenteditable]')&&
     (e.key==='ArrowLeft'||e.key==='ArrowRight')){
    e.preventDefault();moveLoop(e.key==='ArrowLeft'?-1:1);return;
  }
  if(e.code==='Space'&&!['BUTTON','INPUT','SELECT'].includes(e.target.tagName)){e.preventDefault();if(!e.repeat)toggle();}};
function tick(){
  updateSelection();
  const t=elapsed();if(playing&&!repeating&&t>=duration)stop();
  $('clock').textContent=Math.floor(t/60)+':'+(t%60).toFixed(1).padStart(4,'0');
  const [a,b]=view();for(const track of tracks){track.cursor.hidden=t<a||t>=b;track.cursor.style.left=(100*(t-a)/(b-a))+'%';}
  requestAnimationFrame(tick);
}
$('board').addEventListener('scroll',()=>tracks.forEach(draw),{passive:true});
new ResizeObserver(()=>tracks.forEach(draw)).observe($('desk'));tick();
bindSongs();restoreSession();
