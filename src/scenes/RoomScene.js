import Phaser from 'phaser'
import BaseScene from './BaseScene.js'
import { SPAWN } from '../data.js'

/** 后墙墙脚（墙 0–238）、前墙墙裙上沿、门槛开口左右边界（开口和墙裙同高，不挡人） */
const WALL = 238
const FRONT = 500
const DOOR_X1 = 531
const DOOR_X2 = 640

/**
 * 猫狗：默认趴在窝里（底图上的窝是空的，用趴窝贴片盖上去）。
 * 有人走近或点了窝：站起来叫两声，然后在地板上到处溜达；再点一下窝才走回去趴下。
 * home：站起来时脚底的位置；nest：窝的中心，用来判断人离得近不近。
 */
const PETS = [
  {
    id: 'cat', stand: 'cat-stand', sleepKey: 'cat-sleep-patch',
    sleepAt: { x: 750, y: 415 }, sleepDepth: 440,
    home: { x: 788, y: 466 }, nest: { x: 786, y: 428 },
    calls: ['喵～', '喵呜～喵～']
  },
  {
    id: 'dog', stand: 'dog-stand', sleepKey: 'dog-sleep-patch',
    sleepAt: { x: 840, y: 370 }, sleepDepth: 472,
    home: { x: 882, y: 476 }, nest: { x: 880, y: 438 },
    calls: ['汪！', '汪汪！']
  }
]
/** 猫狗溜达的速度（像素 / 秒）和会去的地板上的点（都避开家具） */
const PET_SPEED = 95
const ROAM = [
  [700, 445], [660, 330], [600, 420], [480, 445], [380, 420], [300, 470],
  [450, 330], [250, 330], [705, 378], [880, 382], [560, 330], [330, 440]
]
/** 人离窝多近猫狗会醒、走远到多远以后下次靠近才会再醒 */
const PET_WAKE_DIST = 100
const PET_REARM_DIST = 170
const BUBBLE_FONT = '"PingFang SC", "Microsoft YaHei", sans-serif'

/**
 * 室内小屋：整间房是一张画好的场景图（正面平视的娃娃屋剖面），
 * 家具不一件件拼，只在上层放：
 *  - 看不见的碰撞区（家具占地、后墙、左右边框、前墙墙裙）
 *  - 点击区（走到跟前再互动）
 *  - 躺床 / 坐书桌椅 / 坐梳妆台圆凳时盖上去的姿势贴片，以及会醒、会溜达的猫狗
 * 人物按家具比例缩小：身高大约只比书桌高一点。
 */
export default class RoomScene extends BaseScene {
  constructor () {
    super('RoomScene')
    this.area = 'room'
    this.actorScale = 0.9
    this.defaultSpawn = SPAWN.roomStart
    this.npcSpawn = { x: 445, y: 410, dir: 'left' }
    this.sceneAssets = [
      'room', 'sleep-patch', 'sit-patch', 'stool-patch',
      'cat-sleep-patch', 'dog-sleep-patch', 'cat-stand', 'dog-stand'
    ]
  }

  init (data) {
    super.init(data)
    this.petsAwake = false
    this.petsReturning = false
    this.petArmed = true
    this.awakeAt = 0
  }

