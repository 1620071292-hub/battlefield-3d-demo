(function(root){
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function multiply(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o;}
function normalize(v){const l=Math.hypot(...v)||1;return v.map(n=>n/l);}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function view(eye,target){const z=normalize(eye.map((x,i)=>x-target[i])),x=normalize(cross([0,0,1],z)),y=cross(z,x);return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-x.reduce((s,v,i)=>s+v*eye[i],0),-y.reduce((s,v,i)=>s+v*eye[i],0),-z.reduce((s,v,i)=>s+v*eye[i],0),1]);}
function perspective(aspect){const f=1/Math.tan(.475),near=.2,far=750;return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0]);}
function ortho(){const l=-165,r=165,b=-170,t=170,n=1,f=650;return new Float32Array([2/(r-l),0,0,0,0,2/(t-b),0,0,0,0,-2/(f-n),0,-(r+l)/(r-l),-(t+b)/(t-b),-(f+n)/(f-n),1]);}
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;layout(location=1) in vec4 aNormal;layout(location=2) in vec4 aColor;
uniform mat4 uCamera,uLight;out vec3 vWorld,vNormal;out vec4 vColor,vLight;out float vCategory;
void main(){gl_Position=uCamera*vec4(aPosition,1.);vWorld=aPosition;vNormal=aNormal.xyz;vCategory=aNormal.w;vColor=aColor;vLight=uLight*vec4(aPosition,1.);}`;
const atmosphere=`vec3 atmosphere(float e){return mix(vec3(.463,.800,1.),vec3(.302,.537,.839),smoothstep(0.,.12,max(0.,e)));}`;
const fragment=`#version 300 es
precision highp float;precision highp sampler2DShadow;
in vec3 vWorld,vNormal;in vec4 vColor,vLight;in float vCategory;uniform vec3 uEye;uniform sampler2DShadow uShadow;out vec4 outColor;
${atmosphere}
void main(){vec3 n=normalize(vNormal);float ndl=max(dot(n,normalize(vec3(-.55,-.32,.78))),0.);vec3 lp=vLight.xyz/vLight.w*.5+.5;float bias=.00056+.002*(1.-ndl),shadow=0.;
for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)shadow+=texture(uShadow,vec3(lp.xy+vec2(x,y)/1024.,lp.z-bias));shadow/=9.;if(any(lessThan(lp.xy,vec2(0.)))||any(greaterThan(lp.xy,vec2(1.))))shadow=1.;
float ao=mix(.80,1.,smoothstep(0.,2.6,vWorld.z));vec3 hemi=mix(vec3(.27,.33,.42),vec3(.58,.68,.79),n.z*.5+.5);vec3 col=vColor.rgb*(hemi+vec3(.65,.66,.65)*ndl*shadow)*ao;col=mix(col,vColor.rgb*1.2,vColor.a*.78);
float dist=distance(uEye,vWorld),fog=1.-exp(-pow(max(0.,dist-45.)/200.,2.));col=pow(max(col,vec3(0.)),vec3(.4545));float limit=vCategory>.4?mix(.99,.86,smoothstep(0.,5.,vWorld.z)):1.;col=mix(col,atmosphere((vWorld.z-uEye.z)/max(dist,1.)),clamp(fog,0.,limit));outColor=vec4(col,1.);}`;
const skyVertex=`#version 300 es
precision highp float;out vec2 vNdc;void main(){vec2 p=gl_VertexID==0?vec2(-1.,-1.):gl_VertexID==1?vec2(3.,-1.):vec2(-1.,3.);vNdc=p;gl_Position=vec4(p,1.,1.);}`;
const skyFragment=`#version 300 es
precision highp float;in vec2 vNdc;uniform vec2 uView;out vec4 outColor;${atmosphere}
void main(){vec3 ray=normalize(vec3(vNdc.x*tan(.475)*uView.x,1.,vNdc.y*tan(.475)));float e=ray.z*cos(uView.y)-ray.y*sin(uView.y);outColor=vec4(atmosphere(e),1.);}`;
const shadowVertex=`#version 300 es
precision highp float;layout(location=0) in vec3 aPosition;uniform mat4 uLight;void main(){gl_Position=uLight*vec4(aPosition,1.);}`;
const shadowFragment=`#version 300 es
precision highp float;void main(){}`;

class Scene {
 constructor(canvas,mesh,onError){
  this.canvas=canvas;this.gl=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:false});if(!this.gl)throw Error('请使用支持 WebGL2 的 Chrome 或 Edge。');
  this.current={x:0,y:6,z:0,distance:145,yaw:-.08,pitch:.34};this.goal={...this.current};this.points=new Map();this.orbit=false;this.suspended=true;this.frames=0;this.raf=0;this.presetNumber=0;this.width=1;this.height=1;this.last=0;this.onError=onError;
  const header=new DataView(mesh);if(header.getUint32(0,true)!==0x31435342)throw Error('场景数据格式不正确');this.vertexCount=header.getUint32(4,true);this.count=header.getUint32(8,true);this.mesh=mesh;
  this.light=multiply(ortho(),view([-165,-74,234],[0,22,0]));this.init();this.listen();
 }
 program(vs,fs){const gl=this.gl;function compile(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}const v=compile(gl.VERTEX_SHADER,vs),f=compile(gl.FRAGMENT_SHADER,fs),p=gl.createProgram();gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
 init(){const gl=this.gl;this.main=this.program(vertex,fragment);this.sky=this.program(skyVertex,skyFragment);this.shadowProgram=this.program(shadowVertex,shadowFragment);this.locations={};for(const [name,p,uniforms] of [['main',this.main,['uCamera','uLight','uEye','uShadow']],['sky',this.sky,['uView']],['shadow',this.shadowProgram,['uLight']]])this.locations[name]=Object.fromEntries(uniforms.map(u=>[u,gl.getUniformLocation(p,u)]));
  this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);this.vertexBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(this.mesh,12,this.vertexCount*20),gl.STATIC_DRAW);
  for(const [location,size,type,normalized,offset] of [[0,3,gl.FLOAT,false,0],[1,4,gl.BYTE,true,12],[2,4,gl.UNSIGNED_BYTE,true,16]]){gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,type,normalized,20,offset);}
  this.indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint8Array(this.mesh,12+this.vertexCount*20,this.count*4),gl.STATIC_DRAW);gl.bindVertexArray(null);
  this.shadowTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.shadowTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,1024,1024,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
  const fbo=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.shadowTexture,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('阴影缓冲区初始化失败');
  gl.viewport(0,0,1024,1024);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(this.shadowProgram);gl.uniformMatrix4fv(this.locations.shadow.uLight,false,this.light);gl.bindVertexArray(this.vao);gl.drawElements(gl.TRIANGLES,this.count,gl.UNSIGNED_INT,0);gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(fbo);
 }
 resize(){const r=this.canvas.getBoundingClientRect();if(r.width<1||r.height<1||this.suspended)return;this.width=r.width;this.height=r.height;const dpr=Math.min(root.devicePixelRatio||1,1.25),w=Math.round(r.width*dpr),h=Math.round(r.height*dpr);if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}this.wake();}
 draw(){const gl=this.gl,c=this.current;const eye=[c.x+Math.sin(c.yaw)*Math.cos(c.pitch)*c.distance,c.y-Math.cos(c.yaw)*Math.cos(c.pitch)*c.distance,c.z+Math.sin(c.pitch)*c.distance];gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clear(gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);gl.useProgram(this.sky);gl.uniform2f(this.locations.sky.uView,this.width/this.height,c.pitch);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.enable(gl.DEPTH_TEST);gl.useProgram(this.main);const u=this.locations.main;this.cameraMatrix=multiply(perspective(this.width/this.height),view(eye,[c.x,c.y,c.z]));gl.uniformMatrix4fv(u.uCamera,false,this.cameraMatrix);gl.uniformMatrix4fv(u.uLight,false,this.light);gl.uniform3fv(u.uEye,eye);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.shadowTexture);gl.uniform1i(u.uShadow,0);gl.bindVertexArray(this.vao);gl.drawElements(gl.TRIANGLES,this.count,gl.UNSIGNED_INT,0);gl.bindVertexArray(null);this.frames++;this.canvas.dispatchEvent(new Event('sceneviewchange'));
 }
 project(position){if(!this.cameraMatrix)return null;const m=this.cameraMatrix,p=[...position,1],v=[0,0,0,0];for(let r=0;r<4;r++)for(let c=0;c<4;c++)v[r]+=m[c*4+r]*p[c];if(v[3]<=0)return null;return {x:(v[0]/v[3]+1)*375,y:(1-v[1]/v[3])*812};}
 stop(){this.goal={...this.current};}
 composeBuilding(x,y){this.current={x,y:y+37,z:16,distance:145,yaw:-.08,pitch:.34};this.goal={...this.current};this.draw();}
 wake(){if(this.suspended||document.hidden||this.raf)return;this.raf=requestAnimationFrame(t=>this.tick(t));}
 tick(t){this.raf=0;if(this.suspended||document.hidden)return;const dt=this.last?Math.min(.05,(t-this.last)/1000):1/60;this.last=t;const k=1-Math.exp(-dt*11);let moving=false;for(const name of Object.keys(this.goal)){const d=this.goal[name]-this.current[name],epsilon=name==='yaw'||name==='pitch'?.00002:.002;if(Math.abs(d)>epsilon){this.current[name]+=d*k;moving=true;}else this.current[name]=this.goal[name];}this.draw();if(moving)this.wake();else this.last=0;}
 constrain(){const c=this.goal;c.distance=clamp(c.distance,20,300);c.pitch=clamp(c.pitch,.18,1.42);c.x=clamp(c.x,-75,75);c.y=clamp(c.y,-80,125);this.wake();}
 pan(dx,dy){const c=this.goal,s=c.distance*1.02/this.height;c.x-=dx*s*Math.cos(c.yaw)+dy*s*Math.sin(c.yaw)/Math.max(.25,Math.sin(c.pitch));c.y-=dx*s*Math.sin(c.yaw)-dy*s*Math.cos(c.yaw)/Math.max(.25,Math.sin(c.pitch));}
 zoom(steps){this.goal.distance*=Math.pow(.82,steps);this.constrain();}
 mode(rotate){this.orbit=Boolean(rotate);}
 preset(p){const presets=[[0,6,0,145,-.08,.34],[0,-31,4,38,.42,.65],[0,22,0,230,0,1.1],[17,15,1,34,-.4,.58],[-22,22,4,43,.3,.65],[16,68,4,43,-.32,.65]];if(!presets[p])return;const [x,y,z,distance,yaw,pitch]=presets[p];this.goal={x,y,z,distance,yaw,pitch};this.presetNumber=p;this.constrain();}
 suspend(value){this.suspended=Boolean(value);if(this.suspended){cancelAnimationFrame(this.raf);this.raf=0;this.last=0;this.points.clear();}else{this.resize();this.wake();}}
 state(){const c=this.current;return {cameraX:c.x,cameraY:c.y,cameraYaw:c.yaw,cameraDistance:c.distance,activeTouches:this.points.size,viewPreset:this.presetNumber,renderedFrames:this.frames};}
 listen(){const c=this.canvas;
  c.addEventListener('pointerdown',e=>{if(this.suspended||e.button>0)return;e.preventDefault();c.setPointerCapture(e.pointerId);this.points.set(e.pointerId,{x:e.clientX,y:e.clientY});});
  c.addEventListener('pointermove',e=>{const old=this.points.get(e.pointerId);if(!old)return;const dx=e.clientX-old.x,dy=e.clientY-old.y;if(this.points.size>1){const other=[...this.points.entries()].find(([id])=>id!==e.pointerId)[1],ox=old.x-other.x,oy=old.y-other.y,nx=e.clientX-other.x,ny=e.clientY-other.y,before=Math.hypot(ox,oy),after=Math.hypot(nx,ny);if(before>8&&after>8)this.goal.distance*=before/after;let da=Math.atan2(ny,nx)-Math.atan2(oy,ox);if(da>Math.PI)da-=Math.PI*2;if(da<-Math.PI)da+=Math.PI*2;this.goal.yaw-=da;this.pan(dx*.5,dy*.5);}else if(this.orbit){this.goal.yaw-=dx*.007;this.goal.pitch+=dy*.005;}else this.pan(dx,dy);this.points.set(e.pointerId,{x:e.clientX,y:e.clientY});this.constrain();});
  const up=e=>this.points.delete(e.pointerId);c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);c.addEventListener('lostpointercapture',up);
  c.addEventListener('wheel',e=>{if(this.suspended)return;e.preventDefault();const scale=e.deltaMode===1?16:e.deltaMode===2?this.height:1;this.goal.distance*=Math.exp(e.deltaY*scale*.002);this.constrain();},{passive:false});
  c.addEventListener('keydown',e=>{if(e.key==='Home'){this.preset(0);e.preventDefault();}if(e.key==='+'||e.key==='='){this.zoom(1);e.preventDefault();}if(e.key==='-'){this.zoom(-1);e.preventDefault();}});
  c.addEventListener('webglcontextlost',e=>{e.preventDefault();this.suspend(true);this.onError('三维显示已中断，请重新载入页面。');});
 }
}
root.BattleSceneEngine=Scene;
})(window);
