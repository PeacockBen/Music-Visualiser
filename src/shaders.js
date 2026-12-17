// GLSL for Feed Dream. Everything runs on the GPU, every frame.

const NOISE = /* glsl */ `
// 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT licence)
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
uniform int uFlowOct;
float fbm(vec3 p){
  float s=0.0, a=0.6;
  for(int i=0;i<6;i++){
    if(i>=uFlowOct) break;
    s+=a*snoise(p);
    p=p*2.03+vec3(11.3,4.1,2.7);
    a*=0.5;
  }
  return s;
}
`;

// Shared "living image" displacement: breathing + flowing warp + camera drift.
const COMMON = /* glsl */ `
uniform float uTime;
uniform float uAspect;
uniform vec3  uCam;        // zoom factor, pan x, pan y
float lum(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}
vec3 img(sampler2D t, vec2 uv){return texture(t, vec2(uv.x,1.0-uv.y)).rgb;}
vec3 imgLod(sampler2D t, vec2 uv, float l){return textureLod(t, vec2(uv.x,1.0-uv.y), l).rgb;}
vec2 fgUv(vec2 q, vec2 h){return q/(2.0*h)+0.5;}
`;

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main(){
  vec2 p=vec2(gl_VertexID==1?3.0:-1.0, gl_VertexID==2?3.0:-1.0);
  vUv=p*0.5+0.5;
  gl_Position=vec4(p,0.0,1.0);
}`;

// ---------------------------------------------------------------------------
// FIELD pass. Runs at low resolution (about 400px wide): all the expensive noise
// and image analysis happens here. Output: where each screen point should
// sample image A and image B, plus two slow noise fields.
// ---------------------------------------------------------------------------
export const FIELD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oDisp;
layout(location=1) out vec4 oAux;
${NOISE}
${COMMON}
uniform float uBoost;      // 1 at rest, swells during a change
uniform vec2  uBreath;     // depth, period (s)
uniform vec4  uFlow;       // strength, scale (peaks), speed, swirl
uniform float uAnchor;
uniform vec3  uCrawl;      // strength, speed, swell
uniform sampler2D uTexA, uTexB;
uniform vec2 uHalfA, uHalfB;
uniform float uHasB, uM, uBell;
uniform int uStyle;        // 1 shape morph, 2 liquid morph, 3 breathing morph
uniform float uShape, uMorphWarp;
uniform vec3 uFx;          // ripples, vortex, heat haze (0 = off)
uniform float uFxSpeed;
uniform vec2 uEnc;

vec2 field(vec2 q, float scale, float speed, float swirl){
  vec3 p=vec3(q*scale, uTime*speed);
  vec2 w=vec2(fbm(p+vec3(1.7,9.2,0.0)), fbm(p+vec3(8.3,2.8,0.0)));
  p.xy+=w*swirl;
  return vec2(fbm(p+vec3(5.1,1.3,3.0)), fbm(p+vec3(2.2,7.7,1.0)));
}

float lumField(vec2 q){
  float la=lum(imgLod(uTexA, fgUv(q,uHalfA), 3.5));
  if(uHasB>0.5){
    float lb=lum(imgLod(uTexB, fgUv(q,uHalfB), 3.5));
    la=mix(la,lb,uM);
  }
  return la;
}

// Difference between the two images' heavily blurred brightness: the "shape pull".
float diffField(vec2 q){
  return lum(imgLod(uTexB, fgUv(q,uHalfB), 5.5))-lum(imgLod(uTexA, fgUv(q,uHalfA), 5.5));
}

void main(){
  vec2 q0=(vUv-0.5)*vec2(uAspect,1.0);
  vec2 qd=q0*uCam.x+uCam.yz;

  // Idle life: breathing + flowing warp
  vec2 d=vec2(0.0);
  float breath=uBreath.x*0.05*sin(uTime*6.28318/uBreath.y);
  d+=-qd*breath*exp(-dot(qd,qd)*2.5)*mix(1.0,uBoost,0.4);
  if(uFlow.x>0.0) d+=field(qd,uFlow.y,uFlow.z*0.16,uFlow.w)*uFlow.x*0.06*uBoost;

  // Texture crawl along the image's own edges
  if(uCrawl.x>0.0 || uCrawl.z>0.0){
    float e=0.006;
    float l0=lumField(qd);
    vec2 g=vec2(lumField(qd+vec2(e,0.0))-lumField(qd-vec2(e,0.0)),
                lumField(qd+vec2(0.0,e))-lumField(qd-vec2(0.0,e)))/(2.0*e);
    vec2 gn=g/(0.6+length(g));
    vec2 tang=vec2(-gn.y,gn.x);
    float ph=uTime*uCrawl.y*1.4+l0*16.0+snoise(vec3(qd*3.0,uTime*0.04))*2.5;
    d+=tang*sin(ph)*uCrawl.x*0.014*uBoost;
    d+=gn*l0*uCrawl.z*0.014*sin(uTime*0.6)*uBoost;
    d*=mix(1.0,1.0-0.5*min(length(gn),1.0),uAnchor);
  }
  float maxD=mix(0.16,0.012,uAnchor);
  d=d/(1.0+length(d)/maxD);

  // Experimental idle layers (added after Keep shape so they keep their own strength).
  float tf=uTime*uFxSpeed;
  if(uFx.x>0.0){
    // Ripples: rings spreading from three slowly wandering points.
    for(int i=0;i<3;i++){
      float fi=float(i);
      vec2 c=vec2(sin(uTime*0.031+fi*2.1)*0.42*uAspect, cos(uTime*0.027+fi*1.3)*0.34);
      vec2 p=qd-c;
      float r=length(p)+1e-4;
      float wave=sin(r*30.0-tf*1.6+fi*2.0)*exp(-r*2.2);
      d+=(p/r)*wave*0.007*uFx.x;
    }
  }
  if(uFx.y>0.0){
    // Vortex: a wandering whirlpool twisting back and forth.
    vec2 c=vec2(sin(uTime*0.023)*0.3*uAspect, cos(uTime*0.019)*0.22);
    vec2 p=qd-c;
    float ang=uFx.y*0.8*exp(-dot(p,p)*4.0)*sin(tf*0.12);
    vec2 pr=mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*p;
    d+=pr-p;
  }
  if(uFx.z>0.0){
    // Heat haze: fine shimmer rising upward.
    float n=snoise(vec3(qd*vec2(7.0,4.0)-vec2(0.0,tf*0.5),tf*0.15));
    d+=vec2(sin(qd.y*55.0+tf*2.2+n*2.5)*0.0028, n*0.0032)*uFx.z;
  }

  vec2 dA=d, dB=d;
  if(uHasB>0.5){
    // Big, slow transition warp that peaks in the middle of the change.
    float warpAmt=uMorphWarp*uBell*(uStyle==2?1.7:1.0);
    vec2 tw=field(qd*0.8+vec2(7.0,3.0),1.4,0.05,uStyle==2?1.8:1.0)*0.075*warpAmt;
    dA+=tw; dB+=tw;

    // Shape pull: image A's shapes slide toward where image B's shapes are,
    // and B's shapes start displaced and settle into place.
    float e=0.035;
    vec2 g=vec2(diffField(qd+vec2(e,0.0))-diffField(qd-vec2(e,0.0)),
                diffField(qd+vec2(0.0,e))-diffField(qd-vec2(0.0,e)))/(2.0*e);
    vec2 v=g/(0.8+length(g))*uShape*0.07*(uStyle==2?0.5:1.0);
    dA+=-v*uM;
    dB+=v*(1.0-uM);

    if(uStyle==3){
      // Breathing morph: everything flows outward, the old image swelling away
      // while the new one grows in from the centre.
      dA+=-qd*0.22*uM;
      dB+=qd*0.28*(1.0-uM);
    }
  }
  oDisp=vec4(dA,dB)*uEnc.x+uEnc.y;
  float nz=snoise(vec3(qd*1.1,uTime*0.02))*0.5+0.5;
  float dn=snoise(vec3(qd*1.2+4.0,uTime*0.02))*0.5+0.5;
  oAux=vec4(nz,dn,0.0,1.0);
}`;

