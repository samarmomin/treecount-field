(()=>{'use strict';
const $=id=>document.getElementById(id), v=$('video'), canvas=$('view'), ctx=canvas.getContext('2d'), stage=$('stage');
const analysis=document.createElement('canvas'), ac=analysis.getContext('2d',{willReadFrequently:true});
const frame=document.createElement('canvas'), fc=frame.getContext('2d'), annotationCanvas=$('annotationCanvas'), annCtx=annotationCanvas.getContext('2d');
const KEYS={history:'treecount-yolo-history-v1',draft:'treecount-yolo-draft-v1',annotations:'treecount-yolo-annotations-v1'};
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch{return d}};
function set(k,value){try{localStorage.setItem(k,JSON.stringify(value));return true}catch(e){notice('Local storage is full or blocked. Export your data before leaving.');return false}}
let history=get(KEYS.history,[]), annotations=get(KEYS.annotations,[]), draft=get(KEYS.draft,null);
// Demo runs are transient. Also discard demo drafts left by older releases.
if(draft?.source==='demo'){draft=null;try{localStorage.removeItem(KEYS.draft)}catch{}}
let session=draft||makeSession(), source=null, stream=null, fileUrl=null, running=false, tracker=null, lastDetection=0, tracks=[], lastReverse=false, demoTime=0, lastTick=0, lastDraw=0, hasFrame=false, annotation=null, drag=null, raf=0, fps=0, trackingTime=0, recovered=!!draft?.events?.length;
let labelledTracks=new Map(), yolo=new TreeYolo.Detector(), detectorGeneration=0, detecting=false, loadingModel=false;
const currentEngine=()=>source==='demo'?'heuristic':$('engine').value;
const modelReady=()=>currentEngine()!=='yolo'||!!yolo.session;
function modelState(text){$('modelState').textContent=text}
async function importWeights(buffer,name,persistWeights){
  if(source||loadingModel)return;
  loadingModel=true;modelState('Loading…');render();
  try{
    await yolo.load(buffer,name);modelState('YOLO ready');$('modelHelp').textContent=name+' · local inference · one standing-trunk class. Clone classification and fork grouping are not trained.';
    if(persistWeights){try{await TreeYolo.storeWeights(name,buffer)}catch(err){notice('Model loaded for this session, but offline storage failed. Reload the file next time.')}}
  }catch(err){modelState('Model not loaded');notice('YOLO initialization failed: '+err.message)}
  finally{loadingModel=false;render()}
}
async function initModel(){
  try{let saved=await TreeYolo.loadWeights();if(saved){await importWeights(saved.buffer,saved.name,false);return}}catch(e){}
  modelState('Choose ONNX file');render()
}
$('modelFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(f.size>50*1024*1024){notice('Use the single-class TreeCount model, under 50 MB.');return}await importWeights(await f.arrayBuffer(),f.name,true)};
$('engine').onchange=()=>{tracks=[];notice(currentEngine()==='yolo'?'YOLO pilot selected. Clone labels remain manual.':'Original shape detector selected.');render();if(hasFrame)draw()};
$('yoloConf').oninput=()=>{$('yoloConfVal').value=$('yoloConf').value+'%'};
async function testPhoto(f){
  if(!f||source||loadingModel||!modelReady()||session.events.length||detecting)return;
  const url=URL.createObjectURL(f),token=++detectorGeneration;detecting=true;render();
  try{
    const im=new Image();im.src=url;await im.decode();let w=Math.min(1280,im.naturalWidth),h=Math.round(im.naturalHeight*w/im.naturalWidth);
    frame.width=w;frame.height=h;fc.drawImage(im,0,0,w,h);hasFrame=true;$('placeholder').hidden=true;
    let c=config(),d;if(currentEngine()==='yolo')d=await yolo.detect(frame,c);else d=TreeVision.detect(fc.getImageData(0,0,w,h),c);
    if(token!==detectorGeneration)return;
    tracks=d.map((a,i)=>({...a,id:i+1,hits:2,counted:false}));$('sourceLabel').textContent='Photo test (not counted)';$('trackingLabel').textContent=d.length+' trunk proposals';
    notice('Photo test: '+d.length+' proposals. These are detections, not unique trees or a row count.');draw()
  }catch(err){notice('Photo analysis failed: '+err.message)}
  finally{URL.revokeObjectURL(url);detecting=false;render()}
}
$('photoFile').onchange=e=>testPhoto(e.target.files[0]);
function uid(){return globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)}
function makeSession(){return {id:uid(),row:$('rowId').value.trim()||'Row 01',clone:$('clone').value,direction:$('direction').value,source:'manual',detector:null,started:new Date().toISOString(),ended:null,events:[]}}
function count(s){return Math.max(0,s.events.reduce((n,e)=>n+e.delta,0))}
function activeEvents(s){const alive=[];for(let e of s.events){if(e.delta>0)alive.push(e);else if(e.delta<0){let i=e.target?alive.findIndex(x=>x.id===e.target):alive.length-1;if(i>=0)alive.splice(i,1)}}return alive}
function clones(s){const a=activeEvents(s);return {c3:a.filter(e=>e.clone==='Clone 3').length,c7:a.filter(e=>e.clone==='Clone 7').length,unknown:a.filter(e=>!['Clone 3','Clone 7'].includes(e.clone)).length}}
function notice(t){$('notice').textContent=t}
function cameraMessage(t){const el=$('cameraMessage');el.textContent=t||'';el.hidden=!t}
function config(){return {roiTop:+$('roiTop').value/100,roiBottom:+$('roiBottom').value/100,minWidth:+$('minWidth').value/100,maxWidth:+$('maxWidth').value/100,sensitivity:+$('sensitivity').value/100,gate:+$('gate').value/100,direction:session.direction,mergeForks:$('mergeForks').checked,yoloConfidence:+$('yoloConf').value/100}}
function persist(){if(session.source==='demo'){try{localStorage.removeItem(KEYS.draft)}catch{};return}set(KEYS.draft,session)}
function updateFields(){session.row=$('rowId').value.trim()||'Unnamed row';session.clone=$('clone').value;session.direction=$('direction').value;persist();render()}
function render(){
  $('count').textContent=count(session);$('rowDisplay').textContent=session.row+' · '+session.clone;
  const totals=clones(session);for(let k of ['c3','c7','unknown'])$(k).textContent=totals[k];
  const active=activeEvents(session);$('treeLogCount').textContent=active.length+' active';$('treeLog').replaceChildren();
  if(!active.length){const p=document.createElement('p');p.className='hint';p.textContent='Trees will appear here after they cross the counting gate.';$('treeLog').append(p)}
  for(let e of active.slice().reverse()){
    const article=document.createElement('article'),d=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('small'),sel=document.createElement('select'),btn=document.createElement('button');
    d.className='data';title.textContent=e.track?'Tree #'+e.track:'Manual tree';meta.textContent=e.kind+(e.stems>1?' · possible fork':'');d.append(title,meta);sel.setAttribute('aria-label','Verified clone for '+title.textContent);
    for(let label of ['Unknown','Clone 3','Clone 7']){const opt=document.createElement('option');opt.value=label;opt.textContent=label;sel.append(opt)}sel.value=['Clone 3','Clone 7'].includes(e.clone)?e.clone:'Unknown';sel.disabled=!!session.ended;sel.onchange=()=>{e.clone=sel.value;persist();render()};
    btn.textContent='Remove';btn.disabled=!!session.ended;btn.onclick=()=>{session.events.push({id:uid(),at:new Date().toISOString(),delta:-1,target:e.id,kind:'manual',clone:e.clone});persist();render()};article.append(d,sel,btn);$('treeLog').append(article);
  }
  let field=history.filter(r=>r.source!=='demo');$('total').textContent=field.reduce((s,r)=>s+count(r),0);$('savedRows').textContent=field.length+' field session'+(field.length===1?'':'s');
  $('history').replaceChildren();if(!history.length){let p=document.createElement('p');p.className='hint';p.textContent='No saved rows yet.';$('history').append(p)}
  for(let r of [...history].reverse()){
    const ar=document.createElement('article'),d=document.createElement('div'),s=document.createElement('strong'),sm=document.createElement('small'),b=document.createElement('b'),del=document.createElement('button');
    d.className='data';s.textContent=r.row;sm.textContent=r.clone+' · '+r.source+' · '+new Date(r.started).toLocaleDateString();d.append(s,sm);b.textContent=count(r);del.textContent='Delete';del.onclick=()=>{if(confirm('Delete saved session '+r.row+'?')){history=history.filter(x=>x.id!==r.id);set(KEYS.history,history);render()}};ar.append(d,b,del);$('history').append(ar)
  }
  $('annotationCount').textContent=annotations.length+' saved';$('examples').replaceChildren();
  for(let a of annotations.slice(-12).reverse()){
    let card=document.createElement('div'),im=document.createElement('img'),span=document.createElement('span');card.className='sample';im.src=a.crop;im.alt='Labelled tree trunk';span.textContent=a.clone+(a.multiStem?' · fork':'');card.append(im,span);$('examples').append(card);
  }
  $('minus').disabled=count(session)<=0||session.ended!==null;$('plus').disabled=session.ended!==null;
  $('start').disabled=!!source||session.ended!==null||recovered||loadingModel||!modelReady()||detecting;$('demo').disabled=!!source||session.ended!==null||recovered;$('file').disabled=!!source||session.ended!==null||recovered||loadingModel||!modelReady()||detecting;$('pause').disabled=!source;$('pause').textContent=running?'Pause':'Resume';$('stop').disabled=session.ended!==null||(!source&&!session.events.length);$('annotate').disabled=!hasFrame||source==='demo';
  $('record').disabled=$('file').disabled;$('modelFile').disabled=!!source||session.events.length>0||loadingModel||detecting;$('engine').disabled=$('modelFile').disabled;$('photoFile').disabled=!!source||session.events.length>0||loadingModel||detecting||!modelReady();
  for(let id of ['rowId','clone','direction','gate'])$(id).disabled=!!source||session.events.length>0||session.ended!==null;
  $('lockStatus').textContent=$('rowId').disabled?'Locked for this row':'Editable';
}
function restoreUI(){$('rowId').value=session.row;$('clone').value=session.clone;$('direction').value=session.direction;render()}
function clearSource(){
  detectorGeneration++;cancelAnimationFrame(raf);raf=0;running=false;if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}v.pause();v.srcObject=null;v.removeAttribute('src');if(fileUrl){URL.revokeObjectURL(fileUrl);fileUrl=null}source=null;tracker=null;tracks=[];lastReverse=false;
}
function resetCounter(){
  // Reset the active session only. Saved rows and training examples are not touched.
  if(!session.ended&&session.source!=='demo'&&session.events.length&&!confirm('Reset this unsaved row? Its current tree counts and corrections will be discarded. Saved rows and training examples will not be affected.'))return;
  clearSource();const row=session.row,clone=session.clone,dir=session.direction;
  $('rowId').value=row;$('clone').value=clone;$('direction').value=dir;
  session=makeSession();recovered=false;hasFrame=false;labelledTracks.clear();annotation=null;drag=null;demoTime=0;trackingTime=0;
  ctx.clearRect(0,0,canvas.width,canvas.height);$('placeholder').hidden=false;stage.style.aspectRatio='16/9';
  $('sourceLabel').textContent='Camera preview';$('trackingLabel').textContent='Ready';$('file').value='';$('record').value='';cameraMessage('');
  persist();restoreUI();notice('Counter reset. Saved rows and training examples are unchanged.');
}
function startCommon(name){
  source=name;session.source=name;session.detector=currentEngine();detectorGeneration++;tracker=new TreeVision.Tracker(config());running=true;lastDetection=0;lastDraw=0;lastTick=0;fps=0;tracks=[];hasFrame=false;trackingTime=0;labelledTracks.clear();
  $('sourceLabel').textContent=name==='camera'?'Live rear camera':name==='demo'?'Synthetic demonstration':'Recorded video';$('placeholder').hidden=true;persist();render();raf=requestAnimationFrame(tick);
}
function canStart(name){if(session.ended||recovered)return false;if(session.events.length&&session.source!==name){notice('Save the current row or start a new row before changing the input source.');return false}return true}
async function camera(){
  if(!canStart('camera')||!modelReady())return;
  cameraMessage('');
  if(!isSecureContext||!navigator.mediaDevices?.getUserMedia){const msg='Live camera access is blocked in this viewer ('+location.protocol+'). Open the file directly in Chrome, or use the recorded-video option. A secure HTTPS/localhost version is needed if direct file access is blocked.';notice(msg);cameraMessage(msg);return}
  $('start').disabled=true;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});v.srcObject=stream;await v.play();startCommon('camera');notice('Walk slowly in one direction. Keep only the selected row in view and the trunk bases inside the green band.');}
  catch(e){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}const msg='Camera unavailable: '+(e.name||'error')+'. '+(e.name==='NotAllowedError'?'Allow camera permission for Chrome and the page. If the downloaded file is blocked, use HTTPS or recorded video.':e.name==='NotFoundError'?'No accessible camera was found. Check the Android camera app and permission.':'Check the camera permission and close other apps using the camera.');notice(msg);cameraMessage(msg);render()}
}
async function openVideo(f){if(!f||!canStart('video')||!modelReady())return;try{fileUrl=URL.createObjectURL(f);v.src=fileUrl;v.playbackRate=$('engine').value==='yolo'?.5:1;await v.play();startCommon('video');notice('Recorded video analysis. Use a slow, continuous sideways pass.');}
  catch(e){if(fileUrl)URL.revokeObjectURL(fileUrl);fileUrl=null;notice('Could not open this video. Try a phone MP4 video.');render()}}
