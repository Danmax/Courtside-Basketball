import { node } from './ui.js';
import { EVENT_PADS } from './event-sounds.js';
import { decodeSampleFile, processSample } from './audio-samples.js';
export function mountSampleEditor(parent, { audio, save }) {
  const panel=node('section','',parent,'soundboard-setup');node('h2','Sample studio',panel);
  node('p','Upload a clip up to 4 seconds or record up to 10 seconds. Preview effects, then save to a pad. Pitch changes playback speed too.',panel,'soundboard-help');
  const field=(label,tag='input')=>{const wrap=node('label',label,panel);const input=node(tag,'',wrap);input.setAttribute('aria-label',label);return input;};
  const pad=field('Sample pad','select');for(const item of EVENT_PADS)node('option',item.label,pad).value=item.id;
  const name=field('Sample name');name.maxLength=80;name.value='My sample';
  const upload=field('Upload sound');upload.type='file';upload.accept='audio/*';
  const actions=node('div','',panel,'sampler-controls');
  const status=node('p','',panel,'soundboard-help');status.setAttribute('role','status');
  let buffer=null, recorder=null, stream=null, timer=0, generation=0, busy=false;
  const button=(label,fn)=>{const el=node('button',label,actions);el.type='button';el.onclick=()=>{void Promise.resolve().then(fn).catch(e=>{status.textContent=e.message;});};return el;};
  function stopTracks(){clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());stream=null;}
  function controls(){for(const el of [pad,name,pitch,echo,voice])el.disabled=busy||!!recorder;record.disabled=busy||!!recorder;stop.disabled=!recorder;preview.disabled=apply.disabled=busy||!!recorder||!buffer;upload.disabled=busy||!!recorder;remove.disabled=busy||!!recorder;}
  async function load(file, recording = false){buffer=null;busy=true;controls();try{const next=await decodeSampleFile(file, { recording });buffer=next;name.value=file.name.replace(/\.[^.]+$/,'').slice(0,80)||'Recording';status.textContent=`Ready: ${buffer.duration.toFixed(2)} seconds. Preview before saving.`;}finally{busy=false;controls();}}
  upload.onchange=()=>{const file=upload.files[0];if(file)void load(file).catch(e=>{status.textContent=e.message;});};
  const record=button('Record microphone',async()=>{
    const token=++generation;busy=true;controls();status.textContent='Waiting for microphone permission…';
    try{
      if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder)throw new Error('Microphone recording requires a supported browser on HTTPS.');
      const mic=await navigator.mediaDevices.getUserMedia({audio:true});if(token!==generation){mic.getTracks().forEach(track=>track.stop());return;}
      stream=mic;const chunks=[];const current=new MediaRecorder(mic);recorder=current;
      current.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      current.onstop=()=>{stopTracks();recorder=null;busy=false;controls();if(token===generation)void load(new File(chunks,'Recording.webm',{type:current.mimeType}), true).catch(e=>{status.textContent=e.message;});};
      current.onerror=()=>{generation++;stopTracks();recorder=null;busy=false;controls();status.textContent='Recording failed. Try again or upload a sound.';};
      current.start();busy=false;controls();status.textContent='Recording… stops automatically after 10 seconds.';timer=setTimeout(()=>{if(current.state==='recording')current.stop();stopTracks();},10000);
    }catch(error){stopTracks();busy=false;controls();throw error;}
  });
  const stop=button('Stop recording',()=>{if(recorder?.state==='recording')recorder.stop();stopTracks();});
  const pitch=field('Pitch / speed (semitones)');pitch.type='number';pitch.min=-12;pitch.max=12;pitch.step=1;pitch.value=0;
  const echo=field('Echo (%)');echo.type='range';echo.min=0;echo.max=60;echo.value=0;
  const voice=field('Voice effect','select');for(const [id,label] of [['natural','Natural'],['deep','Deep voice'],['chipmunk','Chipmunk'],['robot','Robot'],['radio','Radio']])node('option',label,voice).value=id;
  const processed=()=>processSample(buffer,{pitch:Number(pitch.value),echo:Number(echo.value)/100,voice:voice.value},name.value.trim()||'My sample');
  const preview=button('Preview sample',async()=>{await audio.unlock();busy=true;controls();try{await audio.play(pad.value,await processed());status.textContent='Playing processed preview.';}finally{busy=false;controls();}});
  const apply=button('Save sample to pad',async()=>{busy=true;controls();try{const selected=pad.value;await save(selected,await processed());status.textContent='Sample saved. This pad now plays your processed audio locally and in OBS.';}finally{busy=false;controls();}});
  const remove=button('Restore built-in sound',async()=>{busy=true;controls();try{await save(pad.value,null);status.textContent='Built-in sound restored.';}finally{busy=false;controls();}});
  node('p','Effects are baked into the saved sample. Keep the original file to make a different version later. Studio backups include saved audio; the shared 3 MB studio limit still applies.',panel,'soundboard-help');
  window.addEventListener('pagehide',()=>{generation++;if(recorder?.state==='recording')recorder.stop();stopTracks();},{once:true});controls();
}
