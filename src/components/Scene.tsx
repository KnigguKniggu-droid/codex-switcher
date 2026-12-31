import { useEffect, useRef } from "react";
import plateUrl from "../assets/scene/deep.webp";
import ringUrl from "../assets/scene/ring.webp";
import maskUrl from "../assets/scene/deep-mask.webp";
import type { UsageTone } from "../lib/usageTone";

const CALM_MS = 1000 / 30;
const MOVING_MS = 1000 / 60;
const WAVE_MS = 460;
const OPEN_MS = 1100;
const EASED = ["level", "day", "none", "wait"] as const;

const VERTEX = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

// The picture of the Tide Ring desktop (~/.claude/mods/aura/wallpaper). Here the ring is the
// meter: it burns only as far round as there is usage left, and its light colors the scene.
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D plateT, ringT, maskT;
uniform vec2 size, was, tint; uniform vec3 cam; uniform float time, scale, top, level, none, day, burst, dpr, front, pan, wait;
uniform vec3 touch; uniform vec4 fly, slab[12]; uniform float heat[12]; uniform int slabs;
out vec4 o;
const float TAU=6.2831853, CY=.415, CUT=.7328, RR=.312;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 at(vec2 p){ return vec2(.5+p.x/3.4, (p.y+.10)/2.60); }
float sea(vec2 p){ return textureLod(maskT,at(p),0.).r; }
// How near a point is: sqrt(3 / metres), rendered from the 3D scene (preview/art/depth.py)
float near(vec2 p){ return textureLod(maskT,at(p),0.).g; }
// Where a point at that distance stood before the camera moved by cam metres
vec2 moved(vec2 eye,float g){ return eye+(cam.xy*1.383-(eye-vec2(0,.72))*cam.z)*g*g/3.; }
// Walks from the nearest layer to the horizon until it meets something, so near stones cover far ones
vec2 seen(vec2 eye){
  if(dot(abs(cam),vec3(1))<1e-4) return eye;
  float g=0.;
  for(int i=0;i<24;i++){ float layer=1.-float(i)/24., d=near(moved(eye,layer)); if(d>=layer-.02){ g=d; break; } }
  float d=near(moved(eye,g)); return moved(eye,abs(d-g)<.07?d:g);
}
vec3 ringAt(vec2 q,float a){ float s=sin(a),c=cos(a); return textureLod(ringT,vec2(c*q.x-s*q.y,s*q.x+c*q.y)+.5,max(0.,log2(1280./scale))*.6).rgb*smoothstep(.5,.46,length(q)); }
// Distance to the lit arc. It runs clockwise from the top, and its round ends are part of the length:
// 65% covers 65% of the ring. The last few percent shrink to an ember.
float arcSd(vec2 q,float level){ float w=.050*clamp(level/.055,.52,1.), a=w/RR, e=max(level*TAU-a,a+.001), f=fract(atan(q.x,-q.y)/TAU+1.)*TAU;
  return (f>a&&f<e?abs(length(q)-RR):min(length(q-RR*vec2(sin(a),-cos(a))),length(q-RR*vec2(sin(e),-cos(e)))))-w; }