function startDemo(){if(!canStart('demo'))return;demoTime=0;startCommon('demo');notice('Synthetic demo uses the original shape detector: 8 simulated trees, including a visible fork. Demo counts are not included in field totals.')}
function pause(){
  if(!source)return;
  running=!running;if(!running){detectorGeneration++;if(source==='video')v.pause();cancelAnimationFrame(raf);raf=0;notice('Paused. Keep the camera pointed at the same row when resuming.')}
  else{if(source==='video')v.play().catch(()=>notice('Video could not resume.'));lastTick=0;lastDetection=0;lastDraw=0;raf=requestAnimationFrame(tick);notice('Counting resumed. Continue in the same direction.')}
  render();
}
function demoFrame(t){
  const w=960,h=540;frame.width=w;frame.height=h;
  fc.fillStyle='#b5c9be';fc.fillRect(0,0,w,h);fc.fillStyle='#67885f';fc.fillRect(0,115,w,425);fc.fillStyle='#9d8d62';fc.fillRect(0,440,w,100);
  for(let i=0;i<23;i++){let x=((i*109+t*39)%1100)-80;fc.fillStyle='#4f704b';fc.fillRect(x,138,10,310);fc.fillStyle='#638851';fc.beginPath();fc.ellipse(x+5,130,52,60,0,0,Math.PI*2);fc.fill()}
  // Eight rooted silhouettes; one forks above its shared lower trunk.
  for(let i=0;i<8;i++){
    let x=(t*100-i*170)-80;if(session.direction==='rl')x=w-x;
    if(x < -100||x>w+100)continue;
    fc.fillStyle='#6d9a60';fc.beginPath();fc.ellipse(x,88,100,103,0,0,Math.PI*2);fc.fill();
    fc.fillStyle='#c4b4a3';fc.fillRect(x-16,95,32,380);fc.fillStyle='#a28d76';fc.fillRect(x+7,95,6,380);
    if(i===3){fc.strokeStyle='#c4b4a3';fc.lineWidth=24;fc.beginPath();fc.moveTo(x,250);fc.lineTo(x-39,120);fc.stroke();fc.beginPath();fc.moveTo(x,250);fc.lineTo(x+40,120);fc.stroke()}
  }
}
function capture(){
  if(source==='demo'){demoFrame(demoTime);return true}
  if(v.readyState<2||!v.videoWidth)return false;
  const w=Math.min(1280,v.videoWidth),h=Math.round(v.videoHeight*w/v.videoWidth);if(frame.width!==w||frame.height!==h){frame.width=w;frame.height=h}fc.drawImage(v,0,0,w,h);return true
}
function draw(){
  if(!hasFrame)return;const w=frame.width,h=frame.height;if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;stage.style.aspectRatio=w+'/'+h}
  ctx.drawImage(frame,0,0);const c=config();ctx.fillStyle='rgba(39,151,92,.10)';ctx.fillRect(0,h*c.roiTop,w,h*(c.roiBottom-c.roiTop));ctx.strokeStyle='#61dc92';ctx.lineWidth=3;ctx.setLineDash([12,8]);ctx.strokeRect(1,c.roiTop*h,w-2,(c.roiBottom-c.roiTop)*h);ctx.strokeStyle='#ffce59';ctx.beginPath();ctx.moveTo(c.gate*w,c.roiTop*h);ctx.lineTo(c.gate*w,c.roiBottom*h);ctx.stroke();ctx.setLineDash([]);
  for(let a of tracks){if(a.hits<2)continue;const x=(a.x-a.w/2)*w,y=a.y*h,bw=a.w*w,bh=a.h*h;ctx.strokeStyle=a.counted?'#ffd460':'#55dd8d';ctx.lineWidth=Math.max(2,w/330);ctx.strokeRect(x,y,bw,bh);ctx.fillStyle=ctx.strokeStyle;ctx.font='bold '+Math.max(13,w/55)+'px system-ui';const name='#'+a.id+(a.counted?' ✓':'')+(a.stems>1?' fork?':'');let tw=ctx.measureText(name).width+10;ctx.fillRect(x,Math.max(0,y-w/36),tw,w/36);ctx.fillStyle='#183025';ctx.fillText(name,x+5,Math.max(14,y-5))}
}
function tick(tm){
  if(!running||!source)return;
  if(lastTick){const dt=Math.min(.25,(tm-lastTick)/1000);trackingTime+=dt;if(source==='demo')demoTime+=Math.min(.15,dt)}lastTick=tm;
  if(source==='video'&&v.ended){running=false;notice('Video finished. Save the row to retain its count.');render();return}
  if(tm-lastDraw>=28&&capture()){
    hasFrame=true;lastDraw=tm;
    const engine=currentEngine();
    if(!detecting&&tm-lastDetection>=(engine==='yolo'?250:105)){
      const c=config();if(c.roiBottom-c.roiTop<.16)c.roiBottom=Math.min(.99,c.roiTop+.16);
      const now=source==='video'?v.currentTime:trackingTime, token=detectorGeneration, previous=lastDetection;lastDetection=tm;
      if(engine==='yolo'){
        detecting=true;
        yolo.detect(frame,c).then(det=>{
          if(token!==detectorGeneration||!running||!tracker)return;
          handleDetections(det,c,now,previous?1000/(tm-previous):0,engine);
        }).catch(err=>{
          if(token!==detectorGeneration)return;
          running=false;if(source==='video')v.pause();notice('YOLO stopped: '+err.message+' Reset the row or explicitly choose the original detector.');render()
        }).finally(()=>{detecting=false;render()});
      }else{
        const w=320,h=Math.max(100,Math.round(w*frame.height/frame.width));if(analysis.width!==w||analysis.height!==h){analysis.width=w;analysis.height=h}
        ac.drawImage(frame,0,0,w,h);handleDetections(TreeVision.detect(ac.getImageData(0,0,w,h),c),c,now,previous?1000/(tm-previous):0,engine);
      }
      if(source==='demo'&&demoTime>18){running=false;notice('Demo finished. Expected 8 rooted trees. Demo uses the original shape detector.');render();draw();return}
      if($('annotate').disabled&&source!=='demo')$('annotate').disabled=false;
    }
    draw();
  }
  raf=requestAnimationFrame(tick);
}
function handleDetections(det,c,now,rate,engine){
  tracker.cfg=c;const r=tracker.update(det,now);tracks=r.tracks;fps=rate;
  if(r.events.length){for(let e of r.events)session.events.push({id:uid(),at:new Date().toISOString(),delta:1,kind:'auto',track:e.trackId,score:Math.round(e.confidence*100)/100,stems:e.stems,clone:labelledTracks.get(e.trackId)||session.clone,detector:engine});persist();render()}
  $('trackingLabel').textContent=(engine==='yolo'?'YOLO · ':'Shape · ')+tracks.filter(a=>a.hits>=2).length+' tracks · '+Math.round(fps)+' Hz'+(engine==='yolo'?' · '+Math.round(yolo.milliseconds)+' ms':'');
  if(r.reverse&&!lastReverse)notice('Reverse motion detected. Keep walking in the selected direction; otherwise counts may duplicate.');else if(!r.reverse&&lastReverse)notice('Tracking forward. Keep the trunk bases visible.');lastReverse=r.reverse;
}
function manual(delta){if(session.ended||count(session)+delta<0)return;const target=delta<0?activeEvents(session).at(-1):null;session.events.push({id:uid(),at:new Date().toISOString(),delta,kind:'manual',track:null,score:null,stems:null,clone:target?.clone||session.clone,target:target?.id});persist();render()}
function saveRow(){if(session.ended)return;clearSource();session.ended=new Date().toISOString();const revised=history.filter(x=>x.id!==session.id);revised.push(structuredClone(session));if(set(KEYS.history,revised)){history=revised;localStorage.removeItem(KEYS.draft);notice('Row saved locally. Select New empty row for the next pass.');}else{session.ended=null;persist();notice('Could not save the row. Export your current data before closing.')}render();$('trackingLabel').textContent='Saved'}
function newRow(){if(!session.ended&&(session.events.length||source)&&!confirm('Discard the unsaved row and start a new one?'))return;clearSource();const m=session.row.match(/^(.*?)(\d+)$/),next=m?m[1]+String(+m[2]+1).padStart(m[2].length,'0'):'Row '+String(history.length+1).padStart(2,'0');$('rowId').value=next;$('clone').value='Unknown';session=makeSession();recovered=false;hasFrame=false;ctx.clearRect(0,0,canvas.width,canvas.height);$('placeholder').hidden=false;stage.style.aspectRatio='16/9';$('sourceLabel').textContent='Camera preview';$('trackingLabel').textContent='Ready';persist();restoreUI();notice('New row ready. Select the known clone and counting direction.')}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function csv(v){return '"'+String(v??'').replaceAll('"','""')+'"'}
function exportRows(){const all=[...history,...(!session.ended&&session.events.length?[session]:[])];if(!all.length){notice('No count records to export yet.');return}
  const lines=[['row_id','session_id','known_clone','source','started','ended','total','clone_3','clone_7','unlabelled','automatic_count','manual_adjustment','fork_proposals','direction','detector']];
  for(let r of all){const c=clones(r);lines.push([r.row,r.id,r.clone,r.source,r.started,r.ended,count(r),c.c3,c.c7,c.unknown,r.events.filter(e=>e.kind==='auto').length,r.events.filter(e=>e.kind==='manual').reduce((n,e)=>n+e.delta,0),r.events.filter(e=>e.kind==='auto'&&e.stems>1).length,r.direction,r.detector||'heuristic']);}
  download('treecount_rows.csv',lines.map(r=>r.map(csv).join(',')).join('\r\n'),'text/csv;charset=utf-8');notice('Export includes saved rows and any unsaved row with counts. Demo rows are labelled.')}
