// 构建时拉取首页三项数字（star / 仓库总数 / npm 月下载），生成 src/data/github-stats.json
// 三个来源互相独立：任一失败只影响该项，沿用上次成功值；抓取失败不中断构建，写文件失败照常抛错
//
// 来源（均无需凭据。api.github.com 匿名限额 60 次/h/IP，构建机常被打满，故不采用）:
//   star     https://img.shields.io/github/stars/{owner}/{repo}.json → value
//   npm 下载 https://api.npmjs.org/downloads/point/last-month/{pkg} → downloads
//   仓库总数 https://github.com/{owner} 主页 HTML：Repositories 后的 Counter 数字
//            （shields 没有用户仓库总数徽章；ungh.cc 的仓库列表固定截断在 100 条）
import { writeFile, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'wxhou/openspec-playwright'
const USER = 'wxhou'
const NPM_PKG = 'openspec-playwright'
// 首次兜底（无历史 json 时）：2026-12-10 实测，star 与仓库页 stargazerCount 一致
const INITIAL = { stars: 10, repos: 117, downloads: 5997 }
const TIMEOUT_MS = 15000
const OUT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/github-stats.json')

async function fetchText(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'User-Agent': 'personal-resume-build' },
  })
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`)
  return res.text()
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url))
}

const toCount = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : null)

async function fetchStars() {
  const data = await fetchJson(`https://img.shields.io/github/stars/${REPO}.json`)
  const n = toCount(Number(data?.value))
  if (n == null) throw new Error(`shields value 异常: ${JSON.stringify(data?.value)}`)
  return n
}

async function fetchRepos() {
  const html = await fetchText(`https://github.com/${USER}`)
  const m = html.match(/Repositories\s*<span[^>]*class="Counter"[^>]*>([\d,]+)</)
  const n = m ? toCount(Number(m[1].replace(/,/g, ''))) : null
  if (n == null) throw new Error('主页未找到 Repositories 计数')
  return n
}

async function fetchDownloads() {
  const data = await fetchJson(`https://api.npmjs.org/downloads/point/last-month/${NPM_PKG}`)
  const n = toCount(data?.downloads)
  if (n == null) throw new Error(`downloads 字段异常: ${JSON.stringify(data?.downloads)}`)
  return n
}

// 读上次成功的 json 作为兜底；不存在/损坏时退回 INITIAL 起点值
async function loadPrevious() {
  try {
    const prev = JSON.parse(await readFile(OUT_PATH, 'utf-8'))
    const n = (v) => (Number.isFinite(v) ? v : null)
    const stats = { stars: n(prev.stars), repos: n(prev.repos), downloads: n(prev.downloads) }
    if (stats.stars == null && stats.repos == null && stats.downloads == null) throw new Error('no numeric fields')
    return stats
  } catch {
    return null
  }
}

async function main() {
  const previous = await loadPrevious()
  if (!previous) console.warn('[fetch-github-stats] 无历史 json，退回 INITIAL 实测值')
  const stats = { ...(previous ?? INITIAL) }
  const jobs = [
    ['star', 'stars', fetchStars, 'shields.io'],
    ['仓库总数', 'repos', fetchRepos, 'github.com 主页'],
    ['npm 月下载', 'downloads', fetchDownloads, 'api.npmjs.org'],
  ]
  const results = await Promise.allSettled(jobs.map(([, , fn]) => fn()))
  results.forEach((r, i) => {
    const [label, key, , source] = jobs[i]
    if (r.status === 'fulfilled') {
      stats[key] = r.value
      console.log(`[fetch-github-stats] ${label}=${r.value}（${source}）`)
    } else {
      console.warn(`[fetch-github-stats] ${label} 拉取失败: ${r.reason?.message ?? r.reason}（沿用 ${stats[key]}，来源 ${source}）`)
    }
  })
  await writeFile(OUT_PATH, JSON.stringify(stats, null, 2))
}

main()
