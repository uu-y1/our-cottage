/**
 * 生成"零网络依赖"的离线单文件版：
 * 把单文件 HTML 里所有 assets/xxx 的图片转成 data URI 内联进去，
 * 得到一个双击即可打开、也能直接上传到任意 CDN/微信打开的 .html。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const SRC = path.join(ROOT, '.stage-tmp', 'single-classic', 'index.html')
const OUT_DIR = path.join(ROOT, '.stage-tmp', 'offline')
const OUT = path.join(OUT_DIR, 'our-cottage.html')

const ASSETS = path.join(ROOT, 'public', 'assets')
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }

// 体积优化：房间底图用压缩后的 JPEG，其余保持无损 PNG
const OVERRIDE = { 'assets/room.png': path.join(ROOT, '.stage-tmp', 'room.jpg') }

function toDataUri (filePath, mimeHint) {
  const buf = fs.readFileSync(filePath)
  const mime = mimeHint || MIME[path.extname(filePath).toLowerCase()] || 'image/png'
  return `data:${mime};base64,${buf.toString('base64')}`
}

const map = {}
for (const name of fs.readdirSync(ASSETS)) {
  const ext = path.extname(name).toLowerCase()
  if (!MIME[ext]) continue
  map['assets/' + name] = toDataUri(path.join(ASSETS, name))
}
for (const [key, realPath] of Object.entries(OVERRIDE)) {
  if (fs.existsSync(realPath)) map[key] = toDataUri(realPath)
}

let html = fs.readFileSync(SRC, 'utf8')
const HOOK = 'window.__DATAURI = window.__DATAURI || {} // __DATAURI_HOOK__'
if (!html.includes(HOOK)) {
  console.error('找不到 __DATAURI_HOOK__ 占位，构建中止')
  process.exit(1)
}
// 必须用函数形式替换：JSON 里的 $ 会被当替换模式展开
html = html.replace(HOOK, () => 'window.__DATAURI = window.__DATAURI || ' + JSON.stringify(map))

fs.mkdirSync(OUT_DIR, { recursive: true })
fs.writeFileSync(OUT, html)

console.log('已生成 ' + OUT)
console.log('内联图片 ' + Object.keys(map).length + ' 张，总体积 ' + (fs.statSync(OUT).size / 1024 / 1024).toFixed(2) + ' MB')
