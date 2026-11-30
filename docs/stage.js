import * as T from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js'

export function createStage(host) {
  const renderer = new T.WebGLRenderer({antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.toneMapping = T.ACESFilmicToneMapping
  host.append(renderer.domElement)
  const scene = new T.Scene()
  scene.background = new T.Color('#08090e')
  scene.fog = new T.FogExp2('#08090e', 0.036)
  const camera = new T.PerspectiveCamera(37, 1, 0.1, 70)
  camera.position.set(0, 3.0, 16.2)
  camera.lookAt(0, 2.45, -1.7)
  const material = (color, roughness=.7) => new T.MeshStandardMaterial({color,roughness,metalness:.17})
  const deck = material('#505666', .35), black = material('#12151b'), steel = material('#616c7c', .38)
  function box(w,h,d,x,y,z,mat) {
    const mesh = new T.Mesh(new T.BoxGeometry(w,h,d), mat)
    mesh.position.set(x,y,z); mesh.castShadow = true; mesh.receiveShadow = true
    scene.add(mesh); return mesh
  }
  function bar(a,b,r,mat) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b)
    const mesh = new T.Mesh(new T.CylinderGeometry(r,r,start.distanceTo(end),8),mat)
    mesh.position.copy(start).lerp(end,.5)
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),end.sub(start).normalize())
    scene.add(mesh); return mesh
  }
  box(24,.17,19,0,-.2,1,black)
  box(12,.62,7,0,.2,-1,deck)
  box(12.5,6.6,.3,0,3.35,-4.65,black)
  for(let x=-5.7;x<=5.8;x+=.46) box(.21,5.8,.22,x,3.25,-4.4,black)
  for(const side of [-1,1]) {
    for(let step=0;step<3;step++) box(1.55,.16*(3-step),.52,side*4.8,.08*(3-step),2.76+step*.52,deck)
    for(const offset of [-.14,.14]) bar([side*6+offset,.48,-.4],[side*6+offset,6.12,-.4],.045,steel)
    for(let i=0;i<10;i++) bar([side*6-.14,.54+i*.54,-.4],[side*6+.14,1.08+i*.54,-.4],.025,steel)
    box(.65,1.45,.72,side*5.48,1.25,1.05,black)
  }
  for(const y of [5.8,6.1]) bar([-6,y,-.4],[6,y,-.4],.052,steel)
  for(let i=0;i<24;i++) bar([-6+i*.5,5.8,-.4],[-5.5+i*.5,6.1,-.4],.024,steel)
  scene.add(new T.HemisphereLight('#c8d6f4','#3a3240',1.12))
  const key = new T.DirectionalLight('#b2c6f2',1.45)
  key.position.set(0,8,10); scene.add(key)
  const wash = new T.PointLight('#a4b6ff',7,16,2)
  wash.position.set(0,3,-3.1); scene.add(wash)
  const fixtures = [-4.7,-3.35,-2,-.67,.67,2,3.35,4.7].map((x,i) => {
    const start = new T.Vector3(x,5.58,i%2 ? -.42 : -2.45)
    const end = new T.Vector3(x*.55 + (i%2 ? 1.75 : -1.75),.55,i%2 ? 1.3 : -.25)
    const fixture = box(.32,.31,.35,start.x,start.y+.08,start.z,steel)
    const lens = new T.Mesh(new T.SphereGeometry(.105,16,10),new T.MeshBasicMaterial())
    lens.position.copy(start); scene.add(lens)
    const beams=[1,.59,.27].map((width,layer)=>{
      const mesh=new T.Mesh(new T.CylinderGeometry(.072*width,.66*width,1,36,1,true),new T.ShaderMaterial({
        transparent:true, depthWrite:false, side:T.FrontSide, blending:T.AdditiveBlending,
        uniforms:{tint:{value:new T.Color()},strength:{value:0}},
        vertexShader:`varying vec2 coords; varying vec3 norm; varying vec3 eye;
          void main(){coords=uv; vec4 p=modelViewMatrix*vec4(position,1.);
          norm=normalize(normalMatrix*normal); eye=normalize(-p.xyz); gl_Position=projectionMatrix*p;}`,
        fragmentShader:`varying vec2 coords; varying vec3 norm; varying vec3 eye;
          uniform vec3 tint; uniform float strength;
          void main(){float crossSection=pow(max(0.,dot(normalize(norm),normalize(eye))),.72);
          float mist=crossSection*smoothstep(0.,.14,coords.y)*mix(.42,1.,pow(coords.y,1.45));
          gl_FragColor=vec4(tint,strength*mist);}`,
      }))
      mesh.renderOrder=4+layer; scene.add(mesh)
      return mesh
    })
    const pool = new T.Mesh(new T.PlaneGeometry(2.8,2.8),new T.ShaderMaterial({
      transparent:true, depthWrite:false, blending:T.AdditiveBlending,
      uniforms:{tint:{value:new T.Color()},strength:{value:0}},
      vertexShader:`varying vec2 coords; void main(){coords=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 coords; uniform vec3 tint; uniform float strength;
        void main(){float d=length(coords-.5)*2.;float falloff=exp(-d*d*5.)*(1.-smoothstep(.60,1.,d));
        gl_FragColor=vec4(tint,falloff*strength);}`,
    }))
    pool.rotation.x=-Math.PI/2; pool.renderOrder=2; scene.add(pool)
    const spot = new T.SpotLight('#ffffff',20,11,.20,.91,1.8)
    spot.position.copy(start); scene.add(spot,spot.target)
    return {beams,lens,spot,pool,start,end,fixture,phase:i*1.08}
  })
  const target = new T.Vector3(), axis = new T.Vector3(), down = new T.Vector3(0,-1,0)
  const panels=[]
  function led(x,y,size,round,height=size) {
    box(size+.13,height+.13,.18,x,y,-4.08,steel)
    const geometry=round?new T.CircleGeometry(size/2,32):new T.PlaneGeometry(size,height)
    const face=new T.Mesh(geometry,new T.MeshBasicMaterial({toneMapped:false}))
    face.position.set(x,y,-3.98); scene.add(face)
    const glow=new T.Mesh(new T.PlaneGeometry(size*3.1,height*3.1),new T.ShaderMaterial({
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      uniforms:{tint:{value:new T.Color()},opacity:{value:0}},
      vertexShader:`varying vec2 coords;void main(){coords=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 coords;uniform vec3 tint;uniform float opacity;
        void main(){float d=length(coords-.5)*2.;gl_FragColor=vec4(tint,opacity*exp(-d*d*6.)*(1.-smoothstep(.55,1.,d)));}`,
    }))
    glow.position.set(x,y,-3.96); glow.renderOrder=3; scene.add(glow)
    panels.push({face,glow})
  }
  for(let i=0;i<9;i++) led((i-4)*1.13,5.38,.36,true)
  for(const side of [-1,1]) {
    for(const column of [4.42,5.18]) {
      for(let i=0;i<5;i++) led(side*column,1.22+i*.73,column===4.42 ? .215 : .43,false,.43)
    }
  }
  const colored = new T.Color(), ledWhite = new T.Color(1,1,1)
  let last='', resized=true
  const observer = new ResizeObserver(() => {
    const {clientWidth:w,clientHeight:h} = host
    if (!w || !h) return
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix(); resized=true
  })
  observer.observe(host)
  return ({r,g,b,intensity,time=0,flash=0,drumFlash=0,ledLevel=1,arousal=.35}) => {
    const signature=[r,g,b,intensity,Math.round(time*30)/30,flash,drumFlash,ledLevel,arousal].map(n=>n.toFixed(3)).join('/')
    if (!resized && signature===last) return
    resized=false; last=signature
    colored.setRGB(r,g,b,T.SRGBColorSpace)
    const boostedIntensity=intensity*1.2
    const power=boostedIntensity*(1+.88*drumFlash)
    wash.color.copy(colored); wash.intensity=boostedIntensity*(1+.86*flash)*.17
    const rate=.52+.64*arousal, sweep=.68+.67*arousal
    for (const {beams,lens,spot,pool,start,end,fixture,phase} of fixtures) {
      target.copy(end)
      target.x+=Math.sin(time*rate+phase)*sweep
      target.z+=Math.cos(time*rate*.72+phase)*sweep*.66
      target.y=.517
      axis.copy(target).sub(start)
      const distance=axis.length()
      axis.normalize()
      fixture.lookAt(target)
      for (let i=0;i<beams.length;i++) {
        const beam=beams[i]
        beam.position.copy(start).lerp(target,.5)
        beam.quaternion.setFromUnitVectors(down,axis)
        beam.scale.y=distance
        beam.material.uniforms.tint.value.copy(colored)
        beam.material.uniforms.strength.value=power*[.0017,.0026,.0041][i]
      }
      pool.position.copy(target)
      pool.scale.set(1,1.13,1)
      pool.material.uniforms.tint.value.copy(colored)
      pool.material.uniforms.strength.value=power*.014
      lens.material.color.copy(colored).multiplyScalar(power*.017)
      spot.target.position.copy(target)
      spot.color.copy(colored); spot.intensity=power*1.52
    }
    for(const {face,glow} of panels) {
      face.material.color.copy(colored).lerp(ledWhite,.21)
        .multiplyScalar(boostedIntensity*.0145*ledLevel)
      glow.material.uniforms.tint.value.copy(colored)
      glow.material.uniforms.opacity.value=boostedIntensity*.013*ledLevel*ledLevel
    }
    renderer.render(scene,camera)
  }
}