// ---------------------------------------------------------------------------
// SCENE pass. Full resolution but cheap: a handful of texture reads.
// ---------------------------------------------------------------------------
export const SCENE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${COMMON}
uniform sampler2D uField, uAux, uTexA, uTexB, uBgA, uBgB;
uniform vec2 uEnc;
uniform vec2 uHalfA, uHalfB;
uniform float uAspA, uAspB;
uniform float uHasB, uM;
uniform float uFeather, uBgDim, uSpread, uHarm;
uniform int uBgMode;
uniform float uFringe;          // 0 glow, 1 mirror, 2 kaleidoscope, 3 smear, 4 echo tunnel, 5 liquid colour
uniform vec3 uMeanA, uStdA, uMeanB, uStdB;

float fgMask(vec2 q, vec2 h){
  float fw=uFeather*0.12+0.002;
  float r=fw*0.6;
  vec2 dd=abs(q)-(h-r);
  float sd=length(max(dd,0.0))+min(max(dd.x,dd.y),0.0)-r;
  return smoothstep(0.0,fw,-sd);
}
vec3 bgSample(sampler2D t, float asp, vec2 q){
  float s=max(uAspect/asp,1.0)*0.5;
  vec2 h=vec2(asp*s,s)*1.12;
  return img(t, q/(2.0*h)+0.5)*uBgDim*1.6;
}
// Colour fringing: R and B sampled a little apart along the local movement.
vec3 fgSample(sampler2D t, vec2 q, vec2 h, vec2 dsp){
  if(uFringe<=0.0) return img(t,fgUv(q,h));
  vec2 o=(dsp*0.9+q*0.004)*uFringe;
  return vec3(img(t,fgUv(q+o,h)).r, img(t,fgUv(q,h)).g, img(t,fgUv(q-o,h)).b);
}
vec2 mirrorUv(vec2 uv){ return 1.0-abs(mod(uv,2.0)-1.0); }
float outside(vec2 uv){ vec2 o=max(-uv,uv-1.0); return max(max(o.x,o.y),0.0); }

