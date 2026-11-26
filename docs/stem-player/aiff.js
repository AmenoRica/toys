// Standard AIFF and the uncompressed AIFF-C encodings commonly exported by DAWs.
function decodeAiff(bytes, context) {
  const v = new DataView(bytes);
  const tag = p => String.fromCharCode(...new Uint8Array(bytes, p, 4));
  if (v.byteLength < 12 || tag(0) !== 'FORM' || !['AIFF','AIFC'].includes(tag(8))) return null;
  let comm, data, end;
  for (let p = 12; p + 8 <= bytes.byteLength;) {
    const n = v.getUint32(p + 4), start = p + 8;
    if (start + n > bytes.byteLength) throw Error('AIFF 청크가 잘렸습니다.');
    if (tag(p) === 'COMM' && n >= 18) comm = start;
    if (tag(p) === 'SSND' && n >= 8) { data = start + 8 + v.getUint32(start); end = start + n; }
    p = start + n + (n % 2);
  }
  if (comm === undefined || data === undefined) throw Error('AIFF 오디오 정보가 없습니다.');
  const ch = v.getUint16(comm), frames = v.getUint32(comm+2), bits = v.getUint16(comm+6);
  const rate = Math.round((v.getUint32(comm+10) + v.getUint32(comm+14)/2**32) * 2**(v.getUint16(comm+8)-16383-31));
  const codec = tag(8) === 'AIFC' ? tag(comm+18) : 'NONE';
  const le = codec === 'sowt', float = /^fl(32|64)$/i.test(codec);
  if ((!float && !['NONE','twos','sowt'].includes(codec)) || !(float ? [32,64] : [8,16,24,32]).includes(bits)) throw Error('지원하지 않는 AIFF 인코딩입니다.');
  const width = bits/8;
  if (!frames || !ch || data + frames*ch*width > end) throw Error('AIFF 샘플 길이가 올바르지 않습니다.');
  const buffer = context.createBuffer(ch,frames,rate);
  for(let c=0;c<ch;c++) {
    const out=buffer.getChannelData(c);
    for(let i=0,p=data+c*width;i<frames;i++,p+=ch*width) {
      if(float) out[i]=bits===32?v.getFloat32(p):v.getFloat64(p);
      else if(bits===24) {
        const value=le?v.getUint16(p,true)+(v.getInt8(p+2)<<16):(v.getInt8(p)<<16)+v.getUint16(p+1);
        out[i]=value/8388608;
      } else out[i]=(bits===8?v.getInt8(p):bits===16?v.getInt16(p,le):v.getInt32(p,le))/2**(bits-1);
    }
  }
  return buffer;
}
