/* ============================================================
 * 需要加载的图片清单（key 必须和场景里用的纹理名完全一致）
 * 手机端由 main.js 用浏览器原生 Image 预加载，再注册成 Phaser 纹理，
 * 不走 Phaser 自带的加载器（那个在 iOS 上会卡住，一张都加载不完）。
 * ============================================================ */

/** 角色图集：每帧 160×160 */
export const SHEET_FRAME = 160

/** 角色图集（spritesheet） */
export const ACTOR_KEYS = ['heroine', 'boy']

/** 室内用到的整图 */
export const ROOM_ASSETS = [
  'room', 'sleep-patch', 'sit-patch', 'stool-patch',
  'cat-sleep-patch', 'dog-sleep-patch', 'cat-stand', 'dog-stand'
]

/** 海滩用到的整图 */
export const BEACH_ASSETS = ['beach', 'swing-seat']

/** 女生 / 男生的坐姿贴图 */
export const SIT_ASSETS = ['sit-girl', 'sit-boy']

/** 信件 / 礼盒展示页的配图（文件名与 src/content.js 对应） */
export const CARD_FILES = ['letterpaper.png', 'giftopen.png']

const imageFile = (key) => `assets/${key}.${key === 'beach' ? 'jpg' : 'png'}`

export const TEXTURES = [
  ...ACTOR_KEYS.map((key) => ({ key, file: `assets/${key}-sheet.png`, sheet: true })),
  ...ROOM_ASSETS.map((key) => ({ key, file: imageFile(key) })),
  ...BEACH_ASSETS.map((key) => ({ key, file: imageFile(key) })),
  ...SIT_ASSETS.map((key) => ({ key, file: imageFile(key) })),
  ...CARD_FILES.map((file) => ({ key: file.replace(/\.[^.]+$/, ''), file: `assets/${file}` }))
]
