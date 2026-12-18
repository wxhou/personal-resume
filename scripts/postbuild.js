// 构建后清理：移除 SSG 产物中 framer-motion 初始态内联样式（opacity:0）
// 静态 HTML 内容对爬虫/微信可见；客户端 hydration 后动画照常
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'

const DIST = new URL('../dist/', import.meta.url).pathname

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await walk(full))
    else if (extname(entry.name) === '.html') files.push(full)
  }
  return files
}

// framer-motion 初始态：style="opacity:0..." 或追加在已有内联样式后的 ;opacity:0;transform:...
const INITIAL_STYLE_RE = / style="opacity:0[^"]*"|;opacity:0(?:;transform:translateY\(16px\))?/g
// vite-react-ssg 把 CSS 引用的图片也写成 <link rel="preload" as="image" crossorigin>：CSS 背景是 no-cors，
// 凭据模式不匹配导致重复请求；且唯一 CSS 也供 /resume 使用，会把用不到的图也预载。只给首页首屏星图保留（去掉 crossorigin）。
const IMAGE_PRELOAD_RE = /<link rel="preload" as="image" href="([^"]+)" crossorigin="">/g
const HERO_BG_RE = /\.home-hero:before\{[^}]*url\(([^)]+)\)/

async function findHeroImage() {
  const assetsDir = join(DIST, 'assets')
  for (const name of await readdir(assetsDir)) {
    if (extname(name) !== '.css') continue
    const m = (await readFile(join(assetsDir, name), 'utf8')).match(HERO_BG_RE)
    if (m) return m[1]
  }
  return null
}

const files = await walk(DIST)
const heroImage = await findHeroImage()
if (!heroImage) console.warn('[postbuild] 未找到 hero 星图，跳过图片预加载改写')
const homeHtml = join(DIST, 'index.html')
let cleaned = 0
for (const file of files) {
  const html = await readFile(file, 'utf8')
  let next = html.replace(INITIAL_STYLE_RE, '')
  if (heroImage) {
    next = next.replace(IMAGE_PRELOAD_RE, (_, href) =>
      file === homeHtml && href === heroImage ? `<link rel="preload" as="image" href="${href}">` : ''
    )
  }
  if (next !== html) {
    await writeFile(file, next, 'utf8')
    cleaned++
  }
}
console.log(`[postbuild] 已清理 ${cleaned} 个 HTML 中的初始态样式`)
