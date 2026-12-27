/* TreeCount Field: dependency-free experimental vertical-trunk proposals and directional tracking.
   Bounding boxes are normalized, x is the centre; no trained classifier is bundled. */
(function(root,factory){const api=factory();if(typeof module!=='undefined')module.exports=api;else root.TreeVision=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  function detect(image, cfg) {
    const {width:w,height:h,data}=image, top=Math.round(h*cfg.roiTop), bottom=Math.round(h*cfg.roiBottom);
    if(bottom-top<12)return [];
    const Y=new Float32Array(w*h), green=new Float32Array(w*h);
    for(let i=0,p=0;i<Y.length;i++,p+=4){let r=data[p],g=data[p+1],b=data[p+2];Y[i]=.299*r+.587*g+.114*b;green[i]=Math.max(0,g-(r+b)/2)}
    const prefix=new Float32Array((w+1)*h),gp=new Float32Array((w+1)*h);
    for(let y=top;y<bottom;y++){let off=y*(w+1),o=y*w;for(let x=0;x<w;x++){prefix[off+x+1]=prefix[off+x]+Y[o+x];gp[off+x+1]=gp[off+x]+green[o+x]}}
    function avg(arr,y,a,b){a=clamp(Math.round(a),0,w-1);b=clamp(Math.round(b),a+1,w);return(arr[y*(w+1)+b]-arr[y*(w+1)+a])/(b-a)}
    const minW=Math.max(4,Math.round(w*cfg.minWidth)),maxW=Math.max(minW+1,Math.round(w*cfg.maxWidth));
    const threshold=26-15*cfg.sensitivity, samples=13, cand=[];
    const widths=[];for(let z=minW;z<=maxW;z=Math.max(z+2,Math.round(z*1.22)))widths.push(z);
    for(let x=3;x<w-3;x+=2){
      let best=null;
      for(let bw of widths){
        const half=bw/2, side=Math.max(3,bw*.38);if(x-half-side<0||x+half+side>=w)continue;
        let support=0,score=0,lower=0,lowerN=0;
        for(let j=0;j<samples;j++){
          let y=Math.round(top+(j+.5)*(bottom-top)/samples), weight=j>=7?1.4:1;
          let s=0;
          // Allow a small lean or bark-edge jitter without accepting arbitrary slopes.
          for(let dx of [0,-Math.max(1,bw*.12),Math.max(1,bw*.12)]){
            let cx=x+dx,l=avg(prefix,y,cx-half-side,cx-half),m=avg(prefix,y,cx-half,cx+half),r=avg(prefix,y,cx+half,cx+half+side);
            let a=m-l,b=m-r,contrast=Math.min(Math.abs(a),Math.abs(b)),color=avg(gp,y,cx-half,cx+half);
            // A highly green centre is normally vegetation or a gap between
            // trunks, not a neutral bark column. More sensitive settings
            // tolerate somewhat greener/moist bark.
            if(a*b<=0||color>18+cfg.sensitivity*8)continue;
            let v=contrast- Math.max(0,color-10)*.8;
            if(v>s)s=v;
          }
          if(s>=threshold){support+=weight;score+=Math.min(55,s)*weight;if(j>=7)lower++}
          if(j>=7)lowerN++;
        }
        const sup=support/(7+6*1.4),lo=lower/lowerN,quality=.58*sup+.28*lo+.14*(score/(55*(7+6*1.4)));
        if(sup>=(.70-.20*cfg.sensitivity)&&lo>=.50&&quality>.43&&(!best||quality>best.score))best={x:x/w,w:bw/w,y:top/h,h:(bottom-top)/h,score:quality,stems:1};
      }
      if(best)cand.push(best);
    }
    cand.sort((a,b)=>b.score-a.score);
    let out=[];
    for(let c of cand){if(out.some(a=>Math.abs(a.x-c.x)<Math.max(a.w,c.w)*.60))continue;out.push(c);if(out.length>=25)break}
    out.sort((a,b)=>a.x-b.x);
    if(cfg.mergeForks){
      // Conservative shared-base check: both candidate stems must be connected by a
      // single coherent lower trunk region, not merely overlap visually.
      let merged=[];
      for(let i=0;i<out.length;i++){
        let a=out[i],b=out[i+1];
        if(b&&b.x-a.x<(a.w+b.w)*.95&&b.x-a.x>(a.w+b.w)*.42){
          let left=(a.x-a.w/2)*w,right=(b.x+b.w/2)*w,mid=(a.x+b.x)*w/2,span=right-left,combined=0,seen=0;
          if(span<=maxW*1.65&&left-span*.25>=0&&right+span*.25<w){
            for(let j=0;j<5;j++){
              let y=Math.floor(bottom-1-(bottom-top)*(.03+j*.045)),l=avg(prefix,y,left-span*.25,left),r=avg(prefix,y,right,right+span*.25),
              ca=avg(prefix,y,(a.x-a.w*.30)*w,(a.x+a.w*.30)*w),cb=avg(prefix,y,(b.x-b.w*.30)*w,(b.x+b.w*.30)*w),
              bridge=avg(prefix,y,mid-span*.085,mid+span*.085),mean=(ca+cb)/2,edge=Math.min(Math.abs(mean-l),Math.abs(mean-r));
              if(edge>=threshold&&(mean-l)*(mean-r)>0&&Math.abs(bridge-mean)<Math.max(8,edge*.35)&&Math.abs(ca-cb)<Math.max(12,edge*.55))combined++;
              seen++;
            }
          }
          if(seen&&combined>=4){merged.push({x:(left+right)/(2*w),w:span/w,y:a.y,h:a.h,score:Math.max(a.score,b.score),stems:2});i++;continue}
        }
        merged.push(a);
      }
      out=merged;
    }
    return out;
  }
  class Tracker{
    constructor(cfg){this.cfg=cfg;this.tracks=[];this.next=1;this.frame=0;this.lastMotion=0;this.reverse=false}
    update(dets,t){
      this.frame++;let matches=[],used=new Set(),matched=new Set(),events=[],motions=[],g=this.cfg.gate,dir=this.cfg.direction==='rl'?-1:1,hyst=.035;
      for(let a of this.tracks){
        let dt=clamp(t-a.last,0,1.5),pred=clamp(a.x+a.v*dt,-.15,1.15);
        for(let i=0;i<dets.length;i++){
          let b=dets[i],dd=Math.abs(pred-b.x),wd=Math.abs(a.w-b.w);
          if(dd<Math.max(.045,Math.min(.15,a.w*1.2+Math.abs(a.v)*dt+.02))&&wd<Math.max(.065,a.w*.85))matches.push({a,i,score:dd+wd*.22});
        }
      }
      matches.sort((a,b)=>a.score-b.score);
      for(let m of matches){
        if(used.has(m.i)||matched.has(m.a.id))continue;
        const a=m.a,b=dets[m.i],dt=Math.max(.035,t-a.last),dx=b.x-a.x;
        if(dt<.8&&Math.abs(dx)>.003)motions.push(dx/dt);
        a.v=.45*a.v+.55*clamp(dx/dt,-1,1);a.x=b.x;a.w=.38*a.w+.62*b.w;a.y=b.y;a.h=b.h;a.score=b.score;a.stems=Math.max(a.stems,b.stems||1);
        a.last=t;a.hits++;a.misses=0;
        if(dir*(a.x-g)<-hyst)a.armed=true;
        if(a.armed&&!a.counted&&a.hits>=3&&dir*(a.x-g)>hyst&&dir*a.v>.008){
          a.counted=true;events.push({trackId:a.id,x:a.x,confidence:a.score,stems:a.stems,time:t,kind:'auto'});
        }
        used.add(m.i);matched.add(a.id);
      }
      for(let a of this.tracks)if(!matched.has(a.id))a.misses++;
      for(let i=0;i<dets.length;i++)if(!used.has(i)){
        let b=dets[i];this.tracks.push({...b,id:this.next++,hits:1,misses:0,v:0,last:t,armed:dir*(b.x-g)<-hyst,counted:false});
      }
      this.tracks=this.tracks.filter(a=>t-a.last<1.7);
      if(motions.length){motions.sort((a,b)=>a-b);this.lastMotion=.65*this.lastMotion+.35*motions[Math.floor(motions.length/2)];this.reverse=dir*this.lastMotion<-.055}
      else{this.lastMotion*=.8;this.reverse=dir*this.lastMotion<-.055}
      return {tracks:this.tracks.filter(a=>a.misses===0),events,reverse:this.reverse}
    }
  }
  return {detect,Tracker};
});
