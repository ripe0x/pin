export const fragment = `
precision highp float;
uniform vec2 res;
uniform float time,seed,fold;
const float TAU=6.283185;
float noise(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
 vec2 uv=(gl_FragCoord.xy-.5*res.xy)/min(res.x,res.y);
 float t=time*.42+seed*2.91;
 vec2 q=rot(.31+seed*.54)*uv;
 q*=1.33;
 vec3 col=vec3(.047,.041,.051);
 for(int k=0;k<4;k++){
  float n=float(k);
  vec2 p=rot(.83*n+.22*sin(t*.29+n))*q;
  float u=p.x*1.8+.22*cos(4.*p.y+t+n);
  float v=p.y-.31*sin(u*2.4+t*.73+n*1.86)-.08*cos(u*4.+t)+(.15-.086*n);
  float w=.086+.15*(.5+.5*cos(2.85*u+t*.42+n*1.76))+.17*fold;
  float z=v/w;
  float edge=abs(z)+.06*pow(abs(u),4.);
  float m=smoothstep(-.009,.009,1.-edge);
  float b=asin(clamp(z,-1.,1.));
  float a=b*14.+u*6.+1.8*sin(u*4.+t)+n;
  float f=.5+.5*sin(a*4.);
  float h=.5+.5*cos(b*1.65+u*2.8+n+t*.49);
  float glint=pow(h,7.);
  vec3 pigment=mix(vec3(.094,.018,.145),vec3(1.,.15,.014),clamp(h*1.5+.05,0.,1.));
  pigment=mix(pigment,vec3(1.,.80,.40),glint*.97);
  pigment=mix(pigment,vec3(.27,.19,1.),pow(.5+.5*cos(u*2.+t*.5+seed+3.*n),4.)*.96);
  float ink=.34+.35*f+.39*smoothstep(.76,.95,f);
  pigment*=ink;
  pigment+=vec3(1.,.88,.8)*(.54*pow(f,7.)*glint+.24*pow(.5+.5*sin(a*1.02),18.));
  col*=1.-.70*exp(-6.*abs(edge-1.));
  col+=vec3(.85,.21,.06)*.08*exp(-4.*abs(edge-1.));
  col=mix(col,pigment,m);
  col+=vec3(1.,.62,.25)*.46*exp(-100.*abs(edge-1.));
 }
 col+=.067*(noise(gl_FragCoord.xy)-.5);
 gl_FragColor=vec4(col,1.);
}
`

// This function also runs in the standalone player. Keep it self-contained.
export function study(canvas: HTMLCanvasElement, source: string) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: true })
  if (!gl) throw Error("WebGL unavailable")
  const program = gl.createProgram()!
  function attach(type: number, src: string) {
    const shader = gl!.createShader(type)!
    gl!.shaderSource(shader, src)
    gl!.compileShader(shader)
    gl!.attachShader(program, shader)
    gl!.deleteShader(shader)
  }
  attach(gl.VERTEX_SHADER, "attribute vec2 pos; void main(){ gl_Position=vec4(pos,0.,1.); }")
  attach(gl.FRAGMENT_SHADER, source)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    throw Error("WebGL program unavailable")
  }
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const pos = gl.getAttribLocation(program, "pos")
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(pos)
  const [res, time, seed, fold] = ["res", "time", "seed", "fold"].map(name => gl.getUniformLocation(program, name))
  return {
    draw(seconds: number, sample: number, width: number) {
      const size = Math.min(1450, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2))) || 1
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = canvas.height = size
        gl.viewport(0, 0, size, size)
      }
      gl.uniform2f(res, size, size)
      gl.uniform1f(time, seconds)
      gl.uniform1f(seed, sample)
      gl.uniform1f(fold, width / 100)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}

export function player(sample: number, width: number) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Chromatic Fold · Sample ${sample}</title>
<style>body{margin:0;background:#111;color:white;display:grid;place-items:center;height:100dvh}canvas{width:100vmin;height:100vmin}</style>
<canvas aria-label="Chromatic Fold. Click or press Space to pause or play."></canvas>
<script>
const canvas=document.querySelector("canvas");
try {
  const view=(${study.toString()})(canvas,${JSON.stringify(fragment)});
  let elapsed=0,last=0,paused=true;
  function paint(){view.draw(elapsed,${sample},${width})}
  function frame(now){
    if(paused)return;
    if(last)elapsed+=(now-last)/1000;
    last=now;paint();requestAnimationFrame(frame)
  }
  function toggle(){paused=!paused;last=0;if(!paused)requestAnimationFrame(frame)}
  canvas.onclick=toggle;
  addEventListener("keydown",e=>{if(e.code==="Space"&&!e.repeat){e.preventDefault();toggle()}});
  addEventListener("resize",paint);paint();
} catch {document.body.textContent="Open this study in a browser with WebGL enabled."}
</script></html>`
}