function exportEvents(){const all=[...history,...(!session.ended&&session.events.length?[session]:[])],lines=[['row_id','session_id','source','event_id','timestamp','delta','method','track_id','clone','trunk_score','stems','corrected_event_id','detector']];
  for(let r of all)for(let e of r.events)lines.push([r.row,r.id,r.source,e.id,e.at,e.delta,e.kind,e.track,e.clone,e.score,e.stems,e.target,e.detector||r.detector||'heuristic']);
  if(lines.length===1){notice('No tree events to export.');return}download('treecount_tree_events.csv',lines.map(r=>r.map(csv).join(',')).join('\r\n'),'text/csv;charset=utf-8');notice('Individual tree events and correction audit trail exported.')}
function annotate(){
  if(!hasFrame||source==='demo')return;if(running)pause();
  annotationCanvas.width=frame.width;annotationCanvas.height=frame.height;annotation={box:null,image:frame.toDataURL('image/jpeg',.82),width:frame.width,height:frame.height};
  annCtx.drawImage(frame,0,0);$('annotationClone').value=['Clone 3','Clone 7'].includes(session.clone)?session.clone:'Unknown';$('multiStem').checked=false;$('annotationStatus').textContent='Drag to draw a box.';$('annotationDialog').showModal();
}
const point=e=>{const r=annotationCanvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}};
function redrawAnnotation(){annCtx.drawImage(frame,0,0);if(!annotation?.box)return;const b=annotation.box,w=annotationCanvas.width,h=annotationCanvas.height;annCtx.lineWidth=4;annCtx.strokeStyle='#ffcf55';annCtx.fillStyle='rgba(255,207,85,.14)';annCtx.fillRect(b.x*w,b.y*h,b.w*w,b.h*h);annCtx.strokeRect(b.x*w,b.y*h,b.w*w,b.h*h)}
annotationCanvas.addEventListener('pointerdown',e=>{if(!annotation)return;drag=point(e);annotationCanvas.setPointerCapture(e.pointerId)});
annotationCanvas.addEventListener('pointermove',e=>{if(!drag||!annotation)return;let p=point(e);annotation.box={x:Math.min(drag.x,p.x),y:Math.min(drag.y,p.y),w:Math.abs(p.x-drag.x),h:Math.abs(p.y-drag.y)};redrawAnnotation()});
annotationCanvas.addEventListener('pointerup',()=>{drag=null;$('annotationStatus').textContent=annotation?.box?'Check the clone and multi-stem label, then save.':'Draw a box.'});
annotationCanvas.addEventListener('pointercancel',()=>{drag=null});
function saveAnnotation(){
  const b=annotation?.box;if(!b||b.w<.008||b.h<.02){$('annotationStatus').textContent='Draw a larger box around one trunk.';return}
  const crop=document.createElement('canvas'),sw=b.w*frame.width,sh=b.h*frame.height;crop.width=Math.min(360,Math.max(16,Math.round(sw)));crop.height=Math.min(600,Math.max(16,Math.round(sh)));crop.getContext('2d').drawImage(frame,b.x*frame.width,b.y*frame.height,sw,sh,0,0,crop.width,crop.height);
  const record={id:uid(),time:new Date().toISOString(),row:session.row,clone:$('annotationClone').value,multiStem:$('multiStem').checked,imageWidth:annotation.width,imageHeight:annotation.height,bbox:b,frame:annotation.image,crop:crop.toDataURL('image/jpeg',.82)};
  const centre=b.x+b.w/2,near=tracks.filter(t=>Math.abs(t.x-centre)<Math.max(t.w,b.w)*.65).sort((a,b)=>Math.abs(a.x-centre)-Math.abs(b.x-centre))[0];if(near){record.trackId=near.id;labelledTracks.set(near.id,record.clone);const e=session.events.find(e=>e.track===near.id&&e.delta>0);if(e){e.clone=record.clone;if(record.multiStem)e.stems=Math.max(2,e.stems||1)}persist()}
  const next=[...annotations,record];if(!set(KEYS.annotations,next)){$('annotationStatus').textContent='Storage full. Export and clear old examples.';return}annotations=next;$('annotationDialog').close();annotation=null;render();notice('Label saved on this phone. Resume the same pass when ready.');
}
function exportAnnotations(){if(!annotations.length){notice('No training examples yet. Annotate a camera or recorded-video frame.');return}const payload={format:'treecount-yolo-annotations-v1',boxCoordinates:'normalized top-left x,y,width,height',classes:['Unknown','Clone 3','Clone 7'],annotations};download('treecount_training_examples.json',JSON.stringify(payload),'application/json');notice('Exported labelled full frames, boxes, crops and multi-stem flags.')}
function calibrate(){if(!annotations.length){notice('Label at least one example first.');return}const widths=annotations.slice(-20).map(a=>a.bbox.w*100).sort((a,b)=>a-b),m=widths[Math.floor(widths.length/2)];$('minWidth').value=Math.max(1,Math.min(8,Math.round(m*.60*2)/2));$('maxWidth').value=Math.max(4,Math.min(20,Math.ceil(m*1.65)));updateSettings();notice('Trunk-width settings adjusted using recent labelled examples. This does not train or identify clones.')}
function updateSettings(){if(+$('roiBottom').value-+$('roiTop').value<16)$('roiBottom').value=Math.min(98,+$('roiTop').value+16);if(+$('maxWidth').value<=+$('minWidth').value)$('maxWidth').value=+$('minWidth').value+1;
  for(let [a,b] of [['roiTop','topVal'],['roiBottom','bottomVal'],['minWidth','minVal'],['maxWidth','maxVal'],['sensitivity','sensitivityVal'],['gate','gateVal']])$(b).value=$(a).value+'%';if(hasFrame&&!running)draw()}
