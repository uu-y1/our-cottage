import Phaser from 'phaser'
import {
  GAME_W, GAME_H, MOVE_SPEED, NPC_GAP, npcSpeed, INTERACT_DIST, DIALOGUES, CARDS
} from '../data.js'

/**
 * 场景公共基类：室内与海滩共用同一套移动、转身、跟随、互动与门切换逻辑。
 * 角色图集：每张 4 列（正面 / 左侧 / 背面 / 右侧）× 3 行（待机 / 迈步A / 迈步B），
 * 单帧 160×160，脚底在第 150 像素处。
 */
const FRAME = 160
const FOOT = 150
const SCALE = 0.6
const ACTORS = ['heroine', 'boy']
const DIR_COL = { down: 0, left: 1, up: 2, right: 3 }
const ZERO_JOY = { x: 0, y: 0 }
/** 荡秋千：坐上座板时脚底在吊绳坐标系里的纵坐标、下来后站到的纵坐标 */
/** 坐在秋千上时，坐姿图的脚底在座板容器里的位置（座板下沿再往下一点，小腿垂在板下） */
/** 卡片配图的纹理名：取文件名去掉后缀（content.js 里 image 写的是带后缀的文件名） */
const cardTexKey = (file) => String(file).replace(/\.[^.]+$/, '')
const SWING_SIT_Y = 104
const SWING_EXIT_Y = 452
const NPC_SWING_Y = 106
/** 秋千前后摆动的最大角度（弧度，约 35°） */
const SWING_MAX_ANGLE = 0.61
/** 坐姿图：正面坐姿，小腿自然垂下 */
const SIT_KEYS = { heroine: 'sit-girl', boy: 'sit-boy' }

export default class BaseScene extends Phaser.Scene {
  constructor (key) {
    super(key)
    this.walkTarget = null
    this.interactables = []
    this.doors = []
    this.obstacleRects = []
    this.switching = false
    this.doorArmed = false
    this._detoured = false
    this._detourCount = 0
    this._detourAt = null
    this.swinging = false
    this.swingLeaving = false
  }

  init (data) {
    this.spawn = data && data.spawn ? data.spawn : null
    this.switching = false
    this.swinging = false
    this.swingLeaving = false
    this.swingSeat = null
    this.swingSitters = []
    this.npcSeated = false
    this.npcTarget = null
    this.npcGhost = false
    this.seated = false
    this.seatImages = []
    this.seatExit = null
    this.npcSeatSpot = null
    this.touchArmed = true
    this.lastSeatBlock = null
    this.walkTarget = null
    this.interactables = []
    this.doors = []
    this.obstacleRects = []
    this.pendingAction = null
    this._walkT0 = 0
    this.cardOpen = false
    this.cardObj = null
    this.doorIntent = false
    // 从门进来时先不触发门，离开门口一段距离后才重新生效
    this.doorArmed = !this.spawn
  }

  preload () {
    // 记录加载失败的资源，手机上排查白屏用
    this.load.on('loaderror', (file) => {
      window.__fail = window.__fail || []
      window.__fail.push((file && (file.key || file.src)) || 'unknown')
    })

    /* 图片在 main.js 里已经用浏览器原生 Image 预加载好了（iOS 上 Phaser 的
       加载器会卡住），这里直接把 Image 注册成纹理；万一预加载没跑到，才退回
       用 Phaser 自己的加载器。 */
    const imgs = window.__imgs || {}
    const want = (key, file, sheet) => {
      if (this.textures.exists(key)) return
      const img = imgs[key]
      if (img) {
        if (sheet) {
          this.textures.addSpriteSheet(key, img, { frameWidth: FRAME, frameHeight: FRAME })
        } else {
          this.textures.addImage(key, img)
        }
      } else if (sheet) {
        this.load.spritesheet(key, `assets/${file}`, { frameWidth: FRAME, frameHeight: FRAME })
      } else {
        this.load.image(key, `assets/${file}`)
      }
    }

    ACTORS.forEach((key) => want(key, `${key}-sheet.png`, true))
    this.sceneAssets.forEach((key) => want(key, `${key}.${key === 'beach' ? 'jpg' : 'png'}`, false))
    Object.values(SIT_KEYS).forEach((key) => want(key, `${key}.png`, false))
    // 信件 / 礼盒展示页配图（文件名在 src/content.js 里配置）
    Object.values(CARDS).forEach((card) => want(cardTexKey(card.image), card.image, false))
  }

  create () {
    this.ensureAnims()
    this.physics.world.setBounds(0, 0, GAME_W, GAME_H)
    this.cameras.main.setBounds(0, 0, GAME_W, GAME_H)

    this.buildWorld()

    const s = this.spawn || this.defaultSpawn
    this.player = this.makeActor('heroine', s.x, s.y, s.dir)
    this.obstacleRects.forEach((r) => this.physics.add.collider(this.player, r))
    this.npc = this.makeActor('boy', this.npcSpawn.x, this.npcSpawn.y, this.npcSpawn.dir)
    // 同伴也绕不开家具；离得太远时临时关闭，让他直接穿过来追上（见 followNpc）
    this.npcColliders = this.obstacleRects.map((r) => this.physics.add.collider(this.npc, r))
    // 只有人物本体（头到脚）可以点，图框四周的透明区域不算，免得挡住身后的家具
    this.npc.setInteractive(new Phaser.Geom.Rectangle(50, 30, 60, 120), Phaser.Geom.Rectangle.Contains, true)
    this.npc.on('pointerdown', () => {
      this._interactHit = true
      if (this.cardOpen) { this.closeCard(); return }
      if (this.isOccupying()) {
        this.leaveSeat()
        return
      }
      this.approachAndDo('npc', this.npc)
    })
    this.interactables.push({ sprite: this.npc, action: 'npc' })

    this.createDialogueBox()
    this.setupInput()
    this.cameras.main.fadeIn(240, 24, 16, 12)
  }