  buildWorld () {
    this.add.image(480, 270, 'room').setDepth(0)

    // ---- 桌上的信和礼盒（画在底图里）：点击区的 x/y 是中心点，只占桌面那一小块 ----
    // 走近的位置在椅子左右两侧的桌前；站得比椅子脚再低一些，
    // 这样从另一侧横着走过来时身体不会蹭到椅子被挡住
    // 桌上只有一封信（红蜡封那封），对应一块点击区
    this.addHitZone(459, 204, 28, 24, 'letter').setData('approach', { x: 425, y: 336 })
    this.addHitZone(543, 192, 46, 34, 'gift').setData('approach', { x: 575, y: 336 })

    // ---- 贴墙挂着的：挂画、窗、梳妆镜（站位都在椅子脚以下那一行，横着走过来不挡） ----
    this.addHitZone(326, 115, 74, 64, 'painting').setData('approach', { x: 326, y: 338 })
    this.addHitZone(487, 100, 200, 130, 'window').setData('approach', { x: 481, y: 338 })
    this.addHitZone(893, 209, 52, 88, 'vanity').setData('approach', { x: 880, y: 384 })

    // ---- 能坐能躺的：床、书桌椅、梳妆台圆凳（sitRect 是占地范围，决定站到哪一面跟前） ----
    // 点击区从家具顶一直到脚下方一点，整件家具点哪儿都算：
    // 床 33–183 × 167–390，木椅 456–536 × 214–318，圆凳 763–822 × 284–356
    this.addHitZone(108, 278, 150, 226, 'sleep')
      .setData('sitRect', { x1: 33, y1: WALL, x2: 183, y2: 390 })
    this.addHitZone(496, 266, 80, 104, 'rest')
      .setData('sitRect', { x1: 456, y1: 214, x2: 536, y2: 318 })
    this.addHitZone(792, 322, 62, 76, 'stool')
      .setData('sitRect', { x1: 763, y1: 284, x2: 822, y2: 356 })

    // ---- 右侧：书柜、梳妆台、猫狗窝 ----
    this.addHitZone(693, 172, 130, 214, 'bookshelf').setData('approach', { x: 694, y: 304 })
    this.addHitZone(878, 298, 104, 146, 'vanity').setData('approach', { x: 880, y: 384 })
    // 宠物区本身是障碍物，站位放在猫窝左侧的空地上
    this.addHitZone(836, 440, 192, 96, 'cat').setData('approach', { x: 712, y: 446 })

    // ---- 碰撞：家具占地（画面上不可见） ----
    this.addObstacle(33, WALL, 183, 390, 'sleep') // 床
    this.addObstacle(195, WALL, 275, 275) // 床头柜
    this.addObstacle(392, WALL, 612, 289) // 书桌（左端与左侧窗帘齐平）
    this.addObstacle(456, 214, 536, 318, 'rest') // 椅子
    this.addObstacle(626, WALL, 760, 279) // 书柜
    this.addObstacle(758, 222, 826, 286) // 藤篮
    this.addObstacle(824, WALL, 932, 368) // 梳妆台（整体下移 12px 后脚在 371，碰撞略收以免和猫窝之间站不下）
    this.addObstacle(763, 284, 822, 356, 'stool') // 圆凳
    this.addObstacle(740, 392, 932, 488) // 猫窝、狗窝、食盆和毛线球
    this.addObstacle(28, 466, 100, 498) // 盆栽
    this.addObstacle(120, 466, 204, 498) // 洒水壶

    // ---- 四周：后墙、左右木边框、前墙墙裙（门槛开口处留口） ----
    this.setWalkBounds(14, WALL, 946, 496)
    this.addObstacle(0, 0, 960, WALL)
    this.addObstacle(0, 0, 14, 540)
    this.addObstacle(946, 0, 960, 540)
    this.addObstacle(0, FRONT, DOOR_X1, 540)
    this.addObstacle(DOOR_X2, FRONT, 960, 540)

    // 底部正中的门槛开口：往下走进门就出门去海滩
    this.addDoor({
      x1: DOOR_X1, y1: 450, x2: DOOR_X2, y2: FRONT, dir: 'down',
      scene: 'BeachScene', spawn: SPAWN.beachFromDoor
    })

    // 坐 / 躺：贴片是整间房图上“人物坐好 / 躺好”的那一块，按原位置盖回去
    this.actionHook = (action) => {
      if (action === 'rest') {
        this.occupy({ key: 'sit-patch', x: 440, y: 120, ox: 0, oy: 0, scale: 1 }, null, { x: 496, y: 342 }, 5)
      } else if (action === 'sleep') {
        this.occupy({ key: 'sleep-patch', x: 58, y: 181, ox: 0, oy: 0, scale: 1 }, null, { x: 110, y: 414 }, 5)
      } else if (action === 'stool') {
        this.occupy({ key: 'stool-patch', x: 720, y: 120, ox: 0, oy: 0, scale: 1 }, null, { x: 792, y: 380 }, 5)
      } else if (action === 'cat') {
        this.wakePets()
      } else if (action === 'catHome') {
        this.petsGoHome()
      }
    }

    this.buildPets()
  }

