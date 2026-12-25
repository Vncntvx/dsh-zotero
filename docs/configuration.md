<p align="right"><a href="configuration.en.md"><b>English</b></a></p>

# 配置参考

dsh-zotero 将配置分为五个设置命名空间。各命名空间由独立的 Schemastery schema 提供默认值，并在加载和保存时校验；无效值会阻止插件加载或该命名空间的配置写入。

- 核心 `zotero` 命名空间：`src/config.ts`，42 个字段，由 `resolveConfig` 执行运行时校验；
- 文献面板 `library` 命名空间：`src/library/config.ts`，14 个字段；
- 学术检索 `scholarly` 命名空间：`src/scholarly/config.ts`，9 个字段；
- 文档解析 `enrichment` 命名空间：`src/enrichment/config.ts`，10 个字段；
- 文档阅读器 `reader` 命名空间：`src/reader/config.ts`，12 个字段。

五组合计 87 个字段。所有字段都声明为 `volatile`，配置写入落在当前 profile 的 `cordis.patch.yml` 对应条目（`zotero` / `library` / `scholarly` / `enrichment` / `reader`）的 `config` 下。

设置页直接渲染 55 个 schema 字段和 5 个只写密钥控件，合计 60 个可见字段控件；科研技能列表字段呈现为 20 个单项复选框。其余 32 个 schema 字段包括：30 个仅在配置文件中设置，2 个内部凭据引用由只写密钥控件使用（见下文《设置页可见性》）。

## 设置页标签与可见控件

插件详情页的配置区是一个 5 标签页表单，按组件划分，同时编辑上述五个命名空间。标签与可见控件的对应关系如下；「可见控件」包含 schema 字段和 5 个只写密钥控件，仅配置文件字段见各字段表最后一列。

| 标签     | 设置命名空间        | 可见控件数 | 分组与字段                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 基础设置 | `zotero`            | 17         | 文献轨迹：`webEnabled`；科研工作流：`researchEnabled`、`researchSkills`；写入：`userWriteEnabled`、`writeEnabled`、`writePersistKey`；连接：`baseUrl`、`timeoutMs`；检索与浏览：`maxSearchResults`、`maxBrowseResults`；片段与全文读取：`maxEvidenceChars`、`maxEvidencePassages`、`maxFulltextChars`；后台任务：`enableRunInBackground`、`promoteOnTimeout`；诊断：`debug` |
| 文献面板 | `library`、`zotero` | 16         | 显示与详情、浏览、PDF 阅读、引用与对话及期刊指标共 13 项面板设置、1 个 EasyScholar 只写密钥控件；引文默认值：`defaultStyle`、`defaultLocale`                                                                                                                                                                                                                                |
| 学术检索 | `scholarly`         | 8          | 数据源身份与密钥：`email` 与 3 个只写密钥控件；学术检索与全文配额：`maxResults`、`maxContentChars`；学术检索后台任务：`enableRunInBackground`、`promoteOnTimeout`                                                                                                                                                                                                           |
| 文档解析 | `enrichment`        | 7          | 解析模式与输出：`mode`、`ocrLanguage`、MinerU Token 密钥控件、`outputDir`；语义模型与检索：`enableSemanticSearch`、`semanticModel`、`semanticDownloadSource`                                                                                                                                                                                                                |
| 文档阅读 | `reader`            | 12         | 阅读历史：`historyLimit`、`persistReadingState`；文档视图：`defaultFitMode`、`defaultPanel`；标注与截图：`annotationColor`、`captureWatermark`、`captureScale`；选区翻译：`defaultTranslationTarget`、`translationEngine`、`translationProvider`、`translationModel`、`translationConcurrency`                                                                              |

可见控件合计 60 个（55 个 schema 字段 + 5 个只写密钥控件）。「文档阅读」标签始终显示；阅读器命名空间可用时按四个分组（阅读历史、文档视图、标注与截图、选区翻译）提供全部控件，否则显示组件不可用状态。

### 设置页可见性

- 各字段表最后一列标出「可见」「仅配置文件」或「内部」。「仅配置文件」字段保留在 schema 与控制器状态中；表单只提交已修改的字段。
- `provider` 仅在嵌入方注册其他 provider 时才需要改动；内置值为 `local`。
- 部分隐藏字段存在硬约束：`writeListMaxItems` 为 1–50；`fulltextWindowChars` 大于 64,000 会被拒绝；`maxExportRefs` 受 Zotero 条目键批量上限 50 约束，非 citation 格式超过 50 直接拒绝。
- `maxBrowseResults` 归入「基础设置 → 检索与浏览」。
- 标为「内部」的 `mineruTokenRef` 由文档解析页的 MinerU Token 密钥控件隐式使用。

`webEnabled` 位于「基础设置 → 文献轨迹」，开关名为「显示文献轨迹」；它决定会话顶部的文献轨迹标签页是否出现。文献面板还需要 `dsh-zotero/library` 组件行已组合、且本组件的 `rightSidebarEnabled` 开启，见下文《文献面板组件配置》。

