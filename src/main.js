import Phaser from 'phaser'
import RoomScene from './scenes/RoomScene.js'
import BeachScene from './scenes/BeachScene.js'
import { GAME_W, GAME_H } from './data.js'
import { TEXTURES } from './assets.js'

const config = {
  // 用 Canvas2D 而不是 WebGL：手机上 WebGL 在旋转过的容器里经常画不出东西
  // （画面位置对、但画布一片空白），Canvas2D 的兼容性稳得多
  type: Phaser.CANVAS,  parent: 'game-container',
  width: GAME_W,
  height: GAME_H,
  backgroundColor: '#eadfd2',
  scale: {
    // 画面尺寸完全交给 CSS（容器固定 16:9），Phaser 不再自己测量父容器：
    // 手机竖屏时页面整体旋转 90°，Phaser 测到的会是旋转后的外框尺寸，会算错
    mode: Phaser.Scale.NONE
  },
  physics: {
    default: 'arcade',
    arcade: { debug: false }
  },
  scene: [RoomScene, BeachScene]
}

/* ---------------- 图片预加载：用浏览器原生 Image，不用 Phaser 的加载器 ----------------
   Phaser 自带的 XHR 加载器在 iOS（Safari / 微信）上会卡在 0/N 一张也加载不完，
   而 new Image() 是浏览器最基础的加载路径，哪都能用。图片加载完再启动游戏，
   场景 preload 里直接把它们注册成纹理（见 BaseScene.preload）。 */
window.__fail = window.__fail || []
window.__imgs = window.__imgs || {}
window.__stage = 'top'

const imgs = window.__imgs
const LOAD_TIMEOUT = 25000

function loadOne (t) {
  return new Promise((resolve) => {
    let done = false
    let timer = null
    const img = new Image()
    const finish = (ok) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      if (ok) imgs[t.key] = img
      else window.__fail.push(t.key)
      window.__stage = (ok ? 'ok:' : 'err:') + t.key + ':' + Object.keys(imgs).length
      resolve(ok)
    }
    timer = setTimeout(() => finish(false), LOAD_TIMEOUT)
    img.onload = () => finish(true)
    img.onerror = () => finish(false)
    // 离线版会把图片以 data URI 塞进 window.__DATAURI，优先用它（零网络请求）
    const map = window.__DATAURI || null
    img.src = (map && map[t.file]) || t.file
  })
}

let game = null

/* 竖屏旋转后画布是斜着的，Phaser 默认按画布外框换算指针会点歪，
   这里接管坐标换算：屏幕比例 → 旋转前的画布坐标 */
const rotatedScreen = {
  get matches () {
    return document.documentElement.classList.contains('force-landscape')
  }
}

function hookPointerTransform (g) {
  if (!g.input || typeof g.input.transformPointer !== 'function') return
  g.input.transformPointer = function (pointer, pageX, pageY, wasMove) {
    const p0 = pointer.position
    const p1 = pointer.prevPosition
    p1.x = p0.x
    p1.y = p0.y

    let x, y
    if (rotatedScreen.matches && g.canvas) {
      const r = g.canvas.getBoundingClientRect()
      const sx = (pageX - r.left) / r.width
      const sy = (pageY - r.top) / r.height
      // 顺时针转 90°：屏幕纵向 = 画面横向，屏幕横向 = 画面纵向（反向）
      x = sy * GAME_W
      y = (1 - sx) * GAME_H
    } else {
      x = g.scale.transformX(pageX)
      y = g.scale.transformY(pageY)
    }

    const a = pointer.smoothFactor
    if (!wasMove || a === 0) {
      p0.x = x
      p0.y = y
    } else {
      p0.x = x * a + p1.x * (1 - a)
      p0.y = y * a + p1.y * (1 - a)
    }
  }
}

/* ---------------- 虚拟摇杆 ---------------- */
const joy = { x: 0, y: 0 }
window.__joy = joy

const joyZone = document.getElementById('joystick')
const joyKnob = document.getElementById('joy-knob')
let JOY_RADIUS = 44
let joyActive = false
let joyCenter = { x: 0, y: 0 }