vec3 embers(vec2 p){
  vec3 sum=vec3(0);
  for(int i=0;i<3;i++){
    float n=9.+float(i)*6.; vec2 g=p*n; g.y+=time*(.10+float(i)*.05); g.x+=.35*sin(time*.2+g.y*1.3);
    vec2 id=floor(g); float r=h21(id+float(i)*17.);
    vec2 d=fract(g)-vec2(.2+.6*fract(r*71.),.2+.6*fract(r*137.)); float e=length(d)/n*scale;
    sum+=step(.86,r)*exp(-e*e/1.7)*(.45+.55*sin(time*(1.+fract(r*90.))+r*40.));
  }
  return max(sum,0.);
}
// Only the light of the ring changes: violet with little left, pink with almost nothing. The place keeps its colors.
vec3 grade(vec3 c,float low,float gone){
  c=clamp(c,0.,1.); float l=max(max(c.r,c.g),c.b), l3=l*l*l, l5=l3*l*l;
  vec3 violet=vec3(.72*l+.28*l3,.30*l+.62*l3,1.05*pow(l,.9)), pink=vec3(1.06*pow(l,.9),.20*l+.68*l3,.62*l+.32*l3);
  return mix(mix(mix(c,violet,low*.9),pink,gone*.95),dot(c,vec3(.25,.60,.15))*vec3(.80,.92,1.08),none);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y), p=vec2((px.x-size.x*.5-pan)/scale,(px.y-top)/scale), w=vec2(0);
  // The pointer moves the camera through the real scene
  vec2 eye=p; p=seen(p);
  float below=clamp((p.y-CUT)/.3,0.,1.), m=step(CUT-.004,p.y)*sea(p);
  float y=p.y*mix(900.,190.,sqrt(below));
  w.x=m*(.0014+.0095*below)*(sin(y+time*.95)+.6*sin(y*1.73-time*1.45+p.x*9.)+.4*sin(y*.61+time*.6-p.x*23.));
  w.y=m*.0024*below*sin(p.x*70.+time*1.1+y*.2);
  vec2 tp=eye-touch.xy; float tk=length(tp*vec2(1.,2.6)); w+=m*touch.z*.010*exp(-tk*7.)*sin(tk*70.-time*11.)*normalize(tp+1e-4);
  w*=min(1.,sea(p+w)*1.2);
  // Wind in the cloak, strongest at its hem
  w.x+=.0045*smoothstep(.0,.06,p.x)*smoothstep(.13,.09,p.x)*smoothstep(.76,.84,p.y)*smoothstep(.872,.855,p.y)*sin(time*2.3+p.x*60.+p.y*30.);
  vec3 c=textureLod(plateT,at(p+w),max(0.,log2(1200./scale)-.4)).rgb;
  vec2 q=eye-vec2(0,CY); float r=length(q), f=fract(atan(q.x,-q.y)/TAU+1.);
  // A new color runs out from the ring
  float reach=1.-smoothstep(front-.16,front,r), low=mix(was.x,tint.x,reach), gone=mix(was.y,tint.y,reach);
  // Even the last percent is a clean arc with round ends. The number carries the exact value.
  float full=step(.999,level), any=step(.002,level), hw=.050*clamp(level/.055,.52,1.), e=max(level*TAU-hw/RR,hw/RR), px1=1.2/scale;
  float sd=arcSd(q,level), lit=any*max(full,smoothstep(px1,-px1,sd)), soft=any*max(full,exp(-max(sd,0.)/.075));
  float halo=clamp(1.-abs(r-.31)/.34,0.,1.), breath=1.+.05*sin(time*.8), air=smoothstep(CUT+.002,CUT-.004,p.y);
  // The part that is used up is dark stone
  float dead=smoothstep(.058,.046,abs(r-RR))*(1.-lit)*air;
  c*=mix(1.,mix(.62+.30*gone+.12*low,1.55,soft)*breath,halo*mix(smoothstep(CUT+.12,CUT-.06,p.y),step(p.y,CUT),sea(p)));
  c*=1.-dead*vec3(.84,.80,.68);
  // The water mirrors the meter, not a full ring
  vec2 u=vec2(eye.x+w.x*5.,.36-(p.y-CUT)*2.5);
  float shine=any*max(full,exp(-max(arcSd(u,level),0.)/.085));
  c*=mix(1.,mix(.55+.25*gone+.10*low,2.0,shine*smoothstep(1.5,.9,p.y))*(1.+.12*sin(time*2.-p.y*60.)),m);
  // Ring light on the stones
  c*=1.+(1.-m)*smoothstep(CUT,CUT+.1,p.y)*(.10+.75*level)*exp(-max(p.y-CUT,0.)*1.1);
  vec3 g=1.-(1.-ringAt(q,-time*.05))*(1.-ringAt(q,-time*.085+2.1)*.30);
  float gl=max(max(g.r,g.g),g.b), run=pow(.5+.5*cos(f*TAU-time*.7),12.);
  g=pow(clamp(g,0.,1.),vec3(1.25))*1.18*(1.+.25*run);
  float rim=exp(-pow((r-.362)/.0035,2.))+.6*exp(-pow((r-.262)/.0030,2.)), core=exp(-pow((r-RR)/.009,2.));
  vec3 stone=(gl*.10+rim*.34)*vec3(.55,.65,1.);
  g=mix(stone,g+core*(.22+.10*low+.20*gone)*vec3(.9,.95,1.),lit);
  // The hot head shows which end moves
  g+=any*(1.-full)*exp(-pow(length(q-RR*vec2(sin(e),-cos(e)))/.030,2.))*vec3(.34,.38,.45);
  // A small ember still throws light around it
  c+=any*(1.-full)*smoothstep(.10,.02,level)*exp(-max(sd,0.)/.045)*vec3(.42,.46,.62)*air;
  // Reading: one light goes round the dark ring
  g+=wait*exp(-pow((r-RR)/.03,2.))*pow(.5+.5*cos(f*TAU-time*2.2),24.)*vec3(.75,.82,1.)*.8;
  c*=1.-.55*lit*air*smoothstep(.11,.05,abs(r-RR));
  // Nothing left: a violet light walks round the dark ring, and the water and the stones see it pass
  float bare=smoothstep(.02,.0,level)*(1.-none)*(1.-wait);
  if(bare>0.){
    const vec3 HUE=vec3(.60,.44,1.);
    float turn=fract(time/9.), a0=turn*TAU, back=fract(turn-f+1.); vec2 head=RR*vec2(sin(a0),-cos(a0));
    float dot0=length(q-head), band=exp(-pow((r-RR)/.026,2.))+.35*exp(-pow((r-RR)/.045,2.)), tail=exp(-back*3.4)*smoothstep(.9,.55,back);
    tail=max(tail*step(back,.9),exp(-pow((1.-back)*TAU*RR/.030,2.))*step(.9,back));
    g+=bare*(mix(HUE,vec3(.46,.52,1.),back)*band*tail*1.25+vec3(.62,.60,.62)*exp(-pow(dot0/.034,2.))+HUE*rim*(.30+.9*exp(-dot0/.16)));
    c+=bare*air*HUE*(.42*exp(-dot0/.12)+.16*tail*exp(-abs(r-RR)/.07));
    c+=bare*m*HUE*(.75*exp(-length((u-head)*vec2(1.,.55))/.085)+.10*exp(-abs(eye.x)/.22))*smoothstep(1.4,.8,p.y)*(.75+.35*sin(p.y*420.+time*3.));
    c*=1.+bare*.45*(1.-m)*smoothstep(CUT,CUT+.1,p.y)*exp(-length(vec2(eye.x-head.x*1.6,(p.y-CUT)*.7))/.5);
  }
  g+=gone*(1.-lit)*step(.002,level)*rim*vec3(.60,.44,1.)*.35;
  // Now and then a star falls
  float hour=floor(time/23.), age=fract(time/23.)*23.;
  if(age<.9&&time>6.){
    float seed=fract(sin(hour*91.7)*4375.5), way=seed>.5?1.:-1.; vec2 to=normalize(vec2(way,.42)), from=vec2(way*(.36+.12*fract(seed*3.1)),.02+.10*fract(seed*7.3)), z=eye-from-to*age*.62;
    float along=dot(z,-to), off=abs(dot(z,vec2(-to.y,to.x)));
    c+=air*sin(age/.9*3.1416)*vec3(.80,.85,1.)*(exp(-off/.0026)*exp(-max(along,0.)/.12)*smoothstep(-.004,.0,along)*1.7+exp(-dot(z,z)/.00006)*.8)*smoothstep(.37,.39,r)*(1.-smoothstep(.45,.62,eye.y))*step(near(p),.12);
  }
  // Beyond the outer cliffs the air is never quite black
  c=max(c,vec3(.016,.036,.095)*smoothstep(1.10,1.30,abs(p.x))*air);
  c=1.-(1.-clamp(c,0.,1.))*(1.-clamp(g*step(r,.5),0.,1.)*air);
  // A light arrives: the ring flares and a wave runs out over the water
  c+=burst*(exp(-pow((r-RR)/.07,2.))*air*.42+m*exp(-pow((length(vec2(eye.x,(p.y-CUT)*1.8))-(1.-burst)*1.2)/.05,2.))*.32)*vec3(.75,.85,1.);
  c+=embers(eye)*vec3(.6,.62,1.)*.8*clamp(1.2-abs(eye.x),0.,1.)*step(p.y,1.05);
  float own=clamp(any*exp(-pow(max(abs(r-RR)-.05,0.)/.05,2.))*max(lit,exp(-max(sd,0.)/.035))*air+m*shine*smoothstep(1.3,.8,p.y)*.8,0.,1.);
  c=grade(c,low*own,gone*own);
  c=mix(c,1.-pow(1.-clamp(c,0.,1.),vec3(1.12)),day);
  // Words stand on the lower part: light there has a ceiling, however bright the water gets
  float a=max(smoothstep(.90,1.03,eye.y),smoothstep(.76,.88,eye.y)*smoothstep(.10,.30,-eye.x)*.9);
  float lim=max(max(c.r,c.g),c.b); c=mix(c,c*(.30/(.30+lim)),a);
  // Glass: each account stands on a slab that bends and frosts what is behind it
  float slabSd=1e5, hot=0., shade=0.; vec4 b=vec4(0);
  for(int i=0;i<12;i++){
    if(i>=slabs) break;
    vec4 k=slab[i]; vec2 h=(k.zw-k.xy)*.5, d=abs(px-(k.xy+k.zw)*.5)-h+16.*dpr; float s=length(max(d,0.))+min(max(d.x,d.y),0.)-16.*dpr;
    if(s<slabSd){ slabSd=s; b=k; hot=heat[i]; }
  }
  c*=1.-.45*exp(-max(slabSd-1.,0.)/(10.*dpr))*step(0.,slabSd);
  float inside=clamp(.5-slabSd,0.,1.);
  if(slabSd<3.*dpr){
    vec2 s=px-(b.xy+b.zw)*.5, d=abs(s)-(b.zw-b.xy)*.5+16.*dpr;
    vec2 n=d.x>0.&&d.y>0.?normalize(d)*sign(s):d.x>d.y?vec2(sign(s.x),0.):vec2(0.,sign(s.y));
    float lens=pow(smoothstep(-22.*dpr,0.,slabSd),2.), T=clamp((px.y-b.y)/80./dpr,0.,1.);
    vec3 v=vec3(0); vec2 bend=p+w*.5-n*lens*.06;
    for(int k=0;k<10;k++){ float z=float(k)*2.39996, l=sqrt((float(k)+.5)/10.)*.022; v+=textureLod(plateT,at(bend+vec2(cos(z),sin(z))*l),2.6).rgb; }
    v=grade(v*.1*(1.1+.5*level),0.,0.); float vl=max(max(v.r,v.g),v.b);
    vec3 base=mix(vec3(.040,.052,.140),vec3(.055,.062,.080),none);
    v=v*(.24/(.24+vl))*(.80+.25*hot)+base*(.62+.55*hot)+base*1.3*pow(1.-T,3.);
    c=mix(c,v,inside);
    // The edge that faces the ring catches its light
    float edge=clamp(1.4-abs(slabSd+.7*dpr)/dpr,0.,1.), face=max(dot(n,normalize(vec2(0,CY)-eye+vec2(0,1e-4))),0.);
    vec3 glow=mix(vec3(.66,.76,1.),vec3(.8,.88,1.),none);
    c+=glow*edge*(.10+(.24+.50*exp(-abs(eye.x)*1.1))*face*max(.45,level)+.30*hot)+glow*inside*lens*(.035+.07*face);
  }
  // The light of the chosen account flies into the ring
  if(fly.w>0.){
    vec2 z=vec2(0,CY+RR), k=vec2(fly.x*.25,z.y+(fly.y-z.y)*.25); float trail=0.;
    // One unbroken streak: the distance to each piece of its path, thinner and dimmer towards the tail
    vec2 last=vec2(0); vec2 head=vec2(0);
    for(int i=0;i<15;i++){ float t=clamp(fly.z-float(i)*.030,0.,1.); vec2 v=mix(mix(fly.xy,k,t),mix(k,z,t),t);
      if(i>0){ vec2 g=last-v; float h=clamp(dot(eye-v,g)/max(dot(g,g),1e-7),0.,1.), l=length(eye-v-g*h), a=1.-(float(i)-h)/14.;
        trail=max(trail,a*a*(exp(-l*l/(.00012*a+.000002))+.45*exp(-l/(.028*a+.002)))); } else head=v;
      last=v; }
    float d=length(eye-head); trail+=.9*exp(-d*d/.00035)+.35*exp(-d/.06);
    c=1.-(1.-clamp(c,0.,1.))*(1.-clamp(trail*vec3(.62,.74,1.),0.,.95));
  }
  o=vec4(clamp(c,0.,1.)+(h21(px+fract(time)*61.)-.5)/255.,1);
}`;

function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

const MOST_SLABS = 12;
const FLIGHT_MS = 340;

interface SceneProps {
  /** The account in use. When it changes, its light flies from its slab into the ring. */
  active: string | undefined;
  /** Percent left on the limit that stops work first, or `null` when it is not known. */
  left: number | null;
  tone: UsageTone;
  isDay: boolean;
  /** The first reading is still on its way. */
  isWaiting: boolean;
  /** The account whose usage the ring is showing for a moment. Its slab lights up. */
  peek?: string;
}

/** The picture behind the window. */
export function Scene({ active, left, tone, isDay, isWaiting, peek }: SceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const peekRef = useRef(peek);
  peekRef.current = peek;
  const goal = useRef({ level: 0, low: 0, gone: 0, day: 0, none: 0, wait: 0 });
  goal.current = {
    level: left === null ? 0 : left / 100,
    low: tone === "low" ? 1 : 0,
    gone: tone === "out" ? 1 : 0,
    day: isDay ? 1 : 0,
    none: left === null ? 1 : 0,
    wait: isWaiting ? 1 : 0,
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;
    let isGone = false;
    let request = 0;
    let last = 0;
    let clock = 40;
    let now: typeof goal.current | null = null;
    let draw: (() => void) | undefined;
    const slabs = new Float32Array(MOST_SLABS * 4);
    const heat = new Float32Array(MOST_SLABS);
    const places = new Map<string, { x: number; y: number }>();
    const pointer = { x: 0, y: 0 };
    const look = { x: 0, y: 0 };
    let known = activeRef.current;
    let flight: { x: number; y: number; since: number } | undefined;
    let burst = 0;
    // The color before and after the last change, and how far the change has run
    let was = [0, 0];
    let tint: number[] | undefined;
    let waveAt = -WAVE_MS;
    let opened = 0;
    let pan = 0;
    const touch = { x: 0, y: 0, power: 0 };
    const onMove = (event: PointerEvent) => {
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      touch.power = Math.min(1, touch.power + Math.hypot(event.movementX, event.movementY) * 0.012);
    };
    const onLeave = () => { pointer.x = pointer.y = 0; };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    const isStill = window.matchMedia("(prefers-reduced-motion: reduce)");

    const start = async () => {
      const images = await Promise.all([plateUrl, ringUrl, maskUrl].map(loadImage));
      if (isGone) return;
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "link failed");
      gl.useProgram(program);
      gl.bindVertexArray(gl.createVertexArray());
      const at = (name: string) => gl.getUniformLocation(program, name);
      images.forEach((image, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const wrap = unit === 1 ? gl.CLAMP_TO_EDGE : gl.MIRRORED_REPEAT;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(at(["plateT", "ringT", "maskT"][unit]), unit);
      });
      const spots = Object.fromEntries(["size", "top", "time", "scale", "level", "day", "none", "wait", "was", "tint", "front", "pan", "touch", "burst", "dpr", "cam", "fly", "slab", "heat", "slabs"].map((name) => [name, at(name)]));
      draw = () => {
        const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
        const width = Math.round(canvas.clientWidth * ratio);
        const height = Math.round(canvas.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
          gl.viewport(0, 0, width, height);
        }
        // The layout and the picture share one measure, the CSS variable --s
        const scale = parseFloat(getComputedStyle(canvas).marginBottom) * -ratio;
        // The picture scrolls with the page as far down as it was painted
        const scrolled = Math.min(window.scrollY * ratio, Math.max(0, scale * 2.5 + 24 * ratio - height));
        const top = 24 * ratio - scrolled;
        let count = 0;
        places.clear();
        const hasPane = !!document.querySelector("dialog.pane[open]");
        for (const element of document.querySelectorAll<HTMLElement>("[data-glass]")) {
          const box = element.getBoundingClientRect();
          places.set(element.dataset.glass!, {
            x: ((box.left + 46) * ratio - width / 2) / scale,
            y: ((box.top + Math.min(box.height / 2, 46)) * ratio - top) / scale,
          });
          if (hasPane && !element.matches("dialog, .toast")) continue;
          if (element.dataset.moving !== undefined || parseFloat(getComputedStyle(element).opacity) < 0.5) continue;
          if (count === MOST_SLABS || box.bottom < -40 || box.top > canvas.clientHeight + 40 || !box.width) continue;
          slabs.set([box.left * ratio, box.top * ratio, box.right * ratio, box.bottom * ratio], count * 4);
          const goalHeat = !hasPane && (element.dataset.glass === peekRef.current || element.matches(":hover, :focus-within")) ? 1 : 0;
          heat[count] += (goalHeat - heat[count]) * 0.3;
          count++;
        }
        gl.uniform2f(spots.size, width, height);
        gl.uniform1f(spots.scale, scale);
        gl.uniform1f(spots.dpr, ratio);
        gl.uniform1f(spots.top, top);
        gl.uniform1f(spots.time, clock);
        // In metres: the pointer, a slow drift, the way in when the window opens, and a push when a light lands
        const entered = Math.min(1, (last - opened) / OPEN_MS);
        const isStillNow = isStill.matches;
        gl.uniform3f(spots.cam,
          isStillNow ? 0 : look.x * 0.62 + 0.05 * Math.sin(clock * 0.31),
          isStillNow ? 0 : look.y * 0.16 + 0.02 * Math.sin(clock * 0.23),
          isStillNow ? 0 : burst * 0.30 - 2.6 * (1 - entered) ** 4);
        gl.uniform1f(spots.burst, burst);
        gl.uniform4fv(spots.slab, slabs);
        gl.uniform1fv(spots.heat, heat);
        gl.uniform1i(spots.slabs, count);
        const flown = flight ? (last - flight.since) / FLIGHT_MS : 0;
        gl.uniform4f(spots.fly, flight?.x ?? 0, flight?.y ?? 0, flown * flown * (3 - 2 * flown) * 1.35, flight ? 1 : 0);
        for (const name of EASED) gl.uniform1f(spots[name], now![name]);
        gl.uniform2f(spots.was, was[0], was[1]);
        gl.uniform2f(spots.tint, tint![0], tint![1]);
        const run = Math.min(1, (last - waveAt) / WAVE_MS);
        gl.uniform1f(spots.front, run === 1 ? 9 : 0.31 + 2.7 * (1 - (1 - run) ** 4));
        gl.uniform1f(spots.pan, pan * ratio);
        const toX = ((pointer.x + 1) / 2 * width - width / 2) / scale;
        const toY = ((pointer.y + 1) / 2 * height - top) / scale;
        touch.x += (toX - touch.x) * 0.35;
        touch.y += (toY - touch.y) * 0.35;
        gl.uniform3f(spots.touch, touch.x, touch.y, touch.power);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        canvas.dataset.ready = "";
      };
      last = performance.now() - 40;
      request = requestAnimationFrame(tick);
    };

    const tick = (at: number) => {
      request = requestAnimationFrame(tick);
      const target = goal.current;
      const side = document.querySelector<HTMLElement>("dialog.pane[open]");
      const panGoal = side && window.innerWidth >= 860 ? -(side.offsetWidth + 12) / 2 : 0;
      const isMoving = !!flight || burst > 0 || at - waveAt < WAVE_MS || at - opened < OPEN_MS || touch.power > 0.02 || !now
        || Math.abs(target.level - now.level) > 0.0005 || Math.abs(panGoal - pan) > 0.25;
      const step = Math.min(at - last, 100);
      // Rows slide with the screen, and their glass must not lag behind them
      const isSliding = !!flight || at - waveAt < WAVE_MS;
      if (step < (isSliding ? 4 : isMoving ? MOVING_MS : CALM_MS) - 3 || document.hidden) return;
      last = at;
      const still = isStill.matches;
      if (!now) {
        // The window opens: the ring lights up from the top
        now = { ...target, level: still ? target.level : 0 };
        opened = at;
      }
      if (still) Object.assign(now, target);
      if (activeRef.current !== known) {
        const from = known && activeRef.current ? places.get(activeRef.current) : undefined;
        known = activeRef.current;
        flight = from && !still ? { ...from, since: at } : undefined;
      }
      if (flight && at - flight.since > FLIGHT_MS) {
        flight = undefined;
        burst = 1;
      }
      const ease = (time: number) => still ? 1 : 1 - Math.exp(-step / time);
      const wanted = [target.low, target.gone];
      tint ??= wanted;
      // The color waits for the light to land, then runs out from the ring
      if (!flight && wanted.join() !== tint.join()) {
        was = tint;
        tint = wanted;
        waveAt = still ? at - WAVE_MS : at;
      }
      burst = burst < 0.004 ? 0 : burst * Math.exp(-step / 240);
      touch.power = still || touch.power < 0.004 ? 0 : touch.power * Math.exp(-step / 350);
      look.x += (still ? 0 : pointer.x - look.x) * ease(240);
      look.y += (still ? 0 : pointer.y - look.y) * ease(240);
      const panRest = panGoal - pan;
      pan = Math.abs(panRest) < 0.25 ? panGoal : pan + panRest * ease(110);
      canvas.parentElement!.style.setProperty("--pan", `${pan}px`);
      for (const name of EASED) {
        // While the light is on its way, the ring still shows the old account
        const end = name === "level" && flight ? now[name] : target[name];
        const rest = end - now[name];
        now[name] = Math.abs(rest) < 0.0005 ? end : now[name] + rest * ease(name !== "level" ? 190 : flight ? 90 : at - opened < 900 ? 170 : 120);
      }
      if (!still) clock += step / 1000;
      draw?.();
    };

    const onLost = (event: Event) => { event.preventDefault(); cancelAnimationFrame(request); };
    const onBack = () => void start();
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onBack);
    start().catch((error) => console.error("The scene could not start:", error));
    return () => {
      isGone = true;
      cancelAnimationFrame(request);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onBack);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="scene" />;
}