// What fills the screen around the image. dsp is the warp at this point, so the
// surroundings move with the same currents as the picture. o = how far outside
// the image we are (in image widths/heights), so every mode starts out
// identical to the image at its edge and only drifts away from it gradually.
vec3 background(sampler2D fg, sampler2D bg, float asp, vec2 h, vec2 q, vec2 dsp){
  float lift=uBgDim*1.6;
  if(uBgMode==1){
    // Mirror: the image continues as blurred reflections of itself.
    vec2 uv=fgUv(q+dsp*2.0,h);
    float o=outside(uv);
    return imgLod(fg,mirrorUv(uv),1.0+o*5.0)*lift*(1.0-0.3*min(o,1.0));
  }
  if(uBgMode==2){
    // Dream extension: fake "outpainting".
    // Colour: the edge colours diffuse outward (very blurred, clamped to the edge).
    // Texture: fine detail borrowed from a mirrored copy, fading with distance.
    vec2 uv=fgUv(q+dsp*(1.5+2.0*outside(fgUv(q,h))),h);
    float o=outside(uv);
    float L=1.5+o*7.0;
    vec3 base=imgLod(fg,clamp(uv,0.0,1.0),L);
    vec2 m=mirrorUv(uv);
    vec3 detail=imgLod(fg,m,0.8+o*2.0)-imgLod(fg,m,3.0+o*2.5);
    vec3 c=base+detail*(1.1-min(o,1.0))*1.2;
    return max(c,0.0)*mix(1.0,lift,smoothstep(0.0,0.9,o));
  }
  if(uBgMode==3){
    // Melt: the picture oozes outward. Points further out sample closer to the
    // edge (so the edge stretches) through a warp that grows with distance.
    vec2 uv0=fgUv(q,h);
    float o0=outside(uv0);
    vec2 uv=fgUv(q+dsp*(2.0+o0*9.0),h);
    vec2 c=clamp(uv,0.0,1.0);
    vec2 inward=(c-uv);                        // points from outside back to the edge
    vec2 s=c-inward*0.35+vec2(dsp.y,-dsp.x)*o0*4.0;
    float o=outside(uv);
    return imgLod(fg,mirrorUv(s),0.8+o*4.0)*mix(1.0,lift,smoothstep(0.0,1.2,o));
  }
  if(uBgMode==4){
    // Radiance: soft rays of the image's own light shining outward from it.
    vec3 acc=vec3(0.0);
    float wsum=0.0;
    vec2 p=q+dsp*1.5;
    for(int i=0;i<14;i++){
      float t=float(i)/13.0;
      vec2 sp=p*(1.0-t*0.75);
      vec2 uv=fgUv(sp,h);
      float inside=1.0-step(0.0001,outside(uv));
      float w=1.0-t*0.5;
      acc+=imgLod(fg,clamp(uv,0.0,1.0),2.5)*inside*w;
      wsum+=w;
    }
    vec3 rays=acc/wsum;
    vec3 base=bgSample(bg,asp,q+dsp*1.6)*0.45;
    return base+rays*lift*1.25;
  }
  // Soft glow (and the base the Aura grows over)
  return bgSample(bg,asp,q+dsp*1.6)*(uBgMode==5?0.55:1.0);
}

