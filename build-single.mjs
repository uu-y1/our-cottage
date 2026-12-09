// 把 dist 里的 CSS / JS 全部内联进 index.html，产出单文件版本
// 目的：手机上只需第一个 HTML 请求成功，就不会因为单独拉 JS 失败而白屏
//
// 注意：Vite 打包后 <script> 在 <head> 里，直接内联会变成「body 还没解析就执行」，
// 脚本里拿 document.getElementById('joystick') 会拿到 null 而直接崩掉。
// 所以这里先把这个 script 从原位置摘掉，再补到 </body> 之前执行。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const dist = join(process.cwd(), 'dist')
const args = process.argv.slice(2)
const classic = args.includes('--classic')
const outName = (args.find((a) => a.startsWith('--out=')) || '--out=single').slice(6)
const outDir = join(process.cwd(), '.stage-tmp', outName)
mkdirSync(outDir, { recursive: true })

let html = readFileSync(join(dist, 'index.html'), 'utf8')

// 内联 CSS
html = html.replace(
  /<link[^>]+rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/g,
  (_, p) => `<style>\n${readFileSync(join(dist, p), 'utf8')}\n</style>`
)

// 摘掉外链 JS，攒成一段内联脚本，最后补到 </body> 前
let inlineJs = ''
html = html.replace(
  /<script[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/g,
  (_, p) => {
    let js = readFileSync(join(dist, p), 'utf8')
    if (js.includes('</script')) js = js.replace(/<\/script/gi, '<\\/script')
    if (/\bimport\.meta\b/.test(js)) console.warn('警告：包里有 import.meta')
    inlineJs += (classic ? '<script>' : '<script type="module">') + '\n' + js + '\n</script>\n'
    return ''
  }
)

if (!inlineJs) console.warn('警告：没有匹配到要内联的 JS')

// 必须用函数作为替换参数：JS 代码里含有 $&、$` 这类字符，
// 直接当替换字符串会被当成「特殊替换模式」把代码改坏
if (html.includes('</body>')) {
  html = html.replace('</body>', () => inlineJs + '  </body>')
} else {
  html += inlineJs
}

writeFileSync(join(outDir, 'index.html'), html, 'utf8')
console.log('单文件 index.html 已生成：', join(outDir, 'index.html'), (html.length / 1024 / 1024).toFixed(2) + 'MB')