for(let id of ['rowId','clone','direction'])$(id).addEventListener('change',updateFields);
for(let id of ['roiTop','roiBottom','minWidth','maxWidth','sensitivity','gate','mergeForks'])$(id).addEventListener('input',updateSettings);
$('start').onclick=camera;$('demo').onclick=startDemo;$('file').onchange=e=>openVideo(e.target.files[0]);$('record').onchange=e=>openVideo(e.target.files[0]);$('pause').onclick=pause;$('stop').onclick=saveRow;$('minus').onclick=()=>manual(-1);$('plus').onclick=()=>manual(1);$('newRow').onclick=newRow;$('resetCounter').onclick=resetCounter;
$('annotate').onclick=annotate;$('saveAnnotation').onclick=saveAnnotation;$('exportAnnotations').onclick=exportAnnotations;$('calibrate').onclick=calibrate;$('exportRows').onclick=exportRows;$('exportEvents').onclick=exportEvents;
$('clearAnnotations').onclick=()=>{if(confirm('Delete all stored training examples? Export them first if needed.')){annotations=[];set(KEYS.annotations,annotations);render()}};
restoreUI();updateSettings();initModel();
if(draft?.events?.length)notice('Recovered an unsaved row. Tracking IDs cannot be recovered; save this row and start a new pass to avoid double counting.');
if('serviceWorker' in navigator&&isSecureContext){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>$('offline').textContent='Offline cache ready').catch(()=>$('offline').textContent='Offline cache unavailable');
}else $('offline').textContent='Local page · cache unavailable';
window.addEventListener('pagehide',()=>{if(!session.ended)persist()});
})();


