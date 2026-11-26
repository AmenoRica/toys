let decoder;
function convertAudio(bytes, name) {
  decoder ??= new Worker('audio-worker.js');
  const extension=name.match(/\.[a-z0-9]{1,10}$/i)?.[0] || '';
  return new Promise((resolve,reject)=>{
    decoder.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.wav);
    decoder.onerror=()=>{decoder.terminate();decoder=null;reject(Error('오디오 디코더를 열 수 없습니다.'));};
    decoder.postMessage({bytes,extension},[bytes]);
  });
}
async function importAudio(blob, name) {
  const bytes=await blob.arrayBuffer();
  let buffer;
  try { buffer=decodeAiff(bytes,ctx)||await ctx.decodeAudioData(bytes.slice(0)); }
  catch { buffer=await ctx.decodeAudioData(await convertAudio(bytes,name)); }
  const track=addTrack(buffer,name);
  await cacheTrack(track,name);
}
function isMediaEntry(path) {
  if(path.split(/[\\/]/).some(part=>part.startsWith('.')||part==='__MACOSX'))return false;
  return /\.(?:wav|wave|w64|rf64|bwf|amb|aif|aiff|aifc|caf|flac|alac|mp[1234]|mpa|m4[abprv]|aac|adts|ac3|eac3|ec3|dts|ogg|oga|ogv|opus|spx|weba|webm|wma|wmv|asf|au|snd|ape|wv|tta|tak|mka|mkv|mov|avi|mpeg|mpg|ts|m2ts|vob|3gp2?|3g2|amr|awb|gsm|mpc|dsf|dff|aax|mxf|flv|voc|8svx|ircam|nist|sph|nut|ofr|oma|aa3|ra|rm|aob|ast|adx|brstm|bcstm|bfstm|vag)$/i.test(path);
}
async function importFile(file, errors) {
  const signature=new DataView(await file.slice(0,4).arrayBuffer());
  const isZip=/\.zip$/i.test(file.name)||(signature.byteLength===4 && [0x504b0304,0x504b0506].includes(signature.getUint32(0)));
  if(!isZip)return importAudio(file,file.name);
  const reader=new zip.ZipReader(new zip.BlobReader(file),{useWebWorkers:false});
  try {
    const entries=(await reader.getEntries()).filter(e=>!e.directory&&isMediaEntry(e.filename));
    if(!entries.length)throw Error('오디오 파일이 없습니다.');
    for(const entry of entries){
      $('status').textContent=entry.filename+' 여는 중…';
      try {
        const blob=await entry.getData(new zip.BlobWriter(),{checkSignature:true});
        await importAudio(blob,entry.filename.split(/[\\/]/).pop());
      } catch(e){errors.push(entry.filename+' — '+(entry.encrypted?'암호화된 항목':e.message));}
    }
  } finally {await reader.close();}
}
