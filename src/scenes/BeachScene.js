import BaseScene from './BaseScene.js'
import { SPAWN } from '../data.js'

/**
 * 海滩：单屏。正面朝向的木屋在左侧，花藤秋千在右侧沙滩上。
 * 背景里只画了秋千的拱门，座板是单独的贴图挂上去的，可以真的坐上去荡。
 * 走回木屋门口自动切换回室内。
 */
const SWING_PIVOT_Y = 290 // 横梁下沿：座板吊绳的挂点高度
const SWING_SEAT_X = [778, 838] // 两个座板的挂点

export default class BeachScene extends BaseScene {
  constructor () {
    super('BeachScene')
    this.area = 'beach'
    this.defaultSpawn = SPAWN.beachFromDoor
    this.npcSpawn = { x: 215, y: 388, dir: 'left' }
    this.sceneAssets = ['beach', 'swing-seat']
  }

  buildWorld () {
    this.add.image(480, 270, 'beach').setDepth(0)

    // 可行走：下方干沙滩；左边靠木屋处略低一些，避免踩进花圃
    this.setWalkBounds(24, 328, 936, 524)
    this.addObstacle(0, 0, 128, 348)
    this.addObstacle(204, 0, 272, 348)
    this.addObstacle(700, 0, 900, 420) // 秋千拱门区域，只能从前面靠近

    // 木屋门口：往上走进门前即回屋（路过不算）
    this.addDoor({ x1: 116, y1: 0, x2: 210, y2: 352, dir: 'up', scene: 'RoomScene', spawn: SPAWN.roomFromDoor })

    // 秋千座板：容器原点就是挂点，旋转容器即为摆动
    this.swingSeats = SWING_SEAT_X.map((x) => {
      const board = this.add.image(0, 0, 'swing-seat').setOrigin(0.5, 0).setDisplaySize(42, 96)
      return this.add.container(x, SWING_PIVOT_Y, [board]).setDepth(SWING_PIVOT_Y)
    })
    // 点秋千互动后：女生坐右边座板，男生自己走过来坐左边座板，两块座板一前一后摆
    this.actionHook = (action) => {
      if (action !== 'swing') return
      const [left, right] = this.swingSeats
      this.sitOnSwing(right)
      this.npcSwingSeat = left
      this.sendNpcTo(left.x, 438, () => this.npcSitOnSwing(left))
    }

    // 点击范围覆盖两块座板和吊绳：点座板本身就能坐上去。
    // 层级压过同伴：男生常站在秋千前，别让他把点秋千的操作截走
    this.addHitZone(808, 340, 170, 200, 'swing').setDepth(5000)
    this.addHitZone(697, 384, 40, 48, 'lantern')
    this.addHitZone(897, 414, 44, 48, 'lantern')
  }
}
