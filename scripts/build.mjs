// pack 构建：递归扫描 categories/**/*.md → 校验 → 产出 dist/ 两个产物
//
//   dist/manifest.json    载荷清单（pack 版本、generatedAt、每个载荷的
//                          id/name/category/file/sha256/license/source）
//   dist/payload-pack.js  可直接 import 的捆绑文本（ES module）
//
// dist/ 提交进仓库：消费方（hangong 的 sync-pack）不需要跑构建就能用。
// 零依赖，Node ≥ 18。
//
//   node scripts/build.mjs
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const catDir = join(root, "categories")
const distDir = join(root, "dist")

const REQUIRED = ["id", "name", "category", "source", "license"]
const SEG_RE = /^[a-z0-9][a-z0-9._-]*$/

/** 相对路径 → posix 风格（Windows 上 readdir 出来的是反斜杠） */
const toPosix = (p) => (sep === "/" ? p : p.split(sep).join("/"))

/** 递归收集目录下所有 .md（跳过 README.md） */
function walk(dir, prefix) {
  const out = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.isFile() && e.name.toLowerCase().endsWith(".md") && e.name.toLowerCase() !== "readme.md") {
      out.push({ abs: join(dir, e.name), rel: prefix + e.name })
    } else if (e.isDirectory()) {
      out.push(...walk(join(dir, e.name), prefix + e.name + "/"))
    }
  }
  return out
}

/** 解析 frontmatter，返回 { meta, body } */
function parse(rel, raw) {
  const text = raw.replace(/^\uFEFF/, "")
  if (!text.startsWith("---")) throw new Error(`${rel}: 缺少 frontmatter（文件必须以 --- 开头）`)
  const end = text.indexOf("\n---", 3)
  if (end === -1) throw new Error(`${rel}: frontmatter 没有闭合的 ---`)
  const head = text.slice(3, end)
  let body = text.slice(end + 4).replace(/^[\r\n]+/, "")
  const meta = {}
  for (const line of head.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue
    const i = line.indexOf(":")
    if (i === -1) throw new Error(`${rel}: frontmatter 行无法解析：${line}`)
    const key = line.slice(0, i).trim()
    const val = line.slice(i + 1).trim()
    if (!key) throw new Error(`${rel}: frontmatter 行缺少键名：${line}`)
    if (Object.prototype.hasOwnProperty.call(meta, key)) throw new Error(`${rel}: frontmatter 键重复：${key}`)
    meta[key] = val
  }
  return { meta, body }
}

function loadAll() {
  const files = walk(catDir, "")
  if (!files.length) throw new Error("categories/ 下没有找到任何 .md 载荷")
  const payloads = []
  const seen = new Set()
  for (const f of files) {
    const rel = toPosix(f.rel)
    const { meta, body } = parse(rel, readFileSync(f.abs, "utf8"))

    for (const k of REQUIRED) {
      if (!meta[k]) throw new Error(`${rel}: frontmatter 缺少必填字段 "${k}"（来源与授权必须标注）`)
    }

    // id = 相对路径去掉 .md（如 categories/workspace/team-conventions.md → workspace/team-conventions）
    const pathId = rel.slice(0, -3)
    if (meta.id !== pathId) {
      throw new Error(`${rel}: id "${meta.id}" 与路径不一致，应为 "${pathId}"（id = 相对路径去掉 .md）`)
    }

    // category 必须与所在目录一致
    const segs = pathId.split("/")
    const dir = segs.length >= 2 ? segs[segs.length - 2] : ""
    if (meta.category !== dir) {
      throw new Error(`${rel}: category "${meta.category}" 与所在目录 "${dir}" 不一致`)
    }
    for (const s of segs) {
      if (!SEG_RE.test(s)) throw new Error(`${rel}: 路径段 "${s}" 不合法，只允许小写字母数字和 . _ -`)
    }

    if (seen.has(meta.id)) throw new Error(`${rel}: id "${meta.id}" 与其它载荷重复`)
    seen.add(meta.id)
    if (!body.trim()) throw new Error(`${rel}: 正文为空`)

    payloads.push({
      id: meta.id,
      name: meta.name,
      category: meta.category,
      file: "categories/" + rel,
      source: meta.source,
      license: meta.license,
      text: body,
      sha256: createHash("sha256").update(body, "utf8").digest("hex"),
    })
  }
  payloads.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return payloads
}

function buildManifest(payloads, pack) {
  return {
    name: pack.name,
    version: pack.version,
    generatedAt: new Date().toISOString(),
    payloads: payloads.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      file: p.file,
      sha256: p.sha256,
      license: p.license,
      source: p.source,
    })),
  }
}

function buildBundle(payloads, pack) {
  const out = []
  out.push("// 由 scripts/build.mjs 生成 —— 不要手改。")
  out.push("// 源文件是 categories/**/*.md；改完跑 node scripts/build.mjs 重新生成。")
  out.push("// dist/ 提交进仓库：消费方（hangong sync-pack）免构建直接读。")
  out.push("")
  out.push(`export const PACK_NAME = ${JSON.stringify(pack.name)}`)
  out.push(`export const PACK_VERSION = ${JSON.stringify(pack.version)}`)
  out.push("")
  out.push("export const PAYLOADS = [")
  for (const p of payloads) {
    out.push("  {")
    out.push(`    id: ${JSON.stringify(p.id)},`)
    out.push(`    name: ${JSON.stringify(p.name)},`)
    out.push(`    category: ${JSON.stringify(p.category)},`)
    out.push(`    source: ${JSON.stringify(p.source)},`)
    out.push(`    license: ${JSON.stringify(p.license)},`)
    out.push(`    sha256: ${JSON.stringify(p.sha256)},`)
    out.push(`    chars: ${p.text.length},`)
    out.push(`    file: ${JSON.stringify(p.file)},`)
    out.push(`    text: ${JSON.stringify(p.text)},`)
    out.push("  },")
  }
  out.push("]")
  out.push("")
  return out.join("\n")
}

const pack = JSON.parse(readFileSync(join(root, "pack.json"), "utf8"))
const payloads = loadAll()
const manifest = buildManifest(payloads, pack)
const bundle = buildBundle(payloads, pack)

mkdirSync(distDir, { recursive: true })
writeFileSync(join(distDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
writeFileSync(join(distDir, "payload-pack.js"), bundle)

const total = payloads.reduce((n, p) => n + p.text.length, 0)
console.log(`已生成 dist/manifest.json + dist/payload-pack.js：${payloads.length} 个载荷，正文合计 ${total} 字符`)
for (const p of payloads) {
  console.log(`  - ${p.id}  ${p.name}  ${p.text.length} 字符  sha256:${p.sha256.slice(0, 12)}…`)
}

// 供测试 import：loadAll / buildManifest / buildBundle
export { loadAll, buildManifest, buildBundle }
