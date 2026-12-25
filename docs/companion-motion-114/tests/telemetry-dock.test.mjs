import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { TextDecoder, TextEncoder } from 'node:util'

// Deterministic input and frame tests for the proposal. No game, browser or desktop access.
const source = readFileSync(new URL('../telemetry-dock.js', import.meta.url), 'utf8')
function fixture() {
  let next, pixels
  class Control {
    style = {}
    dataset = {}
    events = {}
    children = []
    value = ''
    setAttribute(key, value) { this[key] = value }
    addEventListener(key, handler) { this.events[key] = handler }
    append(v) { this.children.push(v) }
    play() { return Promise.resolve() }
    pause() {}
    animate() { return { finished: Promise.resolve(), cancel() {} } }
    focus() { document.activeElement = this }
    getBoundingClientRect() { return {left:100,top:80,width:800,height:450} }
    setPointerCapture(id) { this.pointer = id }
    hasPointerCapture(id) { return this.pointer === id }
    releasePointerCapture() { this.pointer = null }
    getContext() { return {
      putImageData(image) { pixels = image },
      getImageData() { return pixels },
    } }
  }
  const elements = {}
  const el = id => elements[id] ??= new Control()
  const choices = (key, ids) => ids.map((id) => {
    const c = el(id)
    c.dataset[key] = id
    return c
  })
  const document = {
    getElementById: el,
    createElement: () => new Control(),
    querySelectorAll: selector => selector === '[data-mode]'
      ? choices('mode',['before','after','raw'])
      : choices('at',['tl','tr','bl','br']),
  }
  el('ver').value = 'forever'
  const window = new Control()
  const context = vm.createContext({
    document, window, TextEncoder, TextDecoder, setInterval: f => { next = f },
    ImageData: class { constructor(data) {this.data = data} },
  })
  vm.runInContext(source,context)
  const point = (event,x,y,shift=true,button=0) => el('scene').events['pointer'+event]({
    clientX:100+x/2, clientY:80+y/2, shiftKey:shift, button, pointerId:1, preventDefault() {},
  })
  const advance = (n=5) => {for (let i=0;i<n;i++) next()}
  const click = id => {assert.ok(!el(id).disabled, id+' disabled');el(id).onclick()}
  const change = (id,value) => {el(id).value=value;el(id).onchange()}
  return { point, advance, el, click, change, window, context }
}
test('Shift drag keeps the original code until release and verifies three fresh beats', () => {
  const {el,point,advance,click} = fixture()
  click('before')
  point('down',72,72)
  point('move',360,270)
  assert.equal(el('grid').style.left,'0.5%')
  assert.equal(el('ghost').hidden,false)
  assert.equal(el('position').textContent,'296 , 206')
  point('up',360,270,false)
  advance(1)
  assert.equal(el('grid').style.left,'0.5%')
  advance(1)
  assert.equal(el('grid').style.left,'18.5%')
  assert.equal(el('plate').hidden,false)
  advance(2)
  assert.match(el('state').textContent,/2 \/ 3/)
  advance(1)
  assert.equal(el('state').textContent,'已停靠')
  click('undo')
  advance()
  assert.equal(el('position').textContent,'8 , 8')
})
test('plain drag and hover hide keep an opaque plate at the code', () => {
  const {el,point,click} = fixture()
  const {left,top} = el('plate').style
  point('down',1480,762,false)
  point('up',690,410,false)
  assert.equal(el('pet').style.left,'43.125%')
  assert.equal(el('plate').style.left,left)
  assert.equal(el('plate').style.top,top)
  click('hide')
  assert.equal(el('plate').hidden,false)
  assert.equal(el('pet').hidden,true)
  click('home')
  assert.equal(el('pet').hidden,false)
  assert.equal(el('position').textContent,'1416 , 698')
})
test('Esc, focus loss, cancellation, stray Shift and right click do not commit', () => {
  const {el,point,window,advance} = fixture()
  for (const cancel of [()=>window.events.keydown({key:'Escape'}),()=>window.events.blur(),()=>point('cancel',400,400)]) {
    point('down',1480,762)
    point('move',120,140)
    cancel()
    point('up',120,140)
    advance()
    assert.equal(el('position').textContent,'1416 , 698')
  }
  point('down',1480,762,true,2)
  point('up',160,320)
  point('down',240,210)
  point('up',280,350)
  advance()
  assert.equal(el('position').textContent,'1416 , 698')
})
test('corner clipping, two sizes and different client versions stay independent', () => {
  const {el,point,advance,click,change} = fixture()
  point('down',1480,762)
  point('up',-100,990)
  advance()
  assert.equal(el('cmd').textContent,'/wowf pos 0 772')
  change('ver','retail')
  assert.match(el('stats').textContent,/WCP1/)
  click('move')
  point('down',1700,920,false)
  advance()
  assert.equal(el('cmd').textContent,'/wowc pos 1536 836')
  change('ver','forever')
  assert.match(el('stats').textContent,/WCF1/)
  assert.equal(el('cmd').textContent,'/wowf pos 0 772')
  change('size','64')
  assert.equal(el('cmd').textContent,'/wowf pos 32 804')
})
test('switch, raw layer, disconnection and retry',async () => {
  const {el,advance,click} = fixture()
  click('relay')
  assert.equal(el('plate').hidden,false)
  assert.ok(el('home').disabled)
  await new Promise(resolve => setImmediate(resolve))
  assert.match(el('pet').children.find(v=>!v.hidden).src,/法师/)
  click('raw')
  assert.equal(el('plate').hidden,true)
  assert.equal(el('pet').hidden,true)
  click('after')
  click('fail')
  assert.equal(el('plate').hidden,true)
  assert.equal(el('state').textContent,'已撤去遮挡')
  click('fail')
  advance(3)
  assert.equal(el('state').textContent,'已停靠')
  assert.equal(el('plate').hidden,false)
})
test('the simulated transport rejects CRC errors, other versions and invalid moves', () => {
  const {context} = fixture()
  assert.equal(vm.runInContext(`crc16(new TextEncoder().encode('123456789'))`,context),10673)
  assert.ok(vm.runInContext(`
    const valid = raster(pack('forever',pulse(1)))
    const damaged = valid.slice()
    damaged[4*71] = 217 - damaged[4*71]
    const move = {kind:'dock',v:1,...validId,id:7,ox:8,oy:8,x:21,y:36,cell:2}
    readPixels('forever',valid).t===1 && !readPixels('retail',valid) && !readPixels('forever',damaged)
      && placement(move,origin,128,6).x===21
      && [{id:6},{x:1473},{y:-1},{ox:1},{cell:1},{g:'other'}].every(delta=>
        !placement({...move,...delta},origin,128,6))
  `,context))
})