  /** 子类实现：背景、可行走范围、障碍、物件与门 */
  buildWorld () {}

  /* ---------------- 动画 ---------------- */
  ensureAnims () {
    if (this.anims.exists('heroine-walk-down')) return
    ACTORS.forEach((who) => {
      Object.entries(DIR_COL).forEach(([dir, c]) => {
        this.anims.create({
          key: `${who}-idle-${dir}`,
          frames: [{ key: who, frame: c }]
        })
        this.anims.create({
          key: `${who}-walk-${dir}`,
          // 迈步A → 站立 → 迈步B → 站立；9fps 时每步约 40px，和 124px 身高更匹配，不会显得“飘”
          frames: [4 + c, c, 8 + c, c].map((f) => ({ key: who, frame: f })),
          frameRate: 9,
          repeat: -1
        })
      })
    })
  }

  makeActor (who, x, y, dir) {
    const s = this.physics.add.sprite(x, y, who, 0)
    s.setOrigin(0.5, FOOT / FRAME)
    s.setScale(this.actorScale || SCALE)
    s.body.setSize(44, 22).setOffset((FRAME - 44) / 2, FOOT - 22)
    s.setCollideWorldBounds(true)
    s.dir = dir || 'down'
    s.play(`${who}-idle-${s.dir}`)
    this.sortDepth(s)
    return s
  }

  /** 按脚底纵坐标排序，角色之间、角色与家具之间都能正确前后遮挡 */
  sortDepth (obj) {
    obj.setDepth(Math.round(obj.y))
    return obj
  }

  face (actor, who, vx, vy) {
    const moving = Math.abs(vx) > 2 || Math.abs(vy) > 2
    if (moving) {
      actor.dir = Math.abs(vx) > Math.abs(vy)
        ? (vx > 0 ? 'right' : 'left')
        : (vy > 0 ? 'down' : 'up')
    }
    const key = `${who}-${moving ? 'walk' : 'idle'}-${actor.dir}`
    // Phaser 3.90 没有 anims.currentKey，要用 currentAnim.key，否则每帧都重播、走路永远停在第一帧
    if (!actor.anims.currentAnim || actor.anims.currentAnim.key !== key) actor.play(key)
    this.sortDepth(actor)
  }

  /* ---------------- 场景搭建工具 ---------------- */
  setWalkBounds (x1, y1, x2, y2) {
    this.physics.world.setBounds(x1, y1, x2 - x1, y2 - y1)
    this.walkB = { x1, y1, x2, y2 }
  }

  /** 把一个落点收进可行走范围（留 6px 余量），避免角色顶着边界走不到 */
  clampWalk (x, y) {
    const b = this.walkB || { x1: 0, y1: 0, x2: GAME_W, y2: GAME_H }
    return { x: Phaser.Math.Clamp(x, b.x1 + 6, b.x2 - 6), y: Phaser.Math.Clamp(y, b.y1 + 6, b.y2 - 6) }
  }

  /** 不可穿行的矩形区域（画面上不可见）；碰撞在角色创建后统一挂上。sit：碰到它时触发的互动 */
  addObstacle (x1, y1, x2, y2, sit) {
    const rect = this.add.rectangle((x1 + x2) / 2, (y1 + y2) / 2, x2 - x1, y2 - y1)
    this.physics.add.existing(rect, true)
    if (sit) rect.setData('sit', sit)
    this.obstacleRects.push(rect)
    return rect
  }

  addObstacles (list) {
    list.forEach((r) => this.addObstacle(r[0], r[1], r[2], r[3]))
  }

  addObject (cfg) {
    const img = this.add.image(cfg.x, cfg.y, cfg.key)
    img.setOrigin(0.5, 1)
    // 只给宽度时按原图比例定高度
    const h = cfg.h ?? cfg.w * img.height / img.width
    img.setDisplaySize(cfg.w, h)
    if (cfg.flip) img.setFlipX(true)
    img.setDepth(cfg.depth ?? Math.round(cfg.y))
    if (cfg.block) {
      const r = this.addObstacle(...cfg.block)
      if (cfg.sit) r.setData('sit', cfg.sit)
    }
    if (cfg.action) {
      // 命中区比图大一圈，方便手指点（往下多留一点，人会习惯点家具的下半部）
      const zone = this.addHitZone(cfg.x, cfg.y - h / 2 + 8, cfg.w, h + 16, cfg.action)
      if (cfg.sit) zone.setData('sitRect', { x1: cfg.block[0], y1: cfg.block[1], x2: cfg.block[2], y2: cfg.block[3] })
    }
    return img
  }

