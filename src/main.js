import Phaser from 'phaser'
import RoomScene from './scenes/RoomScene.js'
import BeachScene from './scenes/BeachScene.js'
import { GAME_W, GAME_H } from './data.js'

const config = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: GAME_W,
  height: GAME_H,
  backgroundColor: '#eadfd2',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: 'arcade',
    arcade: { debug: false }
  },
  scene: [RoomScene, BeachScene]
}

const game = new Phaser.Game(config)
window.__game = game

// 仅自动化验收用：网址带 ?turbo 时，标签页被遮挡、requestAnimationFrame 被节流的情况下
// 用定时器额外推进游戏帧，保证截图和交互能正常进行；正常打开不受影响
if (new URLSearchParams(location.search).has('turbo')) {
  setInterval(() => game.loop.step(performance.now()), 16)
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
  const dist = Math.hypot(dx, dy)
  if (dist > JOY_RADIUS) {
    dx = (dx / dist) * JOY_RADIUS
    dy = (dy / dist) * JOY_RADIUS
  }
  joy.x = dx / JOY_RADIUS
  joy.y = dy / JOY_RADIUS
  updateKnob(dx, dy)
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

/* 摇杆贴着游戏画面的左下角摆放：画面大小随窗口变化，所以位置跟着画布算 */
function placeJoystick () {
  const canvas = document.querySelector('#game-container canvas')
  if (!canvas) return
  const r = canvas.getBoundingClientRect()
  const landscapePhone = window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches
  const portraitPhone = window.matchMedia('(orientation: portrait) and (max-width: 720px)').matches
  const size = portraitPhone ? 120 : landscapePhone ? 104 : 96
  const inset = 14

  if (portraitPhone) {
    // 手机竖屏：画布只有 16:9 的一小条，摇杆挪到画面下方的空白处，别压住房间
    joyZone.style.left = `${r.left + 20}px`
    joyZone.style.top = `${r.bottom + 40}px`
  } else {
    joyZone.style.left = `${r.left + inset}px`
    joyZone.style.top = `${r.bottom - size - inset}px`
  }
  joyZone.style.width = `${size}px`
  joyZone.style.height = `${size}px`

  // 摇杆行程按实际大小算，滑块不会跑出圆环
  const knob = joyKnob.getBoundingClientRect().width || 44
  JOY_RADIUS = Math.max(16, (size - knob) / 2)
}

placeJoystick()
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => requestAnimationFrame(placeJoystick)).observe(document.getElementById('game-container'))
}
window.addEventListener('resize', () => requestAnimationFrame(placeJoystick))
setTimeout(placeJoystick, 300)

/* ---------------- 对外控制接口 ---------------- */
window.__cottage = {
  doAction: (a) => {
    const scene = game.scene.getScenes(true).find((s) => typeof s.triggerAction === 'function')
    if (scene) scene.triggerAction(a)
  }
}