  /** 猫狗醒着的时候点窝，是让它们回去睡，换一套说法 */
  interactWith (action) {
    if (action === 'cat' && this.petsAwake && this.time.now - this.awakeAt > 2500) action = 'catHome'
    super.interactWith(action)
  }

  update () {
    super.update()
    this.updatePets()
  }

  /* ---------------- 猫狗 ---------------- */
  buildPets () {
    this.pets = PETS.map((def) => {
      const p = { ...def, state: 'sleep', bubble: null, timers: [] }
      p.sleepImg = this.add.image(def.sleepAt.x, def.sleepAt.y, def.sleepKey)
        .setOrigin(0, 0).setDepth(def.sleepDepth)
      p.img = this.add.image(def.home.x, def.home.y, def.stand).setOrigin(0.5, 1).setVisible(false)
      return p
    })
  }

  petLater (p, ms, fn) {
    p.timers.push(this.time.delayedCall(ms, fn))
  }

  clearPetTimers (p) {
    p.timers.forEach((t) => t.remove(false))
    p.timers = []
    this.petQuiet(p)
  }

  /** 每帧：人走到窝跟前猫狗自己醒；回窝以后要等人走远，下次靠近才会再醒 */
  updatePets () {
    if (!this.player || !this.pets || this.switching) return
    const pl = this.player
    const near = Math.min(...this.pets.map((q) =>
      Phaser.Math.Distance.Between(pl.x, pl.y, q.nest.x, q.nest.y)))
    if (!this.petsAwake && !this.petsReturning) {
      if (this.petArmed) {
        // 点着窝走过来时，到了跟前由互动本身触发，这里不抢先
        if (near < PET_WAKE_DIST && !this.isOccupying() && !this.pendingAction) this.wakePets()
      } else if (near > PET_REARM_DIST) {
        this.petArmed = true
      }
    }
    // 气泡跟着猫狗走
    this.pets.forEach((q) => {
      if (q.bubble) q.bubble.setPosition(q.img.x, q.img.y - q.img.displayHeight - 6)
    })
  }

  wakePets () {
    if (this.petsAwake || this.switching) return
    this.petsAwake = true
    this.petsReturning = false
    this.petArmed = false
    this.awakeAt = this.time.now
    this.pets.forEach((p, i) => {
      this.clearPetTimers(p)
      this.tweens.killTweensOf(p.img)
      p.img.setScale(1).setAngle(0)
      p.state = 'call'
      // 两只一前一后地醒，错开一点更自然
      this.petLater(p, i * 380, () => this.petCall(p))
    })
  }

  /** 站起来，蹦一下叫一声，隔一会儿再叫一声，然后开始溜达 */
  petCall (p) {
    if (p.state !== 'call') return
    p.sleepImg.setVisible(false)
    p.img.setVisible(true).setPosition(p.home.x, p.home.y).setAlpha(1)
    this.sortDepth(p.img)
    this.petBark(p, p.calls[0])
    this.petLater(p, 950, () => { if (p.state === 'call') this.petBark(p, p.calls[1]) })
    this.petLater(p, 1900, () => {
      if (p.state !== 'call') return
      p.state = 'roam'
      this.petWander(p)
    })
  }

