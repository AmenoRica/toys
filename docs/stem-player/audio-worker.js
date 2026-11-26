importScripts('vendor/ffmpeg-core.js');
let core;
self.onmessage = async ({data}) => {
  try {
    core ??= await createFFmpegCore({
      mainScriptUrlOrBlob: '#'+btoa(JSON.stringify({wasmURL:new URL('vendor/ffmpeg-core.wasm',self.location.href).href}))
    });
    const input='input'+data.extension;
    try {
      core.FS.writeFile(input,new Uint8Array(data.bytes));
      core.exec('-protocol_whitelist','file,pipe','-i',input,'-map','0:a:0','-c:a','pcm_f32le','output.wav');
      if(core.ret!==0) throw Error();
      const wav=core.FS.readFile('output.wav');
      self.postMessage({wav:wav.buffer},[wav.buffer]);
    } finally {
      for(const path of [input,'output.wav']) {
        if(core.FS.analyzePath(path).exists) core.FS.unlink(path);
      }
      core.reset();
    }
  } catch {
    self.postMessage({error:'오디오를 읽을 수 없습니다.'});
  }
};