### 外发确认记录

确认记录按浏览器保存：组件保持启用时，刷新页面或重启宿主沿用已确认状态；客户端观察到组件关闭即撤销确认，之后再次启用会重新披露。客户端不在线期间发生的关闭再启用不会被观察到。只有明确点击「已知悉」才记录确认，Escape、遮罩点击均不确认；存储读写失败时由会话状态承载接受与撤销，刷新后重新披露。

### 配置入口

在插件管理器中打开 **dsh-zotero** 的详情页，其配置区承载完整的 5 标签页表单（通过 harness 官方 `SettingsForm` 与 `SettingsFormModel`；每个标签页一个保存按钮，文献面板标签页把面板偏好与 CSL 默认值合并到同一次保存），一次编辑 `zotero`、`library`、`scholarly`、`enrichment` 与 `reader` 五个命名空间：

- 修改结果写入当前 profile 的 `cordis.patch.yml` 中对应条目的 `config` 覆盖层；
- 保存后按[热重载行为](#热重载行为)生效；
- 无效配置在写入前会被拦截，配置页保留有效配置草稿；
- 被覆盖层显式设置的字段显示标记，支持重置；
- 表单写入受 revision 栅栏保护：过期草稿以及会被 home patch 或命令行 overlay 覆盖的写入都会被拒绝。

同一份表单状态还有两处入口，三者关系如下：

1. **统一设置页标签页**：插件详情页配置区的 5 标签页表单；
2. **组件行配置**：「包含的组件」中 `dsh-zotero#library`、`dsh-zotero#scholarly`、`dsh-zotero#enrichment` 与 `dsh-zotero#reader` 行的「配置」按钮，分别编辑对应命名空间；
3. **配置文件**：直接编辑当前 profile 的 `cordis.patch.yml` 中对应条目的 `config`。

前两处是同一份 `ConfigForm` 状态的两个视图，双通道实时同步；第三处是配置覆盖层，表单写入以它为最高优先级。组件行未组合时，设置页对应标签页只显示指向「包含的组件」的禁用提示，并隐藏字段与组件行配置入口。

---

## 核心字段（`zotero`，42 个）

| 字段                       | 默认值                       | 说明                                                                                                                                                                                  | 设置页           |
| -------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `baseUrl`                  | `http://127.0.0.1:23119/api` | Zotero Local API 地址，必须为 loopback HTTP，路径以 `/api` 为前缀（`localhost` 运行时解析为 `127.0.0.1`）                                                                             | 可见             |
| `provider`                 | `local`                      | 选用的 provider 标识                                                                                                                                                                  | 仅配置文件       |
| `timeoutMs`                | `5000`                       | 单次 HTTP 请求超时时间（毫秒）                                                                                                                                                        | 可见             |
| `maxInFlightRequests`      | `8`                          | 对 Local API 的并发在途请求数上限                                                                                                                                                     | 仅配置文件       |
| `maxSearchResults`         | `20`                         | `zotero_search` 返回条目上限；同时钳制文献面板的搜索页大小（响应携带实际生效的 `limit`）                                                                                              | 可见             |
| `maxNoteScanRecords`       | `200`                        | 搜索笔记内容时扫描的笔记条目上限                                                                                                                                                      | 仅配置文件       |
| `searchConcurrency`        | `4`                          | `zotero_search` 归属查询的并发数                                                                                                                                                      | 仅配置文件       |
| `maxEvidenceChars`         | `6000`                       | 原文片段总字符预算                                                                                                                                                                    | 可见             |
| `maxEvidencePassages`      | `4`                          | 原文片段数量上限                                                                                                                                                                      | 可见             |
| `maxNoteChars`             | `2000`                       | 面板 childPage 笔记预览预算；工具完整正文不受其截断                                                                                                                                   | 仅配置文件       |
| `maxNoteRecords`           | `50`                         | 显式笔记页大小上限；完整读取不受其截断                                                                                                                                                | 仅配置文件       |
| `maxAnnotationRecords`     | `100`                        | 显式批注页大小上限；完整读取不受其截断                                                                                                                                                | 仅配置文件       |
| `maxAttachmentRecords`     | `50`                         | 显式附件页大小上限；完整读取不受其截断                                                                                                                                                | 仅配置文件       |
| `fulltextChunkWords`       | `200`                        | 进入排名的全文分块词数                                                                                                                                                                | 仅配置文件       |
| `maxFulltextChars`         | `250000`                     | `zotero_retrieve` 接受的最大全文字符数：证据模式为单次排序预算（多附件时均分），全文模式为整篇文档上限                                                                                | 可见             |
| `fulltextWindowChars`      | `12000`                      | 全文读取模式每次窗口的字符数；默认配置可内联，增大窗口或降低内联预算时可能以完整文件交付                                                                                              | 仅配置文件       |
| `retrieveAttachmentCap`    | `16`                         | 单次 `zotero_retrieve` 参与全文排名的附件数上限                                                                                                                                       | 仅配置文件       |
| `graphConcurrency`         | `4`                          | `zotero_retrieve` 读取附件的并发数                                                                                                                                                    | 仅配置文件       |
| `maxInlineResultTokens`    | `4000`                       | canonical 与展示结果的 Harness 官方 Token 估算上限，须为正安全整数。                                                                                                                  | 仅配置文件       |
| `maxInlineResultBytes`     | `65536`                      | 独立的内联序列化字节上限，超过任一预算必须持久化文件交付。                                                                                                                            | 仅配置文件       |
| `maxResponseBytes`         | `16777216`                   | 单次 API 响应流式读取字节上限（16 MiB）                                                                                                                                               | 仅配置文件       |
| `maxExportChars`           | `1000000`                    | 导出输出字符硬上限（100 万字符）                                                                                                                                                      | 仅配置文件       |
| `maxExportRefs`            | `50`                         | 单次 `zotero_export` 调用的引用条数上限；文献面板的 `zotero/export` 端点共用这一上限                                                                                                  | 仅配置文件       |
| `maxBrowseResults`         | `50`                         | 单次 `zotero_browse` 返回条目上限；同时钳制文献面板的浏览页大小（集合树/标签/保存搜索，响应携带实际生效的 `limit`）                                                                   | 可见             |
| `maxChangesResults`        | `50`                         | 单次 `zotero_changes` 每种资源的模型可见列表上限；列表会截断，真实数量保留在 `totals`                                                                                                 | 仅配置文件       |
| `scopeListingTtlMs`        | `30000`                      | 合集与检索范围列表的信任时长（毫秒），超时后重新读取                                                                                                                                  | 仅配置文件       |
| `defaultStyle`             | `apa`                        | CSL 引用样式（需 Zotero 内置）；用于 `citation` 与 `bibliography`，工具导出与文献面板复制引用共用                                                                                     | 可见（文献面板） |
| `defaultLocale`            | `en-US`                      | CSL 引用语言；用于 `citation` 与 `bibliography`，工具导出与文献面板复制引用共用                                                                                                       | 可见（文献面板） |
| `writeEnabled`             | `false`                      | 是否注册并启用个人库写入工具                                                                                                                                                          | 可见             |
| `userWriteEnabled`         | `false`                      | 是否允许宿主所有者经 owner Remote 直接从文献面板和阅读器保存修改；无需活动对话或 Agent 会话审批                                                                                       | 可见             |
| `writePersistKey`          | `true`                       | 是否将 Always-Allow 写入密钥保存到宿主凭据管理器；已保存的授权可在设置页「写入」分组撤销                                                                                              | 可见             |
| `writeFieldMaxChars`       | `16384`                      | 其他写入字段字符上限；请求体另受 1 MiB 上限约束                                                                                                                                       | 仅配置文件       |
| `writeNoteMaxChars`        | `65536`                      | 单条研究笔记正文字符上限                                                                                                                                                              | 仅配置文件       |
| `writeListMaxItems`        | `50`                         | 列表类写入参数的条目上限（1–50）：`update_item_tags`/`update_item_collections` 的 `add`/`remove`、`delete_library_tags` 的 `tags`、`create_note` 的 `collections`/`tags`/`sourceRefs` | 仅配置文件       |
| `writeAuthorizeDeadlineMs` | `120000`                     | 写入时等待 Zotero 授权弹窗的时限（毫秒）                                                                                                                                              | 仅配置文件       |
| `webEnabled`               | `true`                       | 是否显示会话顶部的文献轨迹标签页                                                                                                                                                      | 可见             |
| `researchEnabled`          | `true`                       | 是否向 Agent 提供核心科研 Skills；关闭时撤销这些 Skills                                                                                                                               | 可见             |
| `researchSkills`           | 20 个核心 Skill ID           | 可使用的核心 SOP 与复合工作流；复合工作流自动包含阶段依赖 SOP，Scholarly SOP 由 Scholarly 组件单独注册，不在本字段                                                                    | 可见             |
| `enableRunInBackground`    | `true`                       | `zotero_export` 和 `zotero_changes` 收到 `run_in_background: true` 时检查此开关和 `jobs` 服务。                                                                                       | 可见             |
| `promoteOnTimeout`         | `true`                       | 前台导出或变更同步超时时是否自动提升为后台任务                                                                                                                                        | 可见             |
| `foregroundWaitMs`         | `4000`                       | 前台执行等待上限（毫秒），超时后自动提升为后台 Job                                                                                                                                    | 仅配置文件       |
| `debug`                    | `false`                      | 是否开启诊断模式；开启后在插件详情页底部显示诊断面板并记录请求路径与工具调用细节；日志仅保存在进程内存中，不持久化到磁盘，亦不向外发送                                                | 可见             |

`foregroundWaitMs` 控制前台任务等待时长，超时后自动转为后台 Job；`timeoutMs` 控制单次 Zotero HTTP 请求超时。两者相互独立。

---

## 校验规则

`writeNoteMaxChars` 同时约束创建和更新笔记工具。审批前按原始 Markdown 的 JavaScript 字符串长度检查，超出上限时拒绝写入。
`writeFieldMaxChars` 约束其他写入字段。每次写入在审批前检查字段长度和 1 MiB 请求体上限，超出任一上限时拒绝写入。

`resolveConfig` 在核心组件加载时执行以下校验：

- `baseUrl` 必须为字符串，且使用 `http:` 协议（Zotero Local API 不支持 HTTPS），不得包含凭据信息、查询字符串或 URL 片段；
- `baseUrl` 主机名必须为环回地址（`127.0.0.1`、`localhost`、`::1`、`[::1]`）；`localhost` 在运行时解析为 `127.0.0.1`；
- `baseUrl` 路径必须为 `/api` 或以 `/api/` 开头；
- `timeoutMs` 必须为正有限数；
- 其余数值字段（并发、各类上限、`scopeListingTtlMs`、`foregroundWaitMs`、`writeNoteMaxChars`、`writeFieldMaxChars`、`writeListMaxItems`、`writeAuthorizeDeadlineMs`）均必须为正整数；
- `writeEnabled`、`userWriteEnabled`、`writePersistKey`、`webEnabled`、`researchEnabled`、`enableRunInBackground`、`promoteOnTimeout` 与 `debug` 必须为布尔值；`researchSkills` 必须是无重复且仅包含已知核心 Skill ID 的字符串数组；
- `provider`、`defaultStyle` 与 `defaultLocale` 必须为非空字符串。

文献面板的 14 项配置按布尔值、枚举与无重复分区列表在挂载及每次提交时校验；学术检索的 schema 由组件自身校验：`maxResults` 必须是 1–100 的整数；`maxContentChars` 必须是 1,000–50,000 的整数；`enableRunInBackground` 与 `promoteOnTimeout` 必须为布尔值；`foregroundWaitMs` 必须是 1–240,000 的整数；凭据引用名为字符串，空串表示禁用该 key，非空值在每次工具调用前由 `src/scholarly/credentials.ts` 解析为合法环境变量名。

---

## 配置优先级

```text
Schema 默认值 → Composition 入口配置 → 当前 profile 的 Cordis patch 覆盖层
```

五个命名空间遵循同一顺序：覆盖层（当前 profile 的 `cordis.patch.yml` 中对应条目的 `config`）优先于 Schema 默认值与入口配置；home patch 与命令行 overlay 优先于覆盖层，表单对其覆盖字段的写入会被拒绝。

---

## 热重载行为

- 传输层配置或写入开关变更时，在同一 `ZoteroService` 实例上重建 HTTP 客户端、local provider 与写入工具集；
- 限额配置变更由 provider 在下次调用时直接读取，立即生效；
- `webEnabled` 开关保存后即时显示或隐藏文献轨迹标签页；
- `researchEnabled` 与 `researchSkills` 保存后即时更新已注册的核心科研 Skills；
- `rightSidebarEnabled` 开关保存后即时显示或隐藏右侧边栏的文献面板；
- `debug` 开关保存后即时生效，控制详情页底部诊断面板的显示与诊断日志保留；
- 其余配置更新均在下一次工具调用时生效。

---

## 无设置服务的运行环境

在未集成设置服务的无界面（headless）环境中，插件以入口配置参数运行。

---

## 科研工作流配置

核心科研 Skills 可在「基础设置 → 科研工作流」中整体启用，并从 20 个核心 SOP 与复合工作流中选择。复合工作流自动注册其阶段依赖 SOP；默认全部启用。该字段只包含核心 SOP 与复合工作流；4 个 Scholarly SOP 由 Scholarly 组件挂载后独立注册，其他工作流按已挂载组件调整可用来源。`zotero_research` 记录工具保持可用，供读取和管理既有研究产物。参见[科研技能与协议预算](skills.md)。

---

## 学术检索组件配置 (`dsh-zotero/scholarly`)

组件随包发布，默认关闭。开关只有插件管理器「包含的组件」里的 `dsh-zotero/scholarly` 那一行：启用该行即挂载组件，注册它的 7 个模型工具，并允许发起外部请求——索引检索仅限显式允许列表中的外部学术索引，开放获取 PDF 全文臂是唯一例外（任意公网 HTTP(S) 主机，受公网地址双门校验；本机代理的 fake-IP 占位地址只对白名单索引主机与 HTTPS 全文目标放行，由已审阅主机名和 TLS 绑定身份，明文 HTTP 目标仍要求真实公网地址）。启用后客户端在组件处于已启用状态且本浏览器尚未确认时显示外部检索提醒；披露的生命周期见「外发确认记录」。外部检索的授权边界见[产品模型](product-model.md)的「四条边界」。

设置页只渲染 8 个可见控件：邮箱、3 个只写密钥框、2 个配额和 2 个后台开关；三个引用名与 `foregroundWaitMs` 仅通过配置文件设置。字段变更在下一次工具调用时生效：

| 字段                    | 默认值  | 说明                                                                                                        | 设置页     |
| ----------------------- | ------- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| `email`                 | —       | 联系邮箱，附加于 Crossref、OpenAlex 和 NCBI/Europe PMC 请求头（加入 Polite Pool 获得更优限速配额）          | 可见       |
| `s2ApiKeyEnv`           | `''`    | Semantic Scholar API Key 的凭据引用名（建议 `S2_API_KEY`）；空串禁用该 key，配置后可避免共享 IP 池限速      | 仅配置文件 |
| `ncbiApiKeyEnv`         | `''`    | NCBI / PubMed API Key 的凭据引用名（建议 `NCBI_API_KEY`）；空串禁用该 key，配置后每秒请求上限从 3 提升至 10 | 仅配置文件 |
| `openalexApiKeyEnv`     | `''`    | OpenAlex API Key 的凭据引用名（建议 `OPENALEX_API_KEY`）；空串禁用该 key，配置后每秒请求上限提升至 100      | 仅配置文件 |
| `maxResults`            | `20`    | 单次检索返回的最大论文数量（1-100）                                                                         | 可见       |
| `maxContentChars`       | `12000` | 全文分块读取字符数上限（1,000-50,000）                                                                      | 可见       |
| `enableRunInBackground` | `true`  | 是否允许 `scholarly_read` / `scholarly_search` / `scholarly_verify` 显式转入后台任务执行                    | 可见       |
| `promoteOnTimeout`      | `true`  | 前台等待超时时是否自动提升为后台任务                                                                        | 可见       |
| `foregroundWaitMs`      | `30000` | 前台等待毫秒数，超时后提升为后台任务（1-240,000）                                                           | 仅配置文件 |

组件未启用时，设置页的「学术检索」标签页指向「包含的组件」并隐藏字段；启用组件后，标签页变为可编辑表单，并注册组件行配置入口。

配置只保存凭据引用名，设置页用三个密码框接收密钥值。保存密钥时，表单把建议引用名（`S2_API_KEY` / `NCBI_API_KEY` / `OPENALEX_API_KEY`）写入配置，再把密钥值写入宿主凭据存储（credentials seam）；配置中已有的自定义引用名保持原样。若配置写入成功而凭据写入失败，工具按 fail-closed 拒绝，表单保留密钥草稿，重新保存即可重试。要恢复匿名访问或改用自定义引用名，请在 profile 的 `cordis.patch.yml` 中清空或改写对应引用字段。引用名无法解析时工具调用失败。

旧版字段 `s2Key` / `ncbiKey` / `openalexKey` 的挂载现象、告警与迁移步骤见[故障排查](troubleshooting.md)。

---

## 文献面板组件配置 (`dsh-zotero/library`)

文献面板是独立的 DSH bundle 子组件，随包发布并在默认 profile 中启用（`cordis.patch.yml` 包含 `- id: library` / `name: dsh-zotero/library`）。它提供全库浏览、检索、条目检视与复制引用，作为右侧边栏标签页与会话并排显示。

设置页标签、侧边栏面板标题、会话旁的面板入口与 Composer 按钮都名为「文献面板」。

| 字段                        | 默认值                                                                                                                                        | 取值与行为                                                                                             | 设置页 |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ |
| `rightSidebarEnabled`       | `true`                                                                                                                                        | 显示文献面板与快捷入口，独立于文献轨迹开关                                                             | 可见   |
| `listDensity`               | `comfortable`                                                                                                                                 | `comfortable` / `compact`，同时决定目录行距、列表行高与详情间距                                        | 可见   |
| `titleLines`                | `2`                                                                                                                                           | `1` / `2`，限制列表标题行数，完整标题可悬停查看                                                        | 可见   |
| `detailExpandedSections`    | `[abstract, attachments]`                                                                                                                     | `abstract`、`attachments`、`notes`、`annotations` 的无重复数组；空数组全部折叠                         | 可见   |
| `localPdfOpenTarget`        | `sidebar`                                                                                                                                     | `sidebar` / `float` / `zotero`                                                                         | 可见   |
| `urlPdfOpenTarget`          | `sidebar`                                                                                                                                     | `sidebar` / `float`，通过宿主校验并下载后阅读                                                          | 可见   |
| `allowUrlPdfRead`           | `false`                                                                                                                                       | 独立外网阅读授权，表单开启前需确认；不依赖 scholarly 组件                                              | 可见   |
| `journalMetricsEnabled`     | `false`                                                                                                                                       | 浏览文献面板时按期刊名向 EasyScholar 查询指标，开启前需确认                                            | 可见   |
| `easyScholarSecretKeyRef`   | `"EASYSCHOLAR_SECRET_KEY"`                                                                                                                    | EasyScholar 密钥框使用的宿主凭据引用名                                                                 | 内部   |
| `journalMetricListOrder`    | `{"international":["jcr","sciif","sciUp"],"chineseCore":["cssci","cscd","pku","zhongguokejihexin"],"dualPriority":"international","limit":3}` | 国际索引及中文核心的候选顺序、双收录优先组和展示上限                                                   | 可见   |
| `journalMetricDetailFields` | `["sci", "sciif", "sciUp"]`                                                                                                                   | 详情「信息」区展示的指标。以设置页的固定顺序展示所选官方指标及 `custom` 自定义评级。空数组隐藏这组详情 | 可见   |
| `reopenBehavior`            | `restore`                                                                                                                                     | `restore` 恢复上次位置；`allItems` 在新建标签页或刷新后从个人库全部条目开始                            | 可见   |
| `scopeChangeBehavior`       | `preserve`                                                                                                                                    | `preserve` / `clear`；只影响同库合集与全部条目之间的关键词及附加筛选                                   | 可见   |
| `chatInsertContent`         | `reference`                                                                                                                                   | 详情「提问」的内容。`reference` 为条目信息，`referenceAndAbstract` 另附摘要，标记缺失或截断            | 可见   |

面板的两个设置视图共用暂存、保存、放弃和重置继承值的流程，并读取已保存的配置。显示、展开范围和默认动作保存后即时生效，无需重挂载；当前条目手动调整的展开状态优先。CSL 样式和语言复用核心 `defaultStyle` / `defaultLocale`，可在「文献面板」标签页的「引文默认值」分组编辑。该组独立保存并支持逐字段重置；保存时只提交本组更改。

在「文献面板」设置中启用期刊指标，填写并保存 EasyScholar 密钥。登录后可在 [开放接口](https://www.easyscholar.cc/console/user/open) 开通或复制密钥。密钥存入宿主凭据服务，配置中只保留引用名。列表候选与详情字段分别配置，保存后生效；调整展示字段时优先复用已有查询结果。`journalMetricListOrder` 只接受本文记录的对象形态；旧版字段数组会被配置校验拒绝，请改写为对象形态。`jcr` 候选先取 `sci`，缺失时取 `ssci`。

设置页在启用期刊指标前展示外发确认。服务端仅在 `library.journalMetricsEnabled` 为 true 且 `library.easyScholarSecretKeyRef` 可解析时启用查询；设置页确认是客户端披露。

---

## 文档解析组件配置 (`dsh-zotero/enrichment`)

内容增强是独立的 DSH bundle 子组件，随包发布，默认关闭（`cordis.patch.yml` 包含 `- id: enrichment` / `name: dsh-zotero/enrichment` / `disabled: true`）。启用组件即接受 MinerU 文档外发，并提供三类能力：用户主动提交的文档解析、同源有效解析产物的只读复用、本地语义排序与模型管理。启用期间客户端显示外发提醒；再次启用后的披露规则见「外发确认记录」。普通读取通过核心的只读 `FulltextEnhancer` 槽（`lookup` 按来源、`lookupArtifact` 按产物 id）复用有效产物，未命中时使用 Zotero 全文索引或本地 PDF 抽取。

解析任务由用户提交指定 PDF 时启动；常规读取使用已有解析产物。本地语义排序独立于 MinerU，无需解析凭据或语义模型。旧 profile 中的 `allowDocumentUpload` 字段会被忽略。

设置页只渲染 7 个可见控件（解析模式、OCR 语言、MinerU Token、输出目录、语义检索开关、模型档位和下载渠道）；配置文件仍可设置全部 10 个字段。

| 字段                     | 默认值               | 取值与行为                                                                                                                                                                                                                                                                                                                                                   | 设置页           |
| ------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| `mode`                   | `free`               | `free` 使用免 Token 的 Agent 轻量解析接口（IP 限频、API 侧 ≤10 MB、≤20 页）；`pro` 使用精准解析接口（API 侧 ≤200 MB、≤200 页），需配置 Token（单用户每日可免费解析 5000 份文件，限流：提交任务 50 文件/分钟，获取结果 1000 次/分钟）。页数与 API 字节上限由 MinerU 侧限制，客户端不预检页数                                                                  | 可见             |
| `ocrLanguage`            | `'ch'`               | 免费模式 PDF OCR 语言代码，例如 `ch`（中文）或 `en`（英文）。默认沿用 MinerU 官方默认值；具体语言包由服务端校验。精准模式忽略此字段。切换语言会改变免费模式的缓存键，须明确提交解析后生成新产物。                                                                                                                                                            | 可见             |
| `mineruTokenRef`         | `'MINERU_API_TOKEN'` | MinerU 精准接口 Token 的凭据引用名（默认插件专属 `MINERU_API_TOKEN`）；在 `pro` 模式下读取凭据存储中该引用名对应的 Token（Token 有效期为 3 个月）。内部引用，由 MinerU Token 密钥控件隐式使用，无需手动填写                                                                                                                                                  | 内部（令牌控件） |
| `outputDir`              | `''`                 | 解析产物目录的绝对路径（或以 `~/` 开头）；空串表示运行时解析默认位置 `~/.dsh/zotero-parsed`。相对路径在 Schema/表单保存时被拒绝                                                                                                                                                                                                                              | 可见             |
| `enableSemanticSearch`   | `false`              | 是否启用本地语义检索：关闭时使用完整 BM25；开启后若模型不可用，检索返回明确错误；模型需手动下载，WASM 运行时随包发布                                                                                                                                                                                                                                         | 可见             |
| `semanticModel`          | `'balanced'`         | 选用的本地嵌入模型语义档位：`balanced`（通用平衡，当前绑定 Qwen3-0.6B）、`lightweight`（极速轻量，当前绑定 Granite-97M）、`bilingual`（中英双语，当前绑定 KaLM-0.5B，学术指令微调）、`english`（英文长文，当前绑定 Nomic-137M，8K 上下文）、`hybrid`（多路混合，当前绑定 BGE-M3，多向量混合召回）、`academic`（经典学术，当前绑定 GTE-Base，768 维经典基准） | 可见             |
| `semanticDownloadSource` | `'hf-mirror'`        | 模型资源下载渠道：`hf-mirror`（国内镜像加速，推荐国内直连）、`huggingface`（Hugging Face 官方直连）                                                                                                                                                                                                                                                          | 可见             |
| `semanticModelDir`       | `''`                 | 下载模型的绝对存储目录（或以 `~/` 开头）；空串表示使用默认目录 `~/.dsh/models/`                                                                                                                                                                                                                                                                              | 仅配置文件       |
| `semanticIdleTimeoutMs`  | `600000`             | 常驻嵌入模型的空闲回收毫秒数：该时长内没有新的排序准入时释放模型实例，下次排序从磁盘重新打开；`0` 表示直到卸载前一直常驻                                                                                                                                                                                                                                     | 仅配置文件       |
| `artifactReader`         | 见下表               | 完整图文准备、读取快照和 ZIP Worker 的部署限额；在 profile 配置中设置                                                                                                                                                                                                                                                                                        | 仅配置文件       |

`artifactReader` 的各值必须为正整数。新值用于后续准入，已准入的快照保持原配置。

| 子字段               | 默认值      | 行为                                  |
| -------------------- | ----------- | ------------------------------------- |
| `maxOpen`            | `8`         | 同时准备的服务端快照上限              |
| `maxBytes`           | `268435456` | 服务端读取快照预算，256 MiB           |
| `preparedMaxBytes`   | `536870912` | 浏览器完整文档及刷新候选预算，512 MiB |
| `idleTimeoutMs`      | `120000`    | 快照空闲期限                          |
| `maxLifetimeMs`      | `600000`    | 单快照最大寿命                        |
| `concurrency`        | `4`         | 浏览器分页和图片请求并发              |
| `archiveConcurrency` | `2`         | 下载结果、解包及落盘的并发上限        |
| `archiveQueueLimit`  | `8`         | ZIP 处理等待队列上限                  |

`mode` 决定使用哪个 MinerU 接口；`free` 模式不读取 Token 凭据，已配置 Token 的用户可以切回免费接口。`mode` 为 `pro` 且 `mineruTokenRef` 无法解析时，按 fail-closed 返回 `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`。

### 本地模型语义检索与下载

ONNX 嵌入模型需手动下载后启用。WASM 推理运行时随插件发布（`assets/onnxruntime/<version>/`，含来源与 SHA-256 记录），直接运行时依赖采用精确版本；缺少模型时语义检索按 fail-closed 处理。模型按语义档位编号（Semantic Tiers）寻址，与物理模型版本解耦，配置在模型升级后继续有效：

- **可选语义档位与特点**：
  - `balanced` (通用平衡 · 当前对应 Qwen3-Embedding-0.6B 开源权重 · ~625 MB, 1024 维, 32K Token, Apache 2.0)：支持 100+ 语言、32K 上下文，面向中文为主或中英混合文献库。
  - `lightweight` (极速轻量 · 当前对应 IBM Granite 97M ModernBERT · ~123 MB, 384 维, 32K Token, Apache 2.0)：采用多语种 ModernBERT，模型下载大小约 123 MB。
  - `bilingual` (中英双语 · 当前对应 KaLM-Embedding-V2.5 0.5B · ~574 MB, 896 维, 32K Token, Apache 2.0)：面向中英学术文献和指令检索微调，32K 上下文。
  - `english` (英文长文 · 当前对应 Nomic Embed v1.5 · ~141 MB, 768 维, 8192 Token, Apache 2.0)：支持 8192 上下文与 Matryoshka 维度截断，面向英文文献与技术资料检索；中文表现较弱。
  - `hybrid` (多路混合 · 当前对应 BAAI BGE-M3 · ~585 MB, 1024 维, 8192 Token, Apache 2.0)：多语言学术评测常用基准模型，覆盖 100+ 语言，面向长篇文献与多语种论文检索。
  - `academic` (经典学术 · 当前对应 GTE Multilingual Base · ~357 MB, 768 维, 8192 Token, Apache 2.0)：支持 75+ 语言、8192 上下文，768 维向量空间，面向混合语种文献与硬件预算紧凑的环境。
- **硬件说明与选型考量**：
  - 面向无独立 GPU、内存约 16GB 的个人电脑。扣除操作系统与宿主应用后，可用内存预算约 1.5GB~2.5GB。候选模型参数量 97M~600M。
  - 冷打开包括读取、校验和加载固定模型。运行时峰值 RSS 还包含 WASM 工作内存。查询编码按查询变体数量计时，文档推理按未命中缓存的片段数量和 token 长度计时。空闲回收会结束模型子进程。
  - 参数量限制在 97M–600M：4B / 8B 模型在纯 CPU 下单次推理耗时偏长，容易引起内存交换或进程终止。
  - 检索用 RRF (k=60) 融合 BM25 词汇检索与向量检索双路召回，不加载常驻重排序模型。
- **多渠道下载**：
  - `hf-mirror`（`https://hf-mirror.com`）：国内镜像站，直连；
  - `huggingface`（`https://huggingface.co`）：Hugging Face 官方源，国际直连或配置代理时使用。
- **下载命令（CLI）**：
  在终端中执行：
  ```sh
  npm run assets:semantic -- --model=<key> --source=<source>
  ```
  脚本校验每个文件的 SHA-256 和字节数；下载完成后在设置中勾选「启用本地语义检索」生效。关闭语义检索时使用完整 BM25 词汇检索；开启但模型缺失、损坏或运行时不可用时，读取按 fail-closed 以 `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE` 失败。
- **界面交互与状态引导**：
  - **启用语义检索但未下载模型**：所选模型未就绪时（含直接保存设置的情况），设置界面常驻显示警告，说明读取将以 `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE` 失败；可选择模型并点击「下载模型」，或关闭语义检索改用 BM25；模型就绪后提示消失。
  - **删除本地模型**：模型已下载或校验失败时，模型状态行显示「删除模型」；确认后移除本地模型文件，重新下载前语义检索不可用。
  - **选择精准解析但未配置 Token**：选为「精准解析」但未配置 Token 时，凭据区域显示提示，可切换为免 Token 的「Agent 轻量解析」，或填入在 MinerU 官网（`mineru.net`）创建的 Token。官网创建入口常驻显示；已配置的 Token 以 `*` 号占位，不返回明文；输入新值并保存即覆盖原 Token。

解析失败或不满足输入、目录、任务约束时，直接向调用方返回对应的 `ZOTERO_ENRICHMENT_*` 错误码；完整清单与含义见[工具参考 · 错误码](tools.md#错误码)。

MinerU 语言参数以 [官方接口文档](https://mineru.net/apiManage/docs) 为准；本地只校验代码格式，远端拒绝会明确返回。该配置不触发后台提交。

---

## 文档阅读组件配置 (`dsh-zotero/reader`)

`dsh-zotero/reader` 默认关闭。启用后，「文档阅读」标签按四个分组提供以下设置：阅读历史、文档视图、标注与截图、选区翻译。在「包含的组件」中点击 `dsh-zotero#reader` 行的「配置」按钮，也可编辑同一组设置。

| 字段                       | 默认值    | 用途                                                             | 设置页分组 |
| -------------------------- | --------- | ---------------------------------------------------------------- | ---------- |
| `historyLimit`             | `50`      | 浏览器保留的阅读历史条数，范围 1–500                             | 阅读历史   |
| `persistReadingState`      | `true`    | 保存附件阅读位置与视图设置，发布阅读历史                         | 阅读历史   |
| `defaultFitMode`           | `width`   | 首次打开无历史记录的 PDF 时按宽度或整页适配                      | 文档视图   |
| `defaultPanel`             | `none`    | 首次打开无历史记录的 PDF 时显示的侧栏面板                        | 文档视图   |
| `annotationColor`          | `#ffd400` | 新建 PDF 标注使用的默认颜色                                      | 标注与截图 |
| `captureScale`             | `2`       | PDF 截图输出像素比例上限，范围 1–3                               | 标注与截图 |
| `captureWatermark`         | `false`   | 默认在 PDF 截图底部标注标题与页码                                | 标注与截图 |
| `defaultTranslationTarget` | `auto`    | 默认目标语言，按浏览器语言选中文或英文，也可指定设置中列出的语言 | 选区翻译   |
| `translationEngine`        | `browser` | 首选翻译引擎，可选 `browser` 或 `model`                          | 选区翻译   |
| `translationProvider`      | 未设置    | 固定路由的已注册模型提供方                                       | 选区翻译   |
| `translationModel`         | 未设置    | 固定路由在该提供方下的模型 ID                                    | 选区翻译   |
| `translationConcurrency`   | `4`       | 模型翻译的并发分块数，范围 1–8                                   | 选区翻译   |

同时设置 `translationProvider` 和 `translationModel` 可固定模型翻译的路由。两项均留空时跟随当前会话模型。只设置一项时，设置页会提示补齐或清除，宿主的模型调用返回 `zotero/invalid-argument`。模型翻译并发数只影响整篇 Markdown 翻译；较高并发可同时处理更多分块，也可能触发提供方限流。固定路由仍需会话访问权限，可在会话 Agent 离线时调用。提供方未注册时返回 `zotero/capability-unavailable`。进入「文档阅读」设置时读取模型目录，也可手动刷新。翻译与存储预算见[文档阅读器](reader.md#预算与上限)。
