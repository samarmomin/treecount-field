/* TreeCount experimental one-class YOLO11n detector. All inference is local.
 * Supports the fixed [1,3,640,640] FP32 input and [1,5,8400] raw export. */
(function(root,factory){const api=factory();if(typeof module!=='undefined')module.exports=api;else root.TreeYolo=api})(globalThis,function(){
  const S=640, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function geometry(w,h){const r=Math.min(S/w,S/h),nw=Math.round(w*r),nh=Math.round(h*r);return {nw,nh,px:Math.floor((S-nw)/2),py:Math.floor((S-nh)/2),sx:nw/w,sy:nh/h}}
  function iou(a,b){let iw=Math.max(0,Math.min(a.r,b.r)-Math.max(a.l,b.l)),ih=Math.max(0,Math.min(a.b,b.b)-Math.max(a.t,b.t));let i=iw*ih;return i/((a.r-a.l)*(a.b-a.t)+(b.r-b.l)*(b.b-b.t)-i||1)}
  function decodeRaw(t,g,w,h,offsetY,fullH,cfg){
    const d=t.data,dims=t.dims;if(dims.length!==3||dims[0]!==1||dims[1]!==5)throw Error('Expected raw one-class YOLO output [1,5,N] (not a COCO or NMS export).');
    const N=dims[2], candidates=[],threshold=cfg.yoloConfidence??.3;
    for(let i=0;i<N;i++){
      const p=d[4*N+i];if(!Number.isFinite(p)||p<threshold||p>1.001)continue;
      const cx=d[i],cy=d[N+i],bw=d[2*N+i],bh=d[3*N+i];if(![cx,cy,bw,bh].every(Number.isFinite)||bw<=0||bh<=0)continue;
      let l=clamp((cx-bw/2-g.px)/g.sx,0,w),r=clamp((cx+bw/2-g.px)/g.sx,0,w),
          top=clamp((cy-bh/2-g.py)/g.sy,0,h),bottom=clamp((cy+bh/2-g.py)/g.sy,0,h);
      if(r-l<2||bottom-top<5)continue;
      let width=(r-l)/w;
      if(cfg.minWidth!=null&&width<cfg.minWidth||cfg.maxWidth!=null&&width>cfg.maxWidth)continue;
      candidates.push({l,r,t:top,b:bottom,score:p});
    }
    const kept=[];candidates.sort((a,b)=>b.score-a.score);
    for(let c of candidates.slice(0,1000)){if(kept.some(k=>iou(k,c)>.45))continue;kept.push(c);if(kept.length>=100)break}
    return kept.map(c=>({x:(c.l+c.r)/(2*w),w:(c.r-c.l)/w,y:(c.t+offsetY)/fullH,h:(c.b-c.t)/fullH,score:c.score,stems:1})).sort((a,b)=>a.x-b.x);
  }
  class Detector{
    constructor(){this.session=null;this.name=null;this.canvas=null;this.loading=false;this.milliseconds=0}
    async load(buffer,name){
      if(!globalThis.ort)throw Error('Local ONNX Runtime not available. Open the HTTPS app while online once.');
      if(this.loading)throw Error('Model is already loading.');
      this.loading=true;
      try{
        ort.env.wasm.numThreads=1;
        ort.env.wasm.wasmPaths=new URL('./',location.href).href;
        const next=await ort.InferenceSession.create(new Uint8Array(buffer),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
        const m=next.inputMetadata?.[0],o=next.outputMetadata?.[0];
        if(next.inputNames.length!==1||next.outputNames.length!==1||m?.shape?.join(',')!=='1,3,640,640'||o?.shape?.length!==3||o?.shape?.[1]!==5||m?.type!=='float32'){
          await next.release();throw Error('Use the exported TreeCount YOLO11n one-class FP32 640 ONNX model.');
        }
        if(this.session)await this.session.release();
        this.session=next;this.name=name;return this;
      }finally{this.loading=false}
    }
    async detect(frame,cfg){
      if(!this.session)throw Error('Load the TreeCount ONNX weights first.');
      const w=frame.width,H=frame.height,y=Math.max(0,Math.floor(H*cfg.roiTop)),h=Math.max(1,Math.min(H-y,Math.round(H*cfg.roiBottom)-y));
      const g=geometry(w,h),c=this.canvas||(this.canvas=document.createElement('canvas'));c.width=S;c.height=S;
      const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='rgb(114,114,114)';ctx.fillRect(0,0,S,S);ctx.drawImage(frame,0,y,w,h,g.px,g.py,g.nw,g.nh);
      const rgba=ctx.getImageData(0,0,S,S).data,t=new Float32Array(3*S*S),n=S*S;
      for(let i=0,j=0;i<n;i++,j+=4){t[i]=rgba[j]/255;t[n+i]=rgba[j+1]/255;t[2*n+i]=rgba[j+2]/255}
      const started=performance.now(),out=await this.session.run({[this.session.inputNames[0]]:new ort.Tensor('float32',t,[1,3,S,S])});
      this.milliseconds=performance.now()-started;
      return decodeRaw(out[this.session.outputNames[0]],g,w,h,y,H,cfg)
    }
  }
  // Private weights selected on the phone are stored in IndexedDB, not uploaded.
  function db(){return new Promise((resolve,reject)=>{const r=indexedDB.open('treecount-models-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('weights');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
  async function storeWeights(name,buffer){const d=await db();try{await new Promise((resolve,reject)=>{const tx=d.transaction('weights','readwrite');tx.objectStore('weights').put({name,buffer},'active');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{d.close()}}
  async function loadWeights(){const d=await db();try{return await new Promise((resolve,reject)=>{const r=d.transaction('weights','readonly').objectStore('weights').get('active');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{d.close()}}
  return {Detector,geometry,decodeRaw,storeWeights,loadWeights};
});