// Image edge: a soft rounded edge, made slightly irregular and alive by slow noise
// so it never reads as a rectangle.
float edgeMask(vec2 q, vec2 h, float nz){
  float fw=uFeather*0.12+0.002;
  float r=fw*0.6;
  vec2 dd=abs(q)-(h-r);
  float sd=length(max(dd,0.0))+min(max(dd.x,dd.y),0.0)-r;
  sd+=(nz-0.5)*fw*1.4;
  return smoothstep(0.0,fw,-sd);
}

vec3 reinhard(vec3 c, vec3 m0, vec3 s0, vec3 m1, vec3 s1){
  return clamp((c-m0)/max(s0,vec3(0.03))*s1+m1, 0.0, 1.0);
}
void main(){
  vec2 q0=(vUv-0.5)*vec2(uAspect,1.0);
  vec2 qd=q0*uCam.x+uCam.yz;
  vec4 f=(texture(uField,vUv)-uEnc.y)/uEnc.x;

  vec2 qa=qd+f.xy;
  vec4 aux=texture(uAux,vUv);
  float mA=edgeMask(qa,uHalfA,aux.g);
  vec3 layerA=mix(background(uTexA,uBgA,uAspA,uHalfA,qd,f.xy), fgSample(uTexA,qa,uHalfA,f.xy), mA);
  if(uHasB<0.5){ outColor=vec4(layerA,mA); return; }

  vec2 qb=qd+f.zw;
  float mB=edgeMask(qb,uHalfB,aux.g);
  vec3 layerB=mix(background(uTexB,uBgB,uAspB,uHalfB,qd,f.zw), fgSample(uTexB,qb,uHalfB,f.zw), mB);

  // Colour matching: the old image drifts toward the new palette and the new
  // image arrives wearing the old palette, so the blend never looks like a double exposure.
  float m=uM;
  vec3 a=mix(layerA, reinhard(layerA,uMeanA,uStdA,uMeanB,uStdB), smoothstep(0.05,0.65,m)*uHarm);
  vec3 b=mix(reinhard(layerB,uMeanB,uStdB,uMeanA,uStdA), layerB, mix(1.0,smoothstep(0.35,0.95,m),uHarm));

  // Gentle, uneven blend: some areas arrive a little earlier than others.
  float mm=clamp(m+(aux.r-0.5)*uSpread*4.0*m*(1.0-m),0.0,1.0);
  float w=smoothstep(0.12,0.88,mm);
  outColor=vec4(mix(a,b,w),mix(mA,mB,w));
}`;

// Echo / trails: blend this frame with a slightly zoomed, rotated copy of the last one.
export const FEEDBACK_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene, uPrev, uField;
uniform float uFb, uAspect, uAura, uDt;
uniform vec2 uFbXf; // trails: zoom, twist
uniform vec2 uEnc;
vec2 rot(vec2 p, float a){ return mat2(cos(a),-sin(a),sin(a),cos(a))*p; }
void main(){
  vec4 sc=texture(uScene,vUv);
  vec3 c=sc.rgb;
  if(uAura>0.5){
    // Aura: last frame, pushed slightly outward and stirred by the warp field,
    // so the image's edges keep streaming away from it and slowly fade.
    vec2 p=(vUv-0.5)*vec2(uAspect,1.0);
    vec2 dsp=((texture(uField,vUv)-uEnc.y)/uEnc.x).xy;
    p=rot(p,0.03*uDt)/(1.0+0.08*uDt);
    p-=dsp*0.9*uDt;
    vec3 prev=texture(uPrev,p/vec2(uAspect,1.0)+0.5).rgb;
    float keep=pow(0.55,uDt);          // fades to about half in a second
    vec3 outside=mix(c,prev,keep);
    c=mix(outside,c,sc.a);
  } else if(uFb>0.001){
    vec2 p=(vUv-0.5)*vec2(uAspect,1.0);
    p=rot(p,uFbXf.y*0.003)/(1.0+uFbXf.x*0.004);
    c=mix(c,texture(uPrev,p/vec2(uAspect,1.0)+0.5).rgb,uFb);
  }
  outColor=vec4(c,1.0);
}`;

