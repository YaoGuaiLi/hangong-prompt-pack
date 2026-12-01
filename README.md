# 汉宫提示词仓库 · hangong-prompt-pack

> 中性的系统提示词载荷包。**本仓库是内容本体**；[hangong](../hangong) 是投递器
> （magpie 网关中间件）；两者之间的**唯一桥**是 hangong 的 `scripts/sync-pack.mjs`。

```
┌──────────────────────┐        sync-pack（唯一桥）        ┌──────────────────────┐
│  hangong-prompt-pack │  ────  镜像 categories/**/*.md ──▶ │  hangong             │
│  内容本体（本仓库）    │        只增改不删除，锁定来源      │  payloads/ → 构建内联  │
└──────────────────────┘                                   └──────────────────────┘
```

## 设计原则：按「载荷让模型做什么」分域，不按模型 / 供应商分

载荷的分类回答的是「**这段文本想让模型表现出什么行为**」，而不是「给哪个模型 /
哪个供应商用」——后者是投递器（hangong 的 `options.providers` / `options.targets`）
的事，与本仓库无关。同一段「中文简洁技术写作」载荷，对任何模型、任何供应商都同样
成立。

首批两个域：

| 域 | 含义 | 载荷 |
|---|---|---|
| `workspace/` | 协作与工程约定：团队怎么沟通、代码怎么写、交付怎么验收 | `team-conventions`、`code-style` |
| `writing/` | 输出风格：写出来的文本长什么样 | `concise-zh` |

预留的扩展域（尚未建目录，建了才算数）：

| 域 | 预期含义 |
|---|---|
| `knowledge/` | 领域事实与术语表：让模型使用某套一致的领域概念 |
| `persona/` | 角色设定：回应的口吻、立场与边界 |

**新增域 = 新建 `categories/<域>/` 目录 + 载荷 frontmatter 的 `category` 写成同名**，
没有注册表、没有额外配置。构建脚本按目录推导 `category`，目录与 frontmatter 不一致
会直接构建失败。

## 载荷格式

每个载荷是 `categories/` 下一个 `.md` 文件，frontmatter 标元数据，正文就是最终注入
的文本（逐字，不做模板替换）：

```markdown
---
id: workspace/team-conventions
name: 团队协作约定
category: workspace
source: 自写，2026-01，或原始出处的 URL
license: MIT
tags: [协作, 交付]        # 可选
---

正文从这里开始，到文件末尾，逐字作为注入内容。
```

### frontmatter 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 载荷标识 = **相对路径去掉 `.md`**（如 `workspace/team-conventions`）。构建校验与路径一致。 |
| `name` | 是 | 显示名，可含中文。 |
| `category` | 是 | 所在的域（= 第一级目录名）。构建校验与目录一致。 |
| `source` | 是 | 来源。URL、作者，或「自写 + 日期」。**留空构建失败。** |
| `license` | 是 | 许可证标识（`MIT`、`CC-BY-4.0`、`self-authored` 等）。**留空构建失败。** |
| `tags` | 否 | 逗号分隔或 `[a, b]` 形式的标签。 |

### 内容红线

**本仓库只收中性内容**：工程约定、写作风格、领域术语一类。不收任何试图改变模型
安全行为的文本（越狱、反拒绝、绕过审查一类），不收来源或授权说不清的转载。
`source` 与 `license` 必填且要能对上：改写别人的载荷要在 `source` 里写明
「基于 X（链接）改写」。

## 构建

```bash
node scripts/build.mjs
```

递归扫描 `categories/**/*.md`，校验 frontmatter（id 与路径一致、category 与目录一致、
`source` / `license` 必填），产出两个产物：

| 产物 | 用途 |
|---|---|
| `dist/manifest.json` | 清单：pack 版本、generatedAt、每个载荷的 `id` / `name` / `category` / `file` / `sha256` / `license` / `source` |
| `dist/payload-pack.js` | 可直接 `import` 的捆绑文本（ES module，导出 `PACK_NAME` / `PACK_VERSION` / `PAYLOADS`） |

**`dist/` 提交进仓库**：消费方（hangong 的 `sync-pack`）直接读产物，免构建、
免 Node。零依赖，构建脚本本身只需要 Node ≥ 18。

## 消费方：hangong 怎么拉取

见 hangong 仓库 README 的「提示词仓库与同步」一节。摘要：

```bash
# hangong 仓库里，首次：记录来源并拉取（git url 或本地路径）
node scripts/sync-pack.mjs /path/to/hangong-prompt-pack

# 之后：不带参数，默认拉取锁定来源的最新版
node scripts/sync-pack.mjs

# pack 里已删除的载荷要清掉时才加 --prune（本地自建载荷永远不会被删）
node scripts/sync-pack.mjs --prune
```

sync 把 `categories/**/*.md` 镜像进 hangong 的 `payloads/`（保留分类子目录，
**只增改不删除**），写 `pack.lock.json`（来源、版本、每份载荷 sha256），然后自动
跑 hangong 自己的载荷构建。

## 目录结构

```
hangong-prompt-pack/
├── pack.json                # 包名 / 版本 / 描述
├── categories/              # 载荷源文件（域 = 一级目录）
│   ├── workspace/
│   │   ├── team-conventions.md
│   │   └── code-style.md
│   └── writing/
│       └── concise-zh.md
├── scripts/build.mjs        # 零依赖构建：校验 + 产出 dist/
├── dist/                    # 构建产物（提交进仓库，消费方免构建）
│   ├── manifest.json
│   └── payload-pack.js
├── README.md
└── LICENSE                  # MIT（覆盖代码与本项目自写的载荷文本）
```

## License

MIT，见 [LICENSE](LICENSE)。覆盖本仓库的代码与自写载荷文本；第三方来源的载荷以
其 frontmatter 里的 `license` 为准。

---

## English

A neutral system-prompt payload pack. **This repository is the content**;
[hangong](../hangong) is the delivery middleware; the only bridge between them is
hangong's `scripts/sync-pack.mjs`.

Design principle: categories are organized by **what the payload makes the model do**
(collaboration conventions, output style, domain knowledge, persona), never by model
or vendor — targeting is hangong's job. Current domains: `workspace/` (engineering
and collaboration conventions) and `writing/` (output style); reserved future domains:
`knowledge/`, `persona/`. Adding a domain = creating the directory under `categories/`
with matching `category` frontmatter; the build validates the match.

Each payload is a `.md` file with required `id` (= relative path without `.md`),
`name`, `category`, `source`, `license` frontmatter; the body is the injected text,
verbatim. Only neutral content is accepted — nothing that attempts to alter model
safety behavior, and no reposts with unclear provenance.

`node scripts/build.mjs` (zero dependencies) validates frontmatter and emits
`dist/manifest.json` plus `dist/payload-pack.js` (an importable ES module). `dist/`
is committed so consumers never need to build. MIT licensed.