function updateKnob (dx, dy) {
  joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`
}

function joyStart (e) {
  joyActive = true
  const r = joyZone.getBoundingClientRect()
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  try {
    joyZone.setPointerCapture(e.pointerId)
  } catch (err) {
    // 个别环境不支持指针捕获，靠 window 上的抬起事件兜底
  }
  joyMove(e)
}

function joyMove (e) {
  if (!joyActive) return
  let dx = e.clientX - joyCenter.x
  let dy = e.clientY - joyCenter.y
  let dist = Math.hypot(dx, dy)
  if (dist > JOY_RADIUS) {
    dx = (dx / dist) * JOY_RADIUS
    dy = (dy / dist) * JOY_RADIUS
  }
  // 竖屏时整个舞台顺时针转了 90°，手指方向和画面方向差一个直角，这里换回来
  const sx = rotatedScreen.matches ? dy : dx
  const sy = rotatedScreen.matches ? -dx : dy
  joy.x = sx / JOY_RADIUS
  joy.y = sy / JOY_RADIUS
  updateKnob(sx, sy)
}

function joyEnd () {
  joyActive = false
  joy.x = 0
  joy.y = 0
  updateKnob(0, 0)
}

joyZone.addEventListener('pointerdown', joyStart)
joyZone.addEventListener('pointermove', joyMove)
joyZone.addEventListener('pointerup', joyEnd)
joyZone.addEventListener('pointercancel', joyEnd)
// 兜底：抬起事件落在别处、切到后台或失去焦点时，摇杆必须松开，避免人物一直走
window.addEventListener('pointerup', joyEnd)
window.addEventListener('pointercancel', joyEnd)
window.addEventListener('blur', joyEnd)
document.addEventListener('visibilitychange', () => { if (document.hidden) joyEnd() })

/* 摇杆贴着游戏画面的左下角摆放：画面大小随窗口变化，所以位置跟着画布算。
   用 offset 系列而不是 getBoundingClientRect，竖屏把舞台旋转 90° 后位置也不会跑偏。 */
function placeJoystick () {
  const canvas = document.querySelector('#game-container canvas')
  if (!canvas) return
  const size = Math.min(window.innerWidth, window.innerHeight) < 600 ? 104 : 96
  const inset = 16
  const cl = canvas.offsetLeft
  const ct = canvas.offsetTop
  const ch = canvas.offsetHeight
  if (!ch) return

  joyZone.style.left = `${cl + inset}px`
  joyZone.style.top = `${ct + ch - size - inset}px`
  joyZone.style.width = `${size}px`
  joyZone.style.height = `${size}px`

  // 摇杆行程按实际大小算，滑块不会跑出圆环
  const knob = joyKnob.getBoundingClientRect().width || 44
  JOY_RADIUS = Math.max(16, (size - knob) / 2)
}

/* 旋转屏幕、改窗口大小时：先让 Phaser 按新容器重算画布，再重新摆摇杆 */
function relayout () {
  requestAnimationFrame(() => {
    if (game && game.scale) game.scale.refresh()
    placeJoystick()
    requestAnimationFrame(placeJoystick)
  })
}

window.addEventListener('resize', relayout)
window.addEventListener('orientationchange', () => setTimeout(relayout, 150))

/* ---------------- 启动 ---------------- */
async function boot () {
  window.__stage = 'boot-start:' + Object.keys(imgs).length
  await Promise.all(TEXTURES.map(loadOne))
  window.__stage = 'preload-done:' + Object.keys(imgs).length

  game = new Phaser.Game(config)
  window.__game = game
  window.__stage = 'game-created'

  hookPointerTransform(game)

  // 仅自动化验收用：网址带 ?turbo 时，标签页被遮挡、requestAnimationFrame 被节流的情况下
  // 用定时器额外推进游戏帧，保证截图和交互能正常进行；正常打开不受影响
  if (new URLSearchParams(location.search).has('turbo')) {
    setInterval(() => game.loop.step(performance.now()), 16)
  }

  // 对外控制接口
  window.__cottage = {
    doAction: (a) => {
      const scene = game.scene.getScenes(true).find((s) => typeof s.triggerAction === 'function')
      if (scene) scene.triggerAction(a)
    }
  }

  placeJoystick()
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => requestAnimationFrame(placeJoystick))
      .observe(document.getElementById('game-container'))
  }
  setTimeout(relayout, 300)
}

boot()