  /** 透明互动命中区 */
  addHitZone (x, y, w, h, action) {
    const zone = this.add.zone(x, y, w, h)
    // zone 的 x/y 是中心点；命中矩形以 zone 左上角为原点（0,0）–(w,h)，即正好铺满这个 zone
    zone.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains)
    zone.on('pointerdown', () => {
      this._interactHit = true
      if (this.cardOpen) { this.closeCard(); return }
      if (this.isOccupying()) {
        // 坐着时点了别的东西：先起身，再走过去；点回自己坐着的那件只是起身
        const sameSeat = this.seatAction === action
        this.leaveSeat()
        if (sameSeat || this.isOccupying()) return
      }
      this.approachAndDo(action, zone)
    })
    this.interactables.push({ sprite: zone, action })
    return zone
  }

  /** 点击物件：在身边直接互动，否则先走到物件正前方再互动 */
  approachAndDo (action, target) {
    if (this.switching || this.swingLeaving || this.isOccupying()) return
    const p = this.player
    const d = this.distTo({ sprite: target, action: target === this.npc ? 'npc' : 'zone' })
    // 能坐能躺的家具：直接走到它正前方、身体贴着它的位置
    const sitRect = target.getData && target.getData('sitRect')
    const stand = target.getData && target.getData('approach')
    if (d <= INTERACT_DIST) {
      if (sitRect) this.seatAction = action
      this.interactWith(action)
      return
    }
    this.pendingAction = action
    this._walkT0 = 0
    this._detourCount = 0
    this._detoured = false
    let standAt
    if (sitRect) {
      // 人在家具侧面时贴着侧面站，别斜着撞家具角
      let tx = Phaser.Math.Clamp(p.x, sitRect.x1 + 20, sitRect.x2 - 20)
      if (p.x > sitRect.x2) tx = Math.min(p.x, sitRect.x2 + 28)
      else if (p.x < sitRect.x1) tx = Math.max(p.x, sitRect.x1 - 28)
      standAt = [tx, sitRect.y2 + 24]
    } else {
      standAt = stand
        ? [stand.x, stand.y]
        : [target.x, target.y + (target.height || 0) / 2 + 56]
    }
    this.walkTarget = this.clampWalk(...standAt)
  }

  /**
   * 点击行走被家具挡住：绕路。
   * 同一个位置只绕一次；绕出来以后在别处又被挡住，可以再绕。
   * 目标几乎在正上 / 正下方：先往空的一侧横移 110px，再走向目标；
   * 目标在下方：先竖着下到目标那一行，再横着走过去（家具正前方的地面通常是空的）；
   * 目标和自己在同一行左右：先往下挪一行再横着走（斜着走容易擦到家具脚）；
   * 其余：先横着走到目标所在的列，再竖着走过去。
   */
  detour (target) {
    const p = this.player
    if (this._detoured && this._detourAt &&
      Phaser.Math.Distance.Between(p.x, p.y, this._detourAt.x, this._detourAt.y) < 40) return false
    if (this._detourCount >= 4) return false
    this._detourCount++
    this._detoured = true
    this._detourAt = { x: p.x, y: p.y }
    let first
    const inDoorway = this.doors.some((d) => d.dir === 'down' && p.x > d.x1 && p.x < d.x2 && p.y > d.y1)
    if (inDoorway && target.y < p.y) {
      // 站在门洞里往上走：先直着走出门口，再横着走，免得斜着撞门柱
      first = { x: p.x, y: target.y }
    } else if (Math.abs(target.x - p.x) < 40) {
      first = { x: Phaser.Math.Clamp(p.x + (p.x < 480 ? 110 : -110), 40, 920), y: p.y }
    } else if (Math.abs(target.y - p.y) < 24) {
      first = { x: p.x, y: p.y + 40 }
    } else if (target.y > p.y) {
      first = { x: p.x, y: target.y }
    } else {
      first = { x: target.x, y: p.y }
    }
    this.walkQueue = [target]
    this.walkTarget = first
    this._walkT0 = 0
    return true
  }

  /** 到物件矩形的距离（角色本身按中心点算） */
  distTo (item) {
    const p = this.player
    const s = item.sprite
    if (item.action === 'npc' || !s.width || !s.input || !s.input.hitArea) {
      return Phaser.Math.Distance.Between(p.x, p.y, s.x, s.y)
    }
    const halfW = (s.input.hitArea.width || 0) / 2
    const halfH = (s.input.hitArea.height || 0) / 2
    const dx = Math.max(0, Math.abs(p.x - s.x) - halfW)
    const dy = Math.max(0, Math.abs(p.y - s.y) - halfH)
    return Math.hypot(dx, dy)
  }

  /** 到达或走不到时，结算“走过去再互动” */
  settlePending (reached) {
    if (!this.pendingAction) return
    const action = this.pendingAction
    this.pendingAction = null
    const matched = this.interactables.find((item) => item.action === action)
    if (reached || (matched && this.distTo(matched) <= INTERACT_DIST + 14)) {
      if (matched && matched.sprite.getData && matched.sprite.getData('sitRect')) this.seatAction = action
      this.interactWith(action)
    } else {
      this.showDialogue(this.remoteHint(action))
    }
  }

  addDoor (door) {
    this.doors.push(door)
  }

  /* ---------------- 输入 ---------------- */
  setupInput () {
    this.keys = this.input.keyboard.addKeys('w,a,s,d,left,right,up,down,e')
    this.keys.e.on('down', () => this.interactNearest())

    // 物件自己的点击先处理（_interactHit 置位）：同一次点击不能再当成“点画面下秋千”
    this.input.on('pointerdown', (pointer) => {
      if (this._interactHit) {
        this._interactHit = false
        return
      }
      if (this.cardOpen) { this.closeCard(); return }
      if (this.swingLeaving) return
      if (this.isOccupying()) {
        this.leaveSeat()
        return
      }
      this.walkTarget = { x: pointer.worldX, y: pointer.worldY }
      this.walkQueue = null
      this._detourCount = 0
      this._detoured = false
      // 点的是门洞本身：走到门口就出去
      this.doorIntent = this.doors.some((d) =>
        pointer.worldX >= d.x1 && pointer.worldX <= d.x2 && pointer.worldY >= d.y1 && pointer.worldY <= d.y2 + 60)
    })
  }

  /* ---------------- 互动 ---------------- */
  nearestInteractable () {
    let best = null
    let bestDist = INTERACT_DIST
    this.interactables.forEach((item) => {
      const d = this.distTo(item)
      if (d <= bestDist) { bestDist = d; best = item }
    })
    return best
  }

  interactNearest () {
    if (this.cardOpen) { this.closeCard(); return }
    const nearest = this.nearestInteractable()
    if (nearest) this.interactWith(nearest.action)
    else this.showDialogue('再走近一点，就可以和身边的人或物件互动啦。')
  }

  /** 底部按钮入口 */
  triggerAction (action) {
    if (this.switching) return
    const matched = this.interactables.find((item) => item.action === action)
    if (!matched) return
    if (this.distTo(matched) <= INTERACT_DIST) this.interactWith(action)
    else this.showDialogue(this.remoteHint(action))
  }

  remoteHint (action) {
    const map = {
      rest: '走到椅子旁边再坐下休息吧。',
      sleep: '走到床边就可以道晚安啦。',
      stool: '走到梳妆台前的圆凳旁边再坐下吧。',
      letter: '先走到信件旁边再来读吧。',
      gift: '先走到礼物旁边再来拆吧。',
      swing: '先走到秋千前面再坐上去吧。',
      cat: '先走到猫窝和小狗旁边再看看它们吧。',
      painting: '先走到挂画下面再抬头看看吧。',
      window: '先走到窗前再往外看吧。',
      bookshelf: '先走到书柜旁边再看看吧。',
      vanity: '先走到梳妆台旁边再照镜子吧。',
      cabin: '走回左边木屋门口就能进屋啦。',
      lantern: '先走到提灯旁边再点亮它吧。',
      npc: '走到同伴身边再聊天吧。'
    }
    return map[action] || '再走近一点就可以互动啦。'
  }

  interactWith (action) {
    this.walkTarget = null
    this.pendingAction = null
    this.hideDialogue()
    // 信件、礼盒：弹出独立展示页
    if (CARDS[action]) {
      this.showCard(CARDS[action])
      return
    }
    const pool = DIALOGUES[action]
    if (!pool) return
    const text = pool[Phaser.Math.Between(0, pool.length - 1)]
    this.showDialogue(text)
    // 子类可挂钩子：例如海滩在对话后让角色坐上秋千
    if (this.actionHook) this.actionHook(action)
  }

  /* ---------------- 荡秋千 ---------------- */
  /**
   * 座板容器以横梁为原点（挂点在 0,0），旋转容器即为摆动。
   * 坐上去的角色本体隐藏并停用碰撞，换成坐在座板上的正面像；正面像排在座板后面，
   * 座板挡住大腿、小腿露在座板下方，像坐着晃腿。
   */
  swingSit (seat, who, y) {
    // 坐姿图排在座板前面：人坐在板上，裙摆和垂下的小腿挡在座板之前
    const img = this.add.image(0, y, SIT_KEYS[who]).setOrigin(0.5, 1)
    seat.add(img)
    this.swingSitters.push({ img, seat })
    return img
  }

  /** 登记一块座板的起摆方向（1 = 先朝镜头荡，-1 = 先往远处荡） */
  swingStart (seat, side) {
    this.tweens.killTweensOf(seat)
    seat.setAngle(0).setScale(1)
    seat.setData({ swingSide: side, swingT0: this.time.now })
  }

  /**
   * 每帧更新摆动。正面视角下秋千是朝着镜头 / 远离镜头荡的，所以不用左右旋转，
   * 而是让吊绳在纵深里前后摆：荡向镜头时座板变低、略微变大，荡远时升高、略微变小。
   * 整段摆动共用一个时钟，左右两块座板严格一前一后，两人不会碰到一起。
   */
  updateSwing () {
    const now = this.time.now
    const ramp = Math.min(1, (now - this.swingT0) / 1600)
    const wave = Math.sin(((now - this.swingT0) / 1000) * (2 * Math.PI) / 2.6)
    this.swingSitters.forEach(({ seat }) => {
      const local = Math.min(1, (now - seat.getData('swingT0')) / 1200)
      const th = SWING_MAX_ANGLE * ramp * local * wave * seat.getData('swingSide')
      seat.setScale(1 + 0.12 * Math.sin(th), Math.cos(th))
    })
  }

  /** 玩家坐上秋千（同伴随后走过来坐另一块座板） */
  sitOnSwing (seat, sit = {}) {
    if (this.swinging || this.switching) return
    this.swinging = true
    this.swingSeat = seat
    const p = this.player
    p.body.enable = false
    p.body.setVelocity(0, 0)
    p.setVisible(false)
    this.walkTarget = null
    this.pendingAction = null
    this.swingT0 = this.time.now
    this.swingSit(seat, 'heroine', sit.y || SWING_SIT_Y)
    this.swingStart(seat, 1)
  }

  /** 同伴坐上另一块座板 */
  npcSitOnSwing (seat) {
    if (!this.swinging || this.swingLeaving || this.npcSeated) return
    const n = this.npc
    n.body.enable = false
    n.body.setVelocity(0, 0)
    n.setVisible(false)
    this.npcSeated = true
    this.swingSit(seat, 'boy', NPC_SWING_Y)
    this.swingStart(seat, -1)
  }

  /** 目前有人坐着的座板（去重），至少包含玩家那块 */
  swingSeatsInUse () {
    const list = this.swingSitters.map((s) => s.seat)
    if (this.swingSeat && !list.includes(this.swingSeat)) list.push(this.swingSeat)
    return list
  }

  /** 从秋千上下来：座板先荡回原位，再让角色出现在秋千前面 */
  leaveSwing () {
    if (!this.swinging || this.swingLeaving) return
    this.swinging = false
    this.swingLeaving = true
    this.npcTarget = null
    this.npcGhost = false
    this.npc.body.setVelocity(0, 0)
    const seats = this.swingSeatsInUse()
    seats.forEach((s) => this.tweens.killTweensOf(s))
    this.tweens.add({
      targets: seats,
      angle: 0,
      scaleX: 1,
      scaleY: 1,
      duration: 260,
      ease: 'Sine.out',
      onComplete: () => {
        this.swingSitters.forEach(({ img }) => img.destroy())
        this.swingSitters = []
        const p = this.player
        const px = this.swingSeat.x + 30
        p.setPosition(px, SWING_EXIT_Y)
        p.body.enable = true
        p.body.reset(px, SWING_EXIT_Y)
        p.setVisible(true)
        p.dir = 'down'
        this.face(p, 'heroine', 0, 0)
        if (this.npcSeated) {
          this.npcSeated = false
          const n = this.npc
          const nx = this.npcSwingSeat ? this.npcSwingSeat.x : px - 60
          const ny = SWING_EXIT_Y + 8
          n.setPosition(nx, ny)
          n.body.enable = true
          n.body.reset(nx, ny)
          n.setVisible(true)
          this.face(n, 'boy', 0, 0)
        }
        this.swingLeaving = false
      }
    })
  }

  /** 让同伴先走到指定位置，到了再执行 after（例如走过去坐上秋千） */
  sendNpcTo (x, y, after) {
    const t = this.clampWalk(x, y)
    this.npcTarget = { x: t.x, y: t.y, after, t0: 0, ax: 0, ay: 0 }
  }

  /* ---------------- 坐到家具上（椅子 / 沙发 / 床） ---------------- */
  /**
   * 每帧检查：玩家身体紧贴着可坐的家具，并且正朝它走，就算“接触”，直接坐下或躺下。
   * 只是贴着边路过（没有朝它走）不会触发。
   */
  checkSeatTouch () {
    if (!this.touchArmed || this.isOccupying() || this.switching) return
    const k = (this.actorScale || SCALE) / SCALE // 身体半宽 22、半高 11 按角色缩放
    const p = this.player
    const cx = p.x
    const cy = p.y - 11 * k // 身体中心（脚底在 p.y）
    const v = p.body.velocity
    for (const r of this.obstacleRects) {
      if (!r.getData('sit')) continue
      // 点击行走途中：目的地不是这件家具时，路过它不坐下，免得半路被截走
      if (this.walkTarget && this.pendingAction !== r.getData('sit')) continue
      const gapX = r.width / 2 + 24 * k - Math.abs(cx - r.x)
      const gapY = r.height / 2 + 13 * k - Math.abs(cy - r.y)
      if (gapX < 0 || gapY < 0) continue
      // 只认离得最近的那一面，而且得是顺着这一面走过来：
      // 人在家具下方时只有竖直往上顶才算碰到，斜着路过或从下方横着走（像走过书桌前的椅子）不会坐下
      const up = Math.abs(v.y) > Math.abs(v.x)
      const toward = gapY <= gapX
        ? up && v.y * Math.sign(r.y - cy) > 30
        : !up && v.x * Math.sign(r.x - cx) > 30
      if (toward) {
        this.touchSit(r)
        return
      }
    }
  }

  /** 走到带 sit 的家具跟前就算接触，直接触发互动 */
  touchSit (rect) {
    if (!this.touchArmed || this.isOccupying() || this.switching) return
    this.lastSeatBlock = rect
    this.walkTarget = null
    this.seatAction = rect.getData('sit')
    this.interactWith(rect.getData('sit'))
  }

  /**
   * 坐下 / 躺下：玩家本体隐藏，换成坐在家具上的图；npcSpot 有值时同伴走过来一起坐。
   * spot: { key, x, y, scale }，x/y 是图的脚底位置；exit 是起身后两人站的位置；depth 决定排在家具前还是后
   */
  occupy (playerSpot, npcSpot, exit, depth) {
    if (this.seated || this.swinging || this.switching) return
    this.seated = true
    this.walkTarget = null
    this.pendingAction = null
    this.seatImages = []
    this.seatExit = exit
    const p = this.player
    p.body.enable = false
    p.body.setVelocity(0, 0)
    p.setVisible(false)
    this.addSeatImage(playerSpot, depth)
    this.npcSeatSpot = npcSpot || null
    if (npcSpot) this.sendNpcTo(npcSpot.x, exit.y + 10, () => this.seatNpc(depth))
  }

  seatNpc (depth) {
    if (!this.seated || !this.npcSeatSpot || this.npcSeated) return
    const n = this.npc
    n.body.enable = false
    n.body.setVelocity(0, 0)
    n.setVisible(false)
    this.npcSeated = true
    this.addSeatImage(this.npcSeatSpot, depth)
  }

  addSeatImage (spot, depth) {
    const img = this.add.image(spot.x, spot.y, spot.key)
      // 默认按脚底定位；贴片类姿势图（ox/oy 为 0）按左上角原位置盖回去
      .setOrigin(spot.ox ?? 0.5, spot.oy ?? 1)
      // 坐姿图按原图 74px 身高画的，角色放大后同比放大；给了 scale 就直接用
      .setScale(spot.scale ?? (this.actorScale || SCALE) / SCALE)
      .setDepth(depth)
    this.seatImages.push(img)
    return img
  }

  /** 起身：两人出现在家具前面；要离开一小段距离后，“碰到就坐”才会重新生效 */
  standUp () {
    if (!this.seated) return
    this.seated = false
    this.seatImages.forEach((i) => i.destroy())
    this.seatImages = []
    this.npcTarget = null
    this.npcGhost = false
    this.npcSeatSpot = null
    const e = this.seatExit
    const p = this.player
    p.setPosition(e.x, e.y)
    p.body.enable = true
    p.body.reset(e.x, e.y)
    p.setVisible(true)
    p.dir = 'down'
    this.face(p, 'heroine', 0, 0)
    const n = this.npc
    if (this.npcSeated) {
      this.npcSeated = false
      const nx = e.nx ?? e.x - 46
      const ny = e.ny ?? e.y + 8
      n.setPosition(nx, ny)
      n.body.enable = true
      n.body.reset(nx, ny)
      n.setVisible(true)
    }
    this.face(n, 'boy', 0, 0)
    this.touchArmed = false
  }

  /** 离开上一次坐的家具足够远之后，重新允许“碰到就坐” */
  rearmTouch () {
    if (this.touchArmed || !this.lastSeatBlock) return
    const r = this.lastSeatBlock
    const p = this.player
    const farX = Math.abs(p.x - r.x) > r.width / 2 + 50
    const farY = Math.abs(p.y - r.y) > r.height / 2 + 44
    if (farX || farY) this.touchArmed = true
  }

  /** 现在正坐在什么东西上（秋千或家具） */
  isOccupying () {
    return this.swinging || this.seated
  }

  /** 从秋千或家具上下来 */
  leaveSeat () {
    if (this.seated) this.standUp()
    else if (this.swinging) this.leaveSwing()
  }

  /* ---------------- 展示页（信件 / 礼盒） ---------------- */
  /**
   * 居中卡片：左侧是信纸或打开的礼盒，右侧是内容文字。
   * 展示期间角色停下，点击任意处合上；合上的那一下点击不会被当成走路。
   */
  showCard (card) {
    this.closeCard()
    const W = 700
    const H = 430
    const cx = GAME_W / 2
    const cy = GAME_H / 2
    const dim = this.add.rectangle(cx, cy, GAME_W, GAME_H, 0x1d1612, 0.66)
      .setDepth(950)
      .setInteractive()
    dim.on('pointerdown', () => {
      this._interactHit = true
      this.closeCard()
    })

    const cont = this.add.container(cx, cy).setDepth(951)
    const paper = this.add.graphics()
    paper.fillStyle(0x3a2a1c, 0.35)
    paper.fillRoundedRect(-W / 2 + 6, -H / 2 + 12, W, H, 20)
    paper.fillStyle(0xfff8ec, 1)
    paper.fillRoundedRect(-W / 2, -H / 2, W, H, 20)
    paper.lineStyle(2, 0xe3c9a4, 1)
    paper.strokeRoundedRect(-W / 2 + 12, -H / 2 + 12, W - 24, H - 24, 12)

    const tex = cardTexKey(card.image)
    const imgW = card.imageW || 270
    const imgH = Math.round(imgW * this.textures.get(tex).getSourceImage().height /
      this.textures.get(tex).getSourceImage().width)
    const img = this.add.image(-W / 2 + 40 + imgW / 2, 8, tex)
      .setDisplaySize(imgW, imgH)

    const font = '"Kaiti SC", STKaiti, KaiTi, FangSong, "Microsoft YaHei", serif'
    const title = this.add.text(20, -H / 2 + 34, card.title, {
      fontFamily: font, fontSize: '30px', fontStyle: 'bold', color: '#8a5a2b'
    })
    const body = this.add.text(20, -H / 2 + 86, card.lines.join('\n'), {
      fontFamily: font, fontSize: '19px', color: '#4a3a2c', lineSpacing: 9, align: 'left'
    })
    const hint = this.add.text(0, H / 2 - 34, '点击任意处合上', {
      fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif', fontSize: '14px', color: '#b09a80'
    }).setOrigin(0.5)

    cont.add([paper, img, title, body, hint])
    cont.setScale(0.92).setAlpha(0)
    this.tweens.add({ targets: cont, scale: 1, alpha: 1, duration: 180, ease: 'Sine.out' })
    this.cardObj = { dim, cont }
    this.cardOpen = true
    // 镜头外的对话框收起，角色定住
    this.walkTarget = null
    this.walkQueue = null
    this.pendingAction = null
    this.npcTarget = null
    this.player.body.setVelocity(0, 0)
    this.npc.body.setVelocity(0, 0)
  }

  closeCard () {
    if (!this.cardOpen) return
    this.cardOpen = false
    const o = this.cardObj
    this.cardObj = null
    if (!o) return
    this.tweens.add({
      targets: o.cont,
      scale: 0.94,
      alpha: 0,
      duration: 120,
      ease: 'Sine.in',
      onComplete: () => { o.cont.destroy(); o.dim.destroy() }
    })
    o.dim.disableInteractive()
  }

  /* ---------------- 对话框 ---------------- */
  createDialogueBox () {
    // 对话框整体靠右一些，把画面左下角让给虚拟摇杆
    const boxW = GAME_W - 190
    const boxX = 170 + boxW / 2
    this.dialogBox = this.add.rectangle(boxX, GAME_H - 52, boxW, 72, 0x2d2521, 0.8)
      .setDepth(900).setAlpha(0)
    this.dialogText = this.add.text(boxX, GAME_H - 52, '', {
      fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: '17px',
      color: '#fff8f0',
      align: 'center',
      wordWrap: { width: boxW - 40 }
    }).setOrigin(0.5).setDepth(901).setAlpha(0)

    this.dialogBox.setInteractive()
    this.dialogBox.on('pointerdown', () => this.hideDialogue())
  }

  showDialogue (text) {
    this.dialogText.setText(text)
    this.dialogBox.setAlpha(1)
    this.dialogText.setAlpha(1)
    if (this.dialogueTimer) this.dialogueTimer.remove(false)
    this.dialogueTimer = this.time.delayedCall(2800, () => this.hideDialogue())
  }

  hideDialogue () {
    this.dialogBox.setAlpha(0)
    this.dialogText.setAlpha(0)
    if (this.dialogueTimer) { this.dialogueTimer.remove(false); this.dialogueTimer = null }
  }

  /* ---------------- 门切换 ---------------- */
  /** 门判定区：以门前地面为准，朝门的方向走进去即切换；只是路过不算，离开一段距离后才重新生效 */
  checkDoors () {
    if (this.switching || !this.doors.length) return
    const p = this.player
    const v = p.body.velocity
    for (const d of this.doors) {
      const inside = p.x >= d.x1 && p.x <= d.x2 && p.y >= d.y1 && p.y <= d.y2
      if (!this.doorArmed) {
        const away = p.x < d.x1 - 50 || p.x > d.x2 + 50 || p.y < d.y1 - 50 || p.y > d.y2 + 50
        if (away) this.doorArmed = true
        continue
      }
      // dir：门朝哪边开，就要基本朝那个方向走进去（down = 往画面下方走，up = 往上走），
      // 斜着路过门口不算；但如果是直接点了门洞（doorIntent），走到门口就出去
      const mostly = d.dir === 'up' ? v.y < -Math.abs(v.x) * 0.8 : v.y > Math.abs(v.x) * 0.8
      if (inside && (mostly || this.doorIntent)) { this.useDoor(d); return }
    }
  }

  useDoor (d) {
    this.switching = true
    this.hideDialogue()
    this.player.body.setVelocity(0, 0)
    this.npc.body.setVelocity(0, 0)
    this.walkTarget = null
    this.cameras.main.fadeOut(240, 24, 16, 12)
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start(d.scene, { spawn: d.spawn })
    })
  }

  /* ---------------- 每帧移动 ---------------- */
  update () {
    // 素材加载期间 Phaser 也会调用 update，此时角色与输入尚未创建
    if (!this.player || !this.npc || !this.keys || this.switching) return
    const p = this.player
    const body = p.body

    // 展示页开着：两人原地停下
    if (this.cardOpen) {
      body.setVelocity(0, 0)
      this.npc.body.setVelocity(0, 0)
      this.face(p, 'heroine', 0, 0)
      this.face(this.npc, 'boy', 0, 0)
      return
    }

    // 正在荡秋千或坐着：推摇杆或按方向键就起来；期间角色不受移动逻辑控制
    if (this.isOccupying()) {
      const j = window.__joy || ZERO_JOY
      const k = this.keys
      const pushed = Math.hypot(j.x || 0, j.y || 0) > 0.35 ||
        k.left.isDown || k.right.isDown || k.up.isDown || k.down.isDown ||
        k.a.isDown || k.d.isDown || k.w.isDown || k.s.isDown
      if (pushed) this.leaveSeat()
      if (this.swinging) this.updateSwing()
      this.followNpc()
      return
    }
    this.rearmTouch()
    this.checkSeatTouch()
    // 键盘或摇杆在动：不再是“点门洞走过去”的状态
    const j0 = window.__joy || ZERO_JOY
    const k0 = this.keys
    if (k0.left.isDown || k0.right.isDown || k0.up.isDown || k0.down.isDown ||
      k0.a.isDown || k0.d.isDown || k0.w.isDown || k0.s.isDown || Math.hypot(j0.x || 0, j0.y || 0) > 0.18) {
      this.doorIntent = false
    }

    let vx = 0
    let vy = 0
    const k = this.keys

    if (k.left.isDown || k.a.isDown) vx -= 1
    if (k.right.isDown || k.d.isDown) vx += 1
    if (k.up.isDown || k.w.isDown) vy -= 1
    if (k.down.isDown || k.s.isDown) vy += 1

    if (vx !== 0 || vy !== 0) {
      this.walkTarget = null
      this.walkQueue = null
      this.pendingAction = null
      this._walkT0 = 0
      const len = Math.hypot(vx, vy)
      body.setVelocity((vx / len) * MOVE_SPEED, (vy / len) * MOVE_SPEED)
    } else {
      // 键盘未输入时采用虚拟摇杆方向（带死区，支持轻重控制速度）
      const joy = window.__joy || ZERO_JOY
      const len = Math.hypot(joy.x || 0, joy.y || 0)
      if (len > 0.18) {
        this.walkTarget = null
        this.pendingAction = null
        this._walkT0 = 0
        body.setVelocity(joy.x / len * MOVE_SPEED, joy.y / len * MOVE_SPEED)
      } else if (this.walkTarget) {
        const dx = this.walkTarget.x - p.x
        const dy = this.walkTarget.y - p.y
        const dist = Math.hypot(dx, dy)
        // 走不动判定：以 400ms 为窗口，若期间几乎没有位移（被家具或边界挡住）就停下
        const now = this.time.now
        if (!this._walkT0) {
          this._walkT0 = now
          this._walkAnchor = { x: p.x, y: p.y }
        }
        const stalled = now - this._walkT0 > 400 &&
          Phaser.Math.Distance.Between(p.x, p.y, this._walkAnchor.x, this._walkAnchor.y) < 3
        if (now - this._walkT0 > 400) {
          this._walkT0 = now
          this._walkAnchor = { x: p.x, y: p.y }
        }
        if (dist < 6) {
          body.setVelocity(0, 0)
          this._walkT0 = 0
          // 绕路途中：走到侧移点后接着走向真正的目标
          if (this.walkQueue && this.walkQueue.length) {
            this.walkTarget = this.walkQueue.shift()
            return
          }
          this.walkTarget = null
          this.walkQueue = null
          this.settlePending(true)
        } else if (stalled) {
          if (!this.detour(this.walkTarget)) {
            body.setVelocity(0, 0)
            this.walkTarget = null
            this.walkQueue = null
            this._walkT0 = 0
            this.settlePending(false)
          }
        } else {
          body.setVelocity((dx / dist) * MOVE_SPEED, (dy / dist) * MOVE_SPEED)
        }
      } else {
        this._walkT0 = 0
        body.setVelocity(0, 0)
      }
    }

    this.face(p, 'heroine', body.velocity.x, body.velocity.y)
    this.followNpc()
    this.checkDoors()
  }

  /** 同伴跟随：保持一小段距离，落后太多时小跑追上；有指定去处时先走到那儿 */
  followNpc () {
    const p = this.player
    const n = this.npc
    if (this.npcTarget) {
      const t = this.npcTarget
      const tx = t.x - n.x
      const ty = t.y - n.y
      const td = Math.hypot(tx, ty)
      if (td < 5) {
        n.body.setVelocity(0, 0)
        this.npcTarget = null
        this.npcGhost = false
        this.face(n, 'boy', 0, 0)
        if (t.after) t.after()
        return
      }
      // 去座位的路上被家具挡住超过半秒：先不再避让，直接走到座位（到了再恢复避让）
      const now = this.time.now
      if (!t.t0 || Math.hypot(n.x - t.ax, n.y - t.ay) > 4) {
        t.t0 = now
        t.ax = n.x
        t.ay = n.y
      } else if (now - t.t0 > 500) {
        this.npcGhost = true
      }
      this.npcColliders.forEach((c) => { c.active = !this.npcGhost })
      n.body.setVelocity((tx / td) * MOVE_SPEED * 0.95, (ty / td) * MOVE_SPEED * 0.95)
      this.face(n, 'boy', n.body.velocity.x, n.body.velocity.y)
      return
    }
    if (!n.body.enable) return
    const nd = Phaser.Math.Distance.Between(n.x, n.y, p.x, p.y)
    // 落后太多时不再绕家具，直接追上来；回到身边再恢复避让
    this.npcColliders.forEach((c) => { c.active = nd < 230 && !this.npcGhost })
    if (nd > NPC_GAP) {
      const sp = Math.min(npcSpeed(nd), (nd - NPC_GAP + 30) * 4)
      n.body.setVelocity((p.x - n.x) / nd * sp, (p.y - n.y) / nd * sp)
    } else {
      n.body.setVelocity(0, 0)
    }
    this.face(n, 'boy', n.body.velocity.x, n.body.velocity.y)
  }
}
