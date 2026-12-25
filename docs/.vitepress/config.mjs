import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'

const repository = 'https://github.com/Vncntvx/dsh-zotero'
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))

function repositoryUrl(target) {
  const local = join(repositoryRoot, target)
  const directory = existsSync(local) && statSync(local).isDirectory()
  return `${repository}/${directory ? 'tree' : 'blob'}/main/${target}`
}

function rewriteLink(href) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(href)) return href
  const [target, ...hash] = href.split('#')
  const suffix = hash.length > 0 ? `#${hash.join('#')}` : ''
  if (target.startsWith('../')) {
    return `${repositoryUrl(target.replace(/^(?:\.\.\/)+/, ''))}${suffix}`
  }
  if (target === 'AGENTS.md') return `${repositoryUrl('docs/AGENTS.md')}${suffix}`
  return href
}

function rewriteHtmlLinks(html) {
  return html.replace(
    /href="([^"#?]+)\.md(#[^"]*)?"/g,
    (_, path, hash = '') => `href="./${path}.html${hash}"`,
  )
}

function rewriteDocLinks(md) {
  md.core.ruler.after('inline', 'repository-doc-links', (state) => {
    for (const token of state.tokens) {
      if (token.type === 'html_block') {
        token.content = rewriteHtmlLinks(token.content)
        continue
      }
      if (token.type !== 'inline' || !token.children) continue
      for (const child of token.children) {
        if (child.type === 'link_open') {
          const index = child.attrIndex('href')
          if (index >= 0) child.attrs[index][1] = rewriteLink(child.attrs[index][1])
        } else if (child.type === 'html_inline') {
          child.content = rewriteHtmlLinks(child.content)
        }
      }
    }
  })
}

const sidebar = [
  {
    text: '使用',
    items: [
      { text: '快速入门', link: '/getting-started' },
      { text: '产品模型', link: '/product-model' },
      { text: '功能概览', link: '/features' },
      { text: '研究 SOP 技能', link: '/skills' },
      { text: '故障排查', link: '/troubleshooting' },
    ],
  },
  {
    text: '维护',
    items: [
      { text: '系统架构', link: '/architecture' },
      { text: '工具参考', link: '/tools' },
      { text: '配置参考', link: '/configuration' },
      { text: '开发指南', link: '/development' },
      { text: '评测与准入数据', link: '/evaluation' },
    ],
  },
  {
    text: '内部',
    items: [
      { text: '开发留意', link: '/development-notes' },
      { text: '文档阅读器', link: '/reader' },
    ],
  },
  {
    text: 'English',
    collapsed: true,
    items: [
      { text: 'Getting Started', link: '/getting-started.en' },
      { text: 'Product Model', link: '/product-model.en' },
      { text: 'Features', link: '/features.en' },
      { text: 'Research SOP Skills', link: '/skills.en' },
      { text: 'Troubleshooting', link: '/troubleshooting.en' },
      { text: 'Architecture', link: '/architecture.en' },
      { text: 'Tool Reference', link: '/tools.en' },
      { text: 'Configuration Reference', link: '/configuration.en' },
      { text: 'Development Guide', link: '/development.en' },
      { text: 'Evaluation and admission data', link: '/evaluation.en' },
      { text: 'Development Notes', link: '/development-notes.en' },
      { text: 'Document Reader', link: '/reader.en' },
    ],
  },
]

export default defineConfig({
  base: '/dsh-zotero/',
  lang: 'zh-CN',
  title: 'dsh-zotero 文档',
  description:
    'dsh-zotero 将本地 Zotero 文献库接入 DeepSeek Harness：在对话中检索、研读与引用文献，通过文献面板浏览全库，并用文档阅读器阅读 PDF。',
  sitemap: { hostname: 'https://vncntvx.github.io/dsh-zotero/' },
  srcExclude: ['AGENTS.md', 'plugin-detail.md', 'plugin-detail.en.md'],
  markdown: { config: rewriteDocLinks },
  transformPageData(pageData) {
    if (pageData.filePath.endsWith('.en.md')) {
      pageData.titleTemplate = ':title | dsh-zotero'
    }
  },
  themeConfig: {
    nav: [
      { text: '使用', link: '/getting-started' },
      { text: '维护', link: '/architecture' },
      { text: '内部', link: '/development-notes' },
      { text: 'English', link: '/index.en' },
    ],
    sidebar,
    socialLinks: [{ icon: 'github', link: repository }],
    editLink: {
      pattern: `${repository}/edit/main/docs/:path`,
      text: '在 GitHub 编辑此页',
    },
    outline: { label: '本页目录', level: [2, 3] },
    docFooter: { prev: '上一页', next: '下一页' },
    darkModeSwitchLabel: '外观',
    sidebarMenuLabel: '菜单',
    returnToTopLabel: '回到顶部',
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
          modal: {
            displayDetails: '显示详细列表',
            resetButtonTitle: '清除查询条件',
            backButtonTitle: '关闭搜索',
            noResultsText: '没有找到相关结果',
            footer: {
              selectText: '选择',
              navigateText: '切换',
              closeText: '关闭',
            },
          },
        },
      },
    },
  },
})