// Final look: colour drift, saturation, glow, grain, vignette.
export const GRADE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc, uAux, uGlowTex;
uniform float uTime, uSat, uGlow, uGrain, uVig;
uniform vec3 uDrift; // amount, speed, bands
uniform vec2 uPulse; // amount, speed
uniform vec4 uNight; // on, brightness, sleep fade (1 = normal, 0 = black)
vec3 rgb2hsv(vec3 c){
  vec4 K=vec4(0.0,-1.0/3.0,2.0/3.0,-1.0);
  vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
  vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));
  float d=q.x-min(q.w,q.y);
  float e=1.0e-10;
  return vec3(abs(q.z+(q.w-q.y)/(6.0*d+e)),d/(q.x+e),q.x);
}
vec3 hsv2rgb(vec3 c){
  vec3 p=abs(fract(c.xxx+vec3(0.0,2.0/3.0,1.0/3.0))*6.0-3.0);
  return c.z*mix(vec3(1.0),clamp(p-1.0,0.0,1.0),c.y);
}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec3 col=texture(uSrc,vUv).rgb;
  if(uGlow>0.0){
    vec3 b=textureLod(uGlowTex,vUv,1.5).rgb*0.5+textureLod(uGlowTex,vUv,3.5).rgb*0.5;
    col+=uGlow*0.9*b*b*b;
  }
  vec3 hsv=rgb2hsv(clamp(col,0.0,1.0));
  if(uDrift.x>0.0){
    float l=dot(col,vec3(0.2126,0.7152,0.0722));
    float ph=uTime*uDrift.y*0.3+l*uDrift.z*6.28318+(texture(uAux,vUv).g*2.0-1.0)*1.5;
    hsv.x=fract(hsv.x+uDrift.x*0.22*sin(ph));
  }
  if(uPulse.x>0.0){
    float l=dot(col,vec3(0.2126,0.7152,0.0722));
    float ph=uTime*uPulse.y*0.6-l*8.0+(texture(uAux,vUv).r-0.5)*3.0;
    hsv.z*=1.0+uPulse.x*0.16*sin(ph);
  }
  hsv.y=clamp(hsv.y*uSat,0.0,1.0);
  col=hsv2rgb(hsv);
  float r=length(vUv-0.5)*1.45;
  col*=1.0-uVig*smoothstep(0.35,1.05,r);
  col+=(hash(gl_FragCoord.xy+fract(uTime*7.13)*391.0)-0.5)*uGrain*0.08;
  if(uNight.x>0.5){
    // Night mode: soften highlights, remove most blue light, then dim a lot.
    col=clamp(col,0.0,1.0);
    col*=1.0-0.4*col;
    col*=vec3(1.0,0.78,0.52);
    col*=uNight.y*1.6;
    col*=1.0-0.5*smoothstep(0.3,1.0,length(vUv-0.5)*1.45);
  }
  col*=uNight.z;
  outColor=vec4(col,1.0);
}`;