  petBark (p, text) {
    this.tweens.add({ targets: p.img, y: p.img.y - 7, duration: 140, yoyo: true, ease: 'Sine.out' })
    this.petSay(p, text, 720)
  }

  /** 头顶的小对话气泡 */
  petSay (p, text, ms) {
    this.petQuiet(p)
    const t = this.add.text(0, 0, text, {
      fontFamily: BUBBLE_FONT, fontSize: '15px', fontStyle: 'bold', color: '#6a4428'
    }).setOrigin(0.5, 1).setPosition(0, -13)
    const w = t.width + 18
    const h = t.height + 12
    const g = this.add.graphics()
    g.fillStyle(0xfff8ec, 0.97)
    g.fillRoundedRect(-w / 2, -h - 6, w, h, 9)
    g.fillTriangle(-6, -7, 6, -7, 0, 2)
    g.lineStyle(1.5, 0xe3c9a4, 1)
    g.strokeRoundedRect(-w / 2, -h - 6, w, h, 9)
    const c = this.add.container(p.img.x, p.img.y - p.img.displayHeight - 6, [g, t])
      .setDepth(960).setAlpha(0)
    this.tweens.add({ targets: c, alpha: 1, duration: 120 })
    p.bubble = c
    this.petLater(p, ms, () => { if (p.bubble === c) this.petQuiet(p) })
  }

  petQuiet (p) {
    const c = p.bubble
    p.bubble = null
    if (!c) return
    this.tweens.add({
      targets: c, alpha: 0, duration: 140,
      onComplete: () => c.destroy()
    })
  }

  /** 走到某个点（贴图默认朝左，往右走就水平翻转）；走的时候身子一颠一颠的 */
  petMoveTo (p, to, done) {
    const from = { x: p.img.x, y: p.img.y }
    if (Math.abs(to.x - from.x) > 3) p.img.setFlipX(to.x > from.x)
    const dist = Phaser.Math.Distance.Between(from.x, from.y, to.x, to.y)
    this.tweens.add({
      targets: p.img, scaleY: 0.93, duration: 150, yoyo: true, repeat: -1, ease: 'Sine.inOut'
    })
    this.tweens.add({
      targets: p.img, x: to.x, y: to.y,
      duration: Math.max(200, (dist / PET_SPEED) * 1000), ease: 'Sine.inOut',
      onUpdate: () => this.sortDepth(p.img),
      onComplete: () => {
        this.tweens.killTweensOf(p.img, 'scaleY')
        p.img.setScale(1)
        this.sortDepth(p.img)
        if (done) done()
      }
    })
  }

  /** 溜达：随便挑一个离现在远一点的地板上的点走过去，歇一会儿再走 */
  petWander (p) {
    if (p.state !== 'roam' || this.switching) return
    const opts = ROAM.filter(([x, y]) => Phaser.Math.Distance.Between(x, y, p.img.x, p.img.y) > 90)
    const [x, y] = Phaser.Utils.Array.GetRandom(opts)
    this.petMoveTo(p, { x: x + Phaser.Math.Between(-14, 14), y: y + Phaser.Math.Between(-8, 8) }, () => {
      if (p.state !== 'roam') return
      this.petLater(p, Phaser.Math.Between(450, 1500), () => this.petWander(p))
    })
  }

  /** 回窝：各自走回自己的窝，到了趴下 */
  petsGoHome () {
    if (!this.petsAwake) return
    this.petsAwake = false
    this.petsReturning = true
    this.pets.forEach((p) => {
      this.clearPetTimers(p)
      this.tweens.killTweensOf(p.img)
      p.img.setScale(1)
      p.state = 'return'
      this.petMoveTo(p, p.home, () => {
        p.state = 'sleep'
        p.img.setVisible(false)
        p.sleepImg.setVisible(true)
        if (this.pets.every((q) => q.state === 'sleep')) this.petsReturning = false
      })
    })
  }
}
