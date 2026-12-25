'use strict'

// Local protocol model. Only synthetic data enters the 64 × 64 canvas.
const W = 1600
const H = 900
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(n)))
const limit = ({x,y}, size) => ({x:clamp(x,0,W-size),y:clamp(y,0,H-size)})
const same = (a,b) => a.x === b.x && a.y === b.y
const origin = {x:8,y:8}
const corners = (key,size) => ({x:key[1]==='l'?56:W-size-56,y:key[0]==='t'?74:H-size-74})
const half = size => Math.round(size/2)
const center = (p,size) => ({x:p.x+half(size),y:p.y+half(size)})
const fromCenter = (p,size) => limit({x:p.x-half(size),y:p.y-half(size)},size)
const magic = game => game==='forever' ? 'WCF1' : 'WCP1'
const validId = {s:'demo-session',g:'Player-1-PREVIEW'}
const pulse = t => ({v:1,kind:'pulse',...validId,q:t,t,on:true,c:false,d:false,
  p:{map:84,zone:'林间小径',instanceType:'none',instanceID:null,px:5210+t%800,py:4370}})
function crc16(bytes) {
  let crc = 65535
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let i=0;i<8;i++) crc = ((crc<<1) ^ (crc & 32768 ? 0x1021 : 0)) & 65535
  }
  return crc
}
function pack(game,message) {
  const frame = new Uint8Array(512)
  const enc = new TextEncoder()
  const bytes = enc.encode(JSON.stringify(message))
  if (bytes.length>504) throw new RangeError('Payload too large')
  frame.set(enc.encode(magic(game)))
  const header = new DataView(frame.buffer)
  header.setUint16(4,bytes.length,true)
  header.setUint16(6,crc16(bytes),true)
  frame.set(bytes,8)
  return frame
}
function raster(frame) {
  const pixels = new Uint8ClampedArray(64*64*4)
  for (let i=0;i<4096;i++) {
    const value = frame[i>>3] & (128>>(i%8)) ? 217 : 0
    pixels[i*4]=pixels[i*4+1]=pixels[i*4+2]=value
    pixels[i*4+3]=255
  }
  return pixels
}
function readPixels(game,pixels) {
  const frame = new Uint8Array(512)
  for(let i=0;i<4096;i++) {
    if (pixels[i*4]>160) frame[i>>3]|=128>>(i%8)
  }
  const header = new DataView(frame.buffer)
  const bytes = header.getUint16(4,true)
  const dec = new TextDecoder()
  if (!bytes || bytes>504 || dec.decode(frame.subarray(0,4))!==magic(game)) return null
  const data = frame.subarray(8,8+bytes)
  if (crc16(data)!==header.getUint16(6,true)) return null
  try { return JSON.parse(dec.decode(data)) }
  catch { return null }
}
function placement(message,from,size,previous) {
  if(!message || message.kind!=='dock' || message.v!==1 || message.s!==validId.s || message.g!==validId.g
    || !Number.isSafeInteger(message.id) || message.id<=previous || message.cell*64!==size
    || message.ox!==from.x || message.oy!==from.y
    || !Number.isInteger(message.x) || !Number.isInteger(message.y) || !same(limit(message,size),message)) return null
  return {x:message.x,y:message.y}
}
function runPreview() {
  const $ = id => document.getElementById(id)
  const scene=$('scene'), pet=$('pet'), grid=$('grid'), plate=$('plate'), ghost=$('ghost'), coords=$('coords')
  const ctx = grid.getContext('2d',{willReadFrequently:true,alpha:false})
  const modes = [...document.querySelectorAll('[data-mode]')]
  const presets = [...document.querySelectorAll('[data-at]')]
  const configs = {forever:{size:128,at:corners('br',128)},retail:{size:64,at:corners('bl',64)}}
  let game='forever', mode='after', stage='ok', size=128, at=configs.forever.at, away=null
  let drag=null, pick=false, shift=false, pointer=null, hidden=false, last=null, moving=null, good=3
  let sequence=0, accepted=0, tick=100, latest=99, character=0, running=false, mediaIssue=false
  const roles=['萨满','法师'].map(role => {
    function clip(name,show) {
      const video = document.createElement('video')
      video.muted=true
      video.playsInline=true
      video.loop=true
      video.preload='auto'
      video.hidden=!show
      video.onerror=()=>{mediaIssue=true;update()}
      video.src='../../assets/video-webm/'+role+'/'+name+'.webm'
      pet.append(video)
      if(show) video.play().catch(()=>{})
      return video
    }
    return {name:role,idle:clip('待机呼吸休闲',role==='萨满'),run:clip('侧身急躁跑',false),held:clip('被鼠标拖拽悬空反馈',false)}
  })
  const protectedMode = () => mode==='after' && stage!=='fail'
  const shown = () => mode!=='raw' && !hidden
  const atCenter = () => center(at,size)
  const safePet = p => ({x:clamp(p.x,114,W-114),y:clamp(p.y,128,H-118)})
  const freeSpot = () => ({x:at.x<W/2?W-180:180,y:H-156})
  const location = () => mode==='before' ? {x:W-180,y:H-156} : stage==='fail' ? freeSpot() : away || safePet(atCenter())
  const over = (p,c,w,h=w) => !!p && Math.abs(p.x-c.x)<=w/2 && Math.abs(p.y-c.y)<=h/2
  const activePoint = () => mode==='before' ? origin : at
  const hot = p => over(p,center(activePoint(),size),size+12)
  const busy = () => !!moving || stage==='check'
  function rect(el,p,w,h=w) {
    el.style.left=(p.x/W*100)+'%'
    el.style.top=(p.y/H*100)+'%'
    el.style.width=(w/W*100)+'%'
    el.style.height=(h/H*100)+'%'
  }
  function possibleTarget() {
    if(drag?.type==='code') return drag.next
    if(pick && pointer) return fromCenter(pointer,size)
    if(moving) return moving.to
    if(shift && hot(pointer) && mode!=='raw' && !busy() && !running && !drag) return activePoint()
    return null
  }
  function draw() {
    const point=activePoint()
    rect(grid,point,size)
    plate.hidden=!protectedMode()
    rect(plate,{x:point.x-5,y:point.y-5},size+10)
    pet.hidden=!shown()
    rect(pet,location(),456,456*288/504)
    const dest=possibleTarget()
    ghost.hidden=coords.hidden=!dest
    if(dest) {
      rect(ghost,{x:dest.x-5,y:dest.y-5},size+10)
      coords.style.left=(clamp(dest.x+size/2,155,W-155)/W*100)+'%'
      coords.style.top=((dest.y<92 ? dest.y+size+16:dest.y-72)/H*100)+'%'
      coords.textContent='X '+dest.x+'   Y '+dest.y
    }
    pet.style.opacity=dest && !away && !moving && mode==='after' ? '.32' : '1'
    scene.dataset.cursor=drag?'grabbing':pick || dest?'move':
      shown() && mode==='after' && !busy() && stage!=='fail' && !running && over(pointer,location(),202,236)?'grab':'default'
    const target=dest || point
    $('position').textContent=target.x+' , '+target.y
    $('positionLabel').textContent=dest?'目标坐标':'码区左上角'
  }
  function update() {
    draw()
    const raw=mode==='raw', original=mode==='before', lock=busy() || running || !!drag
    const actionAllowed=protectedMode() && !lock && !pick
    for (const b of modes) {
      b.setAttribute('aria-pressed',String(mode===b.dataset.mode))
      b.disabled=lock
    }
    for (const b of presets) {
      b.setAttribute('aria-pressed',String(!original && same(at,corners(b.dataset.at,size))))
      b.disabled=lock
    }
    $('ver').disabled=$('size').disabled=$('reset').disabled=lock
    $('size').value=String(size)
    $('ver').value=game
    $('relay').disabled=$('home').disabled=!actionAllowed
    $('hide').disabled=!actionAllowed
    $('home').disabled ||= !away && !hidden
    $('hide').setAttribute('aria-pressed',String(hidden))
    $('hide').textContent=hidden?'显示精灵':'模拟悬停隐藏'
    $('relay').textContent=running?'交班中…':'跑步交班'
    $('fail').disabled=lock || mode!=='after' || pick
    $('fail').textContent=stage==='fail'?'重新校准':'模拟断流'
    $('move').textContent=pick?'取消点选':'点选位置'
    $('move').setAttribute('aria-pressed',String(pick))
    $('move').disabled=lock
    $('undo').disabled=lock || !last || pick
    const prefix = game==='forever'?'/wowf':'/wowc'
    const source=activePoint()
    $('cmd').textContent=prefix+' pos '+source.x+' '+source.y
    $('back').textContent=prefix+' pos 8 8'
    $('hint').textContent=mediaIssue?'本地 WebM 不可用，请在项目目录内打开预览。':
      drag?.type==='code'?'松开左键确认，按 Esc 取消。':
      original?'在左上角按住 Shift，直接拖走传输码。':
      raw?'这里只显示游戏层，桌宠和底板在另一层。':
      pick?'在画面中点击新位置，按 Esc 取消。':
      stage==='fail'?'已移开精灵，保留传输码当前位置。':
      busy()?'正在核对新位置，请稍候。':
      running?'两位精灵交班，底板保持不动。':
      hidden?'精灵暂时隐藏，底板仍在原处。':
      away?'可按住 Shift 拖动留下的底板。':'普通拖动只移动精灵，底板留在原地。'
    let state='已停靠', reason='精灵和底板盖住黑白格。传输码仍在游戏层刷新。'
    if(original) { state='原始位置';reason='从左上角黑白格开始拖动。松开后，精灵会自动停靠在新位置。' }
    else if(raw) { state='模拟游戏层';reason='选取游戏窗口中的码区读数。这里没有采集真实游戏。' }
    else if(moving) { state='正在传递新坐标';reason='旧位置继续发码，收到新坐标后再移动精灵和底板。' }
    else if(stage==='check') {state='正在校准 · '+good+' / 3';reason='等待同一角色的三次新心跳，不重复计算旧帧。'}
    else if(stage==='fail') {state='已撤去遮挡';reason='模拟窗口采集失败。退回无遮挡读码，避免传输中断。'}
    else if(pick || drag?.type==='code') {state='选择停靠位置';reason='原位置仍在传输。拖至边缘时，整个码区都会留在画面内。'}
    else if(hidden || away) {state='底板已留守';reason='精灵可以离开。底板不透明，游戏操作可以穿过底板。'}
    $('state').textContent=state
    $('state').dataset.kind=stage==='fail' && mode==='after'?'fail':busy() || pick || drag?.type==='code'?'busy':'ok'
    $('reason').textContent=reason
  }
  function sendFrame() {
    tick++
    const packet=moving?moving.packet:pulse(tick)
    ctx.putImageData(new ImageData(raster(pack(game,packet)),64,64),0,0)
    const image=ctx.getImageData(0,0,64,64).data
    const result=readPixels(game,image)
    $('stats').textContent=magic(game)+(result?' · CRC 通过':' · 校验失败')
    if (moving) {
      const destination=placement(result,at,size,accepted)
      if(destination && ++moving.copies>=2) {
        accepted=result.id
        at=destination
        away=null
        moving=null
        stage='check'
        latest=tick
        good=0
        update()
      }
    }
    else if (stage==='check') {
      if(result?.s!==validId.s || result?.g!==validId.g || result.kind!=='pulse') good=0
      else if(result.t>latest) {latest=result.t;good++}
      if(good===3) {stage='ok';configs[game]={at,size}}
      update()
    }
  }
  function transfer(p,undo=false) {
    if(mode==='before') at=origin
    mode='after'
    pick=false
    hidden=false
    const to=limit(p,size)
    if(same(to,at)){away=null;configs[game]={at,size};update();return}
    last=undo?null:at
    moving={to,copies:0,packet:{kind:'dock',v:1,...validId,id:++sequence,ox:at.x,oy:at.y,x:to.x,y:to.y,cell:size/64}}
    update()
  }
  function showVideo(clip) {
    for(const role of roles) {
      for(const v of [role.idle,role.run,role.held]) {
        v.hidden=v!==clip
        if(v===clip) v.play().catch(()=>{})
        else v.pause()
      }
    }
  }
  function relay() {
    const a=roles[character],b=roles[1-character]
    if(mediaIssue || running) return
    running=true
    hidden=false
    update()
    const options={duration:2100,fill:'both'}
    const actions=[]
    for (const role of [a,b]) {
      role.run.hidden=false
      role.run.currentTime=0
      role.run.play().catch(()=>{})
    }
    b.idle.hidden=false
    b.idle.play().catch(()=>{})
    actions.push(a.idle.animate([{opacity:1},{opacity:0,offset:.09},{opacity:0}],options))
    actions.push(b.idle.animate([{opacity:0},{opacity:0,offset:.92},{opacity:1}],options))
    actions.push(a.run.animate([{opacity:0},{opacity:1,offset:.09},{transform:'translateX(0)',offset:.114,easing:'ease-in'},
      {transform:'translateX(-80%)',offset:.62},{transform:'translateX(-80%)'}],options))
    actions.push(b.run.animate([{transform:'translateX(80%)'},{transform:'translateX(80%)',offset:.09,easing:'ease-out'},
      {transform:'translateX(0)',offset:.76},{opacity:1,offset:.92},{opacity:0}],options))
    Promise.allSettled(actions.map(a=>a.finished)).then(()=>{
      for(const task of actions) task.cancel()
      character=1-character
      showVideo(roles[character].idle)
      running=false
      update()
    })
  }
  const position = e => {
    const box=scene.getBoundingClientRect()
    return {x:(e.clientX-box.left)*W/box.width,y:(e.clientY-box.top)*H/box.height}
  }
  function stop(commit) {
    if(!drag) return
    const action=drag
    drag=null
    if(scene.hasPointerCapture(action.id)) scene.releasePointerCapture(action.id)
    if(action.type==='code') {
      if(commit && action.moved) return transfer(action.next)
    }
    else {
      if(!commit) away=action.old
      showVideo(roles[character].idle)
    }
    update()
  }
  function track(e) {
    pointer=position(e)
    shift=e.shiftKey
    if(drag && e.pointerId===drag.id) {
      const dx=pointer.x-drag.initial.x,dy=pointer.y-drag.initial.y
      if(!drag.moved && Math.hypot(dx,dy)>=5) {
        drag.moved=true
        if(drag.type==='pet') showVideo(roles[character].held)
      }
      if(drag.moved) {
        const target={x:drag.start.x+dx,y:drag.start.y+dy}
        if(drag.type==='code') drag.next=limit(target,size)
        else away=safePet(target)
      }
    }
    draw()
  }
  scene.addEventListener('pointerdown',e=>{
    if(e.button!==0 || drag || busy() || running || mode==='raw') return
    pointer=position(e)
    if(pick) return transfer(fromCenter(pointer,size))
    const type=e.shiftKey && hot(pointer)?'code':mode==='after' && !e.shiftKey && !hidden && stage!=='fail' && over(pointer,location(),202,236)?'pet':null
    if(!type) return
    scene.focus({preventScroll:true})
    scene.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,type,initial:pointer,start:type==='code'?activePoint():location(),next:activePoint(),old:away,moved:false}
    update()
    e.preventDefault()
  })
  scene.addEventListener('pointermove',track)
  scene.addEventListener('pointerleave',()=>{if(!drag){pointer=null;draw()}})
  scene.addEventListener('pointerup',e=>{if(e.pointerId===drag?.id){track(e);stop(true)}})
  for(const key of ['pointercancel','lostpointercapture']) scene.addEventListener(key,e=>{if(e.pointerId===drag?.id)stop(false)})
  window.addEventListener('blur',()=>{shift=false;pointer=null;pick=false;stop(false);update()})
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'){pick=false;stop(false);update()}
    if(e.key==='Shift'){shift=true;draw()}
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if(e.shiftKey && d && document.activeElement===scene && !busy() && !drag && !running && mode==='after'){
      e.preventDefault()
      transfer({x:at.x+d[0],y:at.y+d[1]})
    }
  })
  window.addEventListener('keyup',e=>{if(e.key==='Shift'){shift=false;draw()}})
  for(const b of modes) b.onclick=()=>{mode=b.dataset.mode;pick=hidden=false;update()}
  for(const b of presets) b.onclick=()=>transfer(corners(b.dataset.at,size))
  $('relay').onclick=relay
  $('hide').onclick=()=>{hidden=!hidden;update()}
  $('home').onclick=()=>{away=null;hidden=false;update()}
  $('move').onclick=()=>{mode='after';pick=!pick;pointer=null;update()}
  $('undo').onclick=()=>transfer(last,true)
  $('fail').onclick=()=>{
    stage=stage==='fail'?'check':'fail'
    good=0
    latest=tick
    hidden=false
    away=null
    update()
  }
  function loadConfig() {
    game=$('ver').value
    size=configs[game].size
    at=configs[game].at
    last=away=pointer=null
    mode='after'
    stage='ok'
    good=3
    hidden=pick=false
    sendFrame()
    update()
  }
  $('ver').onchange=loadConfig
  $('size').onchange=()=>{
    const key=presets.find(b=>same(corners(b.dataset.at,size),at))?.dataset.at
    const next=Number($('size').value)
    configs[game]={size:next,at:key?corners(key,next):fromCenter(atCenter(),next)}
    loadConfig()
  }
  $('reset').onclick=()=>{
    configs.forever={size:128,at:corners('br',128)}
    configs.retail={size:64,at:corners('bl',64)}
    $('ver').value='forever'
    character=0
    showVideo(roles[0].idle)
    loadConfig()
  }
  loadConfig()
  setInterval(sendFrame,400)
}
if(typeof document!=='undefined') runPreview()
