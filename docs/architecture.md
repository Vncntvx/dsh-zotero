<p align="right"><a href="architecture.en.md"><b>English</b></a></p>

# 系统架构

## 组件拓扑与生命周期

### 拓扑与依赖

dsh-zotero 由核心组件和四个子组件组成：Library 提供文献面板，Reader 提供文档阅读器，Scholarly 提供外部学术检索，Enrichment 提供文档解析与本地语义排序。默认组合见[组件默认值](../cordis.patch.yml)，加载行为由[加载测试](../tests/host/composition.spec.ts)覆盖；面板通过 Remote 调用 Library，不调用模型工具，[阅读器](reader.md)在 Library 未挂载时也可使用。

核心持有数据面与 Agent 能力。Library 和 Reader 通过 `inject` 硬依赖核心；scholarly 与 enrichment 通过 `ctx.get('zotero')`/`ctx.inject(['zotero'])` 可选读取，缺核心时降级并 fail-closed。包根导出服务类供出厂 bundle 行使用；`dsh-zotero/cordis` 是显式函数入口（`name` 稳定为 `dsh-zotero`），供函数插件行或第三方 Cordis 组合。Library 将本地文库请求转发给核心，阅读器复用核心读取与写入，scholarly 授权外部检索，enrichment 提供只读产物查询与主动解析。核心通过 `FulltextEnhancer`、`EvidenceRanker` 和 `PassageLocator` 三个接口槽调用增强能力。`FulltextEnhancer` 提供两个只读方法，`lookup` 按来源查找 Markdown，`lookupArtifact` 按不透明产物 ID 解析本地产物。`PassageLocator` 用解析索引定位 `locatePassage` 的候选，未安装时回退到 Zotero 全文检索。

### 卸载与清理

组件卸载时撤槽、停止新准入、终止自己启动的解析与下载作业并等待清理；已接纳的前台读取作用域排空后释放。本地终端子进程使用上游 `scrubbedParentEnv()`：它在删减凭据形状与 `DSH_*` 之后补回宿主代理变量，使子进程与宿主使用同一网络路径；调用方显式传入的环境表按同一规则处理，但不补代理。卸载与等待在途请求由 `tests/host/lifecycle.spec.ts` 覆盖。

## 数据流

### 读取与解析

读取和解析是两次独立决策。[查找产物](../tests/local/enrichment-enhancer.spec.ts)复用已有证据；文档提交由用户在界面单独发起。产物过期按未命中处理，权限或 I/O 失败必须明确显示。写入的提交结果以回执为准，[审批通过](../tests/tools/write/write-approval-policy.spec.ts)后仍按 `committed-unverified` 语义核对。

### 检索与全文读取

保存搜索和全文查询在发布或复用筛选索引前核对完整的有序候选键。相对日期和全文索引更新都可能在库版本不变时改变候选。探测最多读取 1,000,000 个键，并在服务端缩短页面或响应触及 `maxResponseBytes` 时续读键页，验证实例、库版本、总数及键的唯一性。`tests/local/search/search-persistence.spec.ts` 覆盖索引复用、同版本候选变化和响应上限。

全文读取先查同源有效 Markdown；未命中时本地读取 Zotero `/fulltext`，学术读取沿已有授权下载 PDF 后抽取文本。`complete=true` 一次返回整篇有界文档或 spill 句柄；窗口链通过 `nextStart`/`continuation` 无损续读。每次续读先核对源戳；来源或代际变化时拒绝该次续读。完整内容哈希按原始 UTF-16 代码单元计算。不存在产物或源戳变化是正常未命中；权限、I/O、协议损坏明确报告。有界窗口、续读与源戳失效由 `tests/local/retrieve/retrieve-fulltext.spec.ts`、`retrieve-fulltext-continuation.spec.ts` 覆盖。

### 写入与审批

阅读器的用户提交通过核心 Markdown 笔记流程创建关联笔记；Agent 写入仍经会话审批。编辑流程在锁定的 Zotero 实例中核对表单显示版本，只在解析确认的普通文本片段位置写入转义文本及可选粗体、斜体或代码格式，保留周围 Zotero HTML、引文属性、标注反链及图片。片段内格式选区使用提交文字的半开 UTF-16 偏移，写入前校验两个边界，再转义并包裹选中文字。领域层重读保存的笔记以核验版本与内容。永久删除使用相同版本校验及单条目 DELETE。草稿按 DSH 会话及带服务器限定符的条目存入浏览器会话存储。存储拒绝写入时，当前浏览器标签页在内存保留最多 16 条记录，包括覆盖旧存档的清除标记。版本不一致或提交结果未核验时，用户可以打开只读草稿并复制原文。经核验的保存会清除草稿。`tests/local/write/reader-notes.spec.ts` 验证标记保留与回读。宿主和客户端笔记测试覆盖 owner 写入、Agent 审批、冲突和草稿恢复。

所有写入经 `ctx.zotero` 的统一接缝。Agent 写入必须通过 `writeEnabled`、只读预检、`ctx.approval.request` 与计划审查卡。文献面板和阅读器的 owner 提交由 `userWriteEnabled` 与宿主验证的 owner Remote principal 授权，随后沿用相同领域层、串行写入闸和 Local API 授权，并独立于 Agent 会话审批流程。Zotero 在鉴权时消耗一次性密钥，授权到发送完成期间独占；整次读改写周期含 15 分钟总时限，覆盖排队与授权。每条请求发送前重新核验配置代次；代次已变化时不发送请求。批量写最多 50 项，按依赖层先子后父；每项回执必须证明索引、身份、版本和全部提交字段，缺失或矛盾返回 `committed-unverified` 且不重试。写入闸及其重建由 `tests/host/write/write-gate.spec.ts`、`tests/host/write/write-gate-rebuild.spec.ts` 覆盖。

`src/shell-write-denial.ts` 用同一份静态检测拒绝可识别的 Local API 写命令：`tools/pre-execute` 命中时直接拒绝，使 Zotero 自身不发起审批；最终 `ctx.tools.guard()` 在全部前置策略与宿主通用审批之后再次保证已识别的调用不进入工具执行体，即使前序策略提前完成 waterfall、把拒绝改写为放行，或调用在首次扫描后切换了配置地址。宿主其他策略仍可能先请求通用审批，批准不会放行已识别的调用；配置地址未变时复用未命中结果，命中后固定拒绝，每次调用最多记录一条诊断。运行期拼出的请求超出静态检测范围。拒绝而不是请求审批，是因为审批一次 shell 直写等于绕过写工具的计划卡与版本检查；审批只应发生在写工具的计划卡上。顺序、审批、配置与卸载回归由 `tests/host/write/shell-write-denial.spec.ts`、`shell-write-denial-order.spec.ts` 与 `shell-write-denial-ptc.spec.ts` 覆盖。

### 学术检索

组件是否挂载就是授权。索引检索只访问 `SCHOLARLY_HOSTS` 白名单；开放获取 PDF 臂离开白名单时还要过公网地址门。融合以强标识（正式 DOI、PMID、PMCID、arXiv ID）优先；无共享标识时，标题词集合完全相同、第一作者姓氏与名首字母一致、双方年份相差不超过一年才合并；版本关系合并为一条，主记录取正式版，版本元数据保留在 `ScholarlyPaper.versions`，撤稿只在同一记录内传播。白名单与开放获取门由 `tests/scholarly/fulltext-source-routes.spec.ts` 覆盖；融合与版本合并由 `tests/scholarly/fusion.spec.ts`、`fusion-identity.spec.ts` 覆盖。

### 文档解析

解析目标只接受 `{kind:'attachment',ref}` 或 `{kind:'url',url}`：具体子附件、顶层 PDF 附件或公开 PDF URL；拒绝主机路径、会话文件、原始字节与未知字段。请求携带会话与每次用户操作的幂等标识，模式固定为已提交配置快照。用户确认后才调用 enrichment 端点；上传要求组件启用、具体目标、远端动作与会话检查。学术检索或 `allowUrlPdfRead` 的阅读授权不授予上传。目标形状与拒绝项由 `tests/host/enrichment-parse-jobs-target.spec.ts` 覆盖。

解析 job 用真实 `ctx.jobs` 承载，按来源、模式与代次共享 `ParseFlight`，各会话只能读取或取消自己的任务。取消同步、幂等发出中止，`done` 在真实清理后落定；关闭界面只释放观察；明确取消、会话关闭或卸载撤销等待者，最后一个等待者离开才中止共享解析。重新解析使用新 generation，完整写入新产物后才原子切换源指针；失败或取消不删除上一份有效产物。共享、取消与最后等待者离开由 `tests/host/enrichment-parse-flight.spec.ts`、`tests/host/enrichment-parse-jobs-lifetime.spec.ts` 覆盖。

Harness 的后台任务列表和 Agent 工具读取解析与索引重建任务的英文原文。解析弹窗以所属任务的列表更新为信号，从 `documentParseReceipt` 读取活动收据的阶段标识，并按当前界面语言显示。共享解析的新等待者从当前阶段开始观察，磁盘收据只保存生命周期状态。`tests/host/enrichment-parse-phase.spec.ts` 和 `tests/client/enrichment/parse-dialog-locale.spec.tsx` 覆盖活动阶段传输和运行中切换语言。

普通条目的元数据审批绑定实例、条目身份与版本、原始快照、规范化修改和已解析的合集。预检生成差异，执行时重新计算并逐项核对指纹，防止审批期间目标或归属变化。标注编辑的审批绑定实例、版本与该实例上的规范 ref；执行前比对实例，实例已切换则以 `ZOTERO_WRITE_CONFLICT` 拒绝，因为对象键按实例唯一。单项 PATCH 后回读核验；批量 POST 仅在回显缺少内容证据时合并补读一次，不能用后续读取覆盖矛盾的回执。见[审批与批量清理测试](../tests/tools/write/metadata-cleanup.spec.ts)和[回执核验测试](../tests/local/write/metadata.spec.ts)。

## 状态、存储与一致性

### 传输状态与模型制品

已提交的传输配置若无法构建，service 保留提交状态，把 `transport` 标为 `failed` 并注销写入工具；状态探针不再访问 provider，后续 provider 调用以 `ZOTERO_TRANSPORT_UNAVAILABLE` 失败。写入工具注册成功但 `zotero/write-enabled` 监听器失败时，`writeSurface` 标为 `degraded`，写入入口以 `ZOTERO_WRITE_SURFACE_FAILED` 失败；两者都在下一次成功应用后清除。降级、重试与诊断由 `tests/host/settings.spec.ts`、`tests/host/diagnostics.spec.ts` 覆盖。

语义模型按物理模型键保存到 `<modelDir>/releases/r-<uuid>/`。安装器在隔离发布目录完成全部下载和摘要校验后，以原子替换 `<modelDir>/active.json` 作为唯一激活提交点；读取器只解析该指针选中的完整发布。强制重装失败保留旧指针，旧发布仅在新发布激活后清理。移除操作在同一模型锁下撤销指针并清理 catalog 管理的发布文件。`tests/unit/enrichment-model-installation.spec.ts` 覆盖旧指针保留与清理结算；`tests/host/enrichment/model-removal-safety.spec.ts` 覆盖移除。

### 产物存储与交付收据

活动的 `ParsedArtifactStore` 实例对应一个规范化的输出目录。每次写入尝试都会递增代次并使库存失效，包括失败的写入。所有在途写入结束后代次才稳定。完整来源快照按 journal/revision 缓存；冷读并发最多 8 项，快照前后 revision 必须一致，最多重试 3 次，仍持续变化时明确失败。单来源查找仍读取 journal 和目标记录，并显式返回 I/O 错误。`tests/host/enrichment-source-snapshot.spec.ts` 验证修订缓存、不可变快照和并发冷读合并。

保存超预算结果前，交付流程先确认包含计划内容寻址文件引用的有界收据能放入内联预算，再将完整结果存为附件并返回收据；存储失败会明确报错。收据按发布时间保留每会话最近 128 次、全局最近 1,024 次交付，call/job 双键共同淘汰；删除收据不删除宿主保留的会话历史文件。坏收据逐条备份隔离。内联预算与收据保留由 `tests/host/result-delivery.spec.ts`、`tests/host/result-retention.spec.ts` 覆盖。

### 轨迹持久状态

会话工具卡从结算事件读取有界展示摘要。学术只读工具保留模型原文；超出展示预算的完整数据保存为附件，宿主通过记录的事件坐标交付。后台卡按调用、作业 ID、所有者及当前会话可见的结算记录核对结果；分叉只读取分叉点前已结算的后台结果。后台卡索引与 `job_output` 使用的近期交付收据分开保留。`tests/host/result-route.spec.ts` 验证授权读取和分叉边界。

[客户端](../tests/client/workspace/SourcesTab.projection.spec.tsx)显示 `zoteroSources` 的状态，投影缺失时不从聊天事件重建。只有宿主持有完整分支历史。

投影版本 9 在结算事实中保存 PTC 去重标记及可证实的事件坐标。宿主从会话事件重放恢复旧 checkpoint。每个活动分支维护自己的派发 ID 集合，只把新增结算事实应用到索引。分页使用同一索引并按偏移取切片，同一视图复用过滤位置。宿主在读取分页前后检查会话权限。`tests/host/source-page.spec.ts` 验证分页和权限。

### 科研产物修订

出处按产物和修订保存；跨范围复制继承各修订的原出处。存储排序序号与会话事件坐标独立。科研来源核对只接受已保存的科研记录选择，宿主在读取前后检查轨迹会话及实际来源会话的权限，并核对事件和记录身份。缺少可靠坐标时，在有权访问的候选会话内有界查找；匹配有歧义时不选取记录。浏览器以临时侧栏呈现结果，主区保留文献轨迹。`tests/host/research-origin.spec.ts` 验证旧记录查找、PTC 子调用及双重权限。

文献轨迹投影从 Harness 成功结算事件读取会话科研产物。跨会话记录以版本化、追加式的哈希修订保存在 `ctx.storageDomain`。工作区身份取宿主稳定标识；独立 SOP 默认保存在会话，复合流程保存在当前工作区，档案范围通过 `promote` 或 `import` 显式写入。导入会复制完整输入祖先及其来源记录，来源保留原会话、调用、工具、Zotero 实例和附件指纹。每次提交保留精确上游修订，并发更新保留多个修订头，待显式合并。阶段计划变化会使引用旧协议修订的下游产物进入待复核状态。分叉独立重放继承的事件，来源查询使用已结算的调用 ID。工作区、档案分页沿用会话授权端点；缺少持久化能力或工作区时返回不可用状态。恢复或打开来源会核对当前 Zotero 实例和附件指纹，未匹配来源仍可查看其保存证据。结算、重放与分叉由 `tests/host/research-tool.spec.ts`、`research-workflow.spec.ts`、`research-workflow-fold.spec.ts` 覆盖；祖先复制、并发修订与分页由 `tests/host/research-store-copy.spec.ts`、`research-store-concurrency.spec.ts`、`research-page.spec.ts` 覆盖。

持久研究存储按范围维护 scope 状态、artifact 目录页、artifact 索引、revision 历史页、mutation journal 及其索引。每次写入先落 journal 索引，再写 journal 页，最后写 pending 标记并应用索引更新；恢复按 pending 重放未完成 mutation，没有 pending 的孤儿 journal 由索引定位并整组丢弃，清理只按 mutation id 选择页，从不枚举表。完整 `load()` 遍历该范围的全部 artifact 和 revision，验证索引身份、记录哈希、修订头和祖先完整性，再重建内存索引。`summaryPage()` 只读取所需目录页及该页 artifacts 的当前修订，`historyPage()` 只读取指定 artifact 对应的历史页，`loadArtifactPage()` 读取目标修订及其输入和父修订祖先。首次打开新存储域时清除旧 v2 域（`legacyResearchDomain`，其 `batches` 表用 `legacyBatch` 形状）的 records、batches 与 heads，再置全局 `resetComplete` 标记；清理或标记失败会关闭新域，允许后续重试。此清理是 alpha 阶段已接受的数据重置，旧格式不提供兼容读取，发布说明须按 `development.md` 声明。`tests/host/research-store-migration.spec.ts` 验证旧域清理，`research-store-journal.spec.ts` 验证孤儿 journal 清理、pending 重放与可重试的残缺 journal，`research-store-pages.spec.ts` 与 `research-store-performance.spec.ts` 验证分页读取范围，`research-store-integrity.spec.ts`、`research-store-restore.spec.ts` 和 `research-store-copy.spec.ts` 验证损坏拒绝、恢复与复制。

### 文献面板一致性与变更流

宿主在一次写入成功后，经唯一写入接缝把 `writeEffects` 的结果发布到 `zotero.libraryChanges` 流：成功写入发 `committed` 帧，已提交但未核验的写入发 `uncertain` 帧，拒绝和失败不发布。帧携带 `sequence`、`source`、`library`、`serverId` 和可枚举时的 `refs`；子对象写入把父对象 ref 一并列入 `refs`，失败或无 ref 时退化为库级帧（省略 `refs`）。单帧 refs 上限 256，超过或跨库时省略；待发队列上限 64，溢出或传输配置变化时发布 `resync`。宿主以 `changedSince(ref, revision)` 判断某条目在给定 revision 之后是否受影响，库级帧与 `resync` 使所有条目失效。`tests/unit/library-changes.spec.ts`、`tests/host/write-publish.spec.ts` 覆盖帧构造与发布边界。

变更流只覆盖本插件发起的写入（Agent 写入，以及面板、阅读器提交的所有者写入），不覆盖直接在 Zotero 客户端中的修改；在 Zotero 中直接改动后，用户需重试列表或重新打开条目以读取最新内容。`src/client/components/library/library-changes.ts` 的 `followLibraryChanges` 随插件 UI 挂载在授权 `zotero/libraryChanges` 后打开，按 Connection generation 维护一条流，拒绝缺少 baseline 或序号倒退的帧，序号跳跃或流错误时发 `resync` 并上报；generation 丢失时立即发 `resync` 并关闭当前流，generation 恢复后以新 baseline 重连。`tests/client/library/library-changes-follow.spec.ts` 覆盖这些路径。

客户端把 `item` 资源注册为 `dsh-resource://zotero-item/v1/<scope>/<ref>` 协议提供器，基于条目详情与最近变更（保留 64 帧）计算修订下限；受影响变更或 `resync` 使当前读取中止并重读。条目资源在 pin 撤销时释放变更与访问订阅，未授权时报告 `denied`，地址不合法时报告 `zotero/item-address`，读取失败报告 `zotero/item-read`。`tests/client/item-resources.spec.ts`、`tests/client/item-resources-provider.spec.ts` 覆盖。

宿主在 `zoteroLibrary.item` 返回不含子项的条目详情时，为调用方 peer 铸造 `parentProof`；证明绑定 peer、ref 与当时的修订号，有效期 5 分钟，最多保留 256 条并在 peer 断开或卸载时清除。可复用的证明让同一父项在过期和撤销前无需重复读取其存在性：`childPage` 只接受同一 peer、同一 ref 且自铸造后父项未受变更影响的证明，跳过父项存在性检查；读取期间父项发生变更时抛出 `zotero/item-stale`。客户端遇 `zotero/item-stale` 时重读父项取得新证明并有限重试子分页（详情加载最多 2 次、单个子页 1 次），耗尽后以 `libraryErrorStale` 显示可重试错误。`tests/unit/parent-proofs.spec.ts`、`tests/host/library-parent-proof.spec.ts`、`tests/client/library/library-feed-stale.spec.tsx` 与 `library-child-feed.spec.tsx` 覆盖。

### 浏览器与组件缓存状态

文献面板的浏览位置使用 v3 格式，按浏览器、Zotero 实例 `serverId` 和会话隔离。保存库、范围、关键词、模式、排序、筛选、分页、展开前缀、选中条目、窄屏分区和滚动位置；不保存目录载荷。临时隐藏、切换会话或打开阅读器后返回，保留当前标签页的位置，`allItems` 也不会中途重置。清除会话浏览位置由面板标签菜单触发，与恢复配置继承值分开。存储读取或写入失败会就地显示错误与重置入口。切换库、保存搜索或回收站总是清空关键词与附加筛选，保留检索模式和排序。

期刊指标的成功结果保存在 `$DSH_HOME/cache/zotero-journal-metrics/`，重启后可复用。关闭功能会隐藏指标并取消请求。

学术检索的全文缓存在 `$DSH_HOME/cache/zotero-scholarly/` 下，每个 key 保存一份 JSON 正文。内存与磁盘记录均在获取后 7 天过期；每次写入先清理过期记录，再按写入时间从旧到新回收，使磁盘正文总量保持在 128 MiB、记录数保持在 256 条以内。缓存由系统管理，不提供独立设置。

### 解析产物与任务回执

容量不足时，界面显示可重试错误。完整文档在解析标签页关闭前持续占用浏览器预算；刷新准备失败时保留上一份完整结果。

解析产物按内容指纹（来源、模式与 PDF 字节的 SHA-256）写入 `<outputDir>/<sha256>/`，包含 `full.md`、`meta.json`（来源、模式、任务 ID、文件清单；`pro` 且 MinerU 返回 `total_pages` 时另含页数），精准模式另含 `content_list.json`；`meta.json` 最后写入，作为目录完整的提交标记。

解析文档的全文检索索引保存在 `<outputDir>/index.db`。修改解析输出目录后，插件使用新目录里的索引。已有 Markdown 可通过全文检索回填索引，也可在解析管理页手动重建。

缓存分两层：内容产物按指纹命中；`<outputDir>/sources/records/` 按 canonical source 的 SHA-256 记录最近一次产物与源戳，别名与批次发布格式见本页；`mode` 记在 artifact meta 与内容缓存键中。本地附件比较大小与修改时间；URL 源发一次不带凭据的 HEAD。URL 源命中要求匹配 ETag，或同时匹配 Last-Modified 与 Content-Length，且所有共有校验信息不得冲突。无有效校验信息时重新获取文档并按字节指纹查找内容缓存；探测失败明确报错。有效命中只读本地产物，不下载 PDF、不请求 MinerU。来源元数据中的 URL 只保留 origin。

任务回执保存在 `<outputDir>/tasks/<sha256>.json`，文件权限为 `0600`。上传完成即删除签名 URL。用户显式解析时可续挂仍有效的任务；上传前、上传后的任务在满 24 小时后均视为过期，当次显式解析会清除并重新提交。轮询次数耗尽、任务终态失败或成功落盘均清除任务记录；损坏 JSON 或非法任务结构先清除再重新提交，存储读取、删除失败仍明确报错。POST 提交不重试；GET/HEAD/PUT 对瞬时错误最多重试两次，遵守 `Retry-After` 和阶段/总时限。

会话操作回执与 source-generation 指针独立保存在 `$DSH_HOME/zotero-receipts/parse-jobs/`（`DSH_HOME` 默认 `~/.dsh`），目录权限 `0700`、文件权限 `0600`；修改解析产物的 `outputDir` 后，重启仍可按原会话和 operationId 查询已完成回执。同一 operationId 对不同配置的再次启动仍明确拒绝。

输出目录在首次解析时校验：Schema/表单拒绝相对路径；不存在、不可写、realpath 后指向敏感系统目录（含 macOS `/private/etc`、`/private/var` 与 `~/.ssh`、`~/.gnupg`）或经符号链接逃逸时，以 `ZOTERO_ENRICHMENT_OUTPUT_INVALID` **fatal** 失败。免费接口超限（>10 MiB）时以 `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT` 失败，不截断。

解析编排默认总时限 30 分钟、轮询 900 次（2 秒一次）；提交/单次轮询 60 秒，签名上传 20 分钟，结果下载 10 分钟，源 PDF 传输 20 分钟，缓存 HEAD 15 秒。有效短文档保留解析原文；空文本、HTML/XML 错误页、无效 UTF-8 与损坏的内容列表以错误失败。同一份字节在同一 `EnrichmentService` 实例内只解析一次；一个调用者取消不影响其他等待者。

解析任务收据与 artifact 来源指针分属两个提交，来源指针证明 generation、source 和 artifact ID。进程重启后读取仍为 pending 的收据时，宿主按收据中的来源、generation、解析模式与当前配置的输出目录检查该指针并校验 artifact；若主产物已提交，则原子补写 completed 收据并返回同一 artifact 回执；没有匹配产物时，任务结算为 cancelled。恢复只读已提交产物，不再次请求 MinerU。`tests/host/enrichment-parse-jobs-persistence.spec.ts` 验证收据写入缺口恢复。

## 并发、资源与隔离

### 交互串行化

结构化消歧只在 Agent 工具层发问。普通读取、面板与写入预检使用领域候选事实。根会话一次只有一项交互，等待期间不占用 Zotero 请求槽；插件卸载或 Turn 取消撤销未结算问题。宿主答案按本次问题 ID 与精确选项标签映射，再复核服务器、对象和候选事实。研究记录保留人工指定与机器匹配的区别。`tests/tools/resolve-ambiguity.spec.ts` 验证分页、宿主答案和变化检测。

### 重建与并发配额

重建传输层时，旧请求尚未结束，新实例不能再获得一份并发配额。只共享有界的派生值，或生命周期绑定到窗口或会话的资源。缓存可变状态前，先明确谁负责管理、何时失效。重建后的并发配额由 `tests/host/read-gate-rebuild.spec.ts` 覆盖。

### 资源边界

以下上限由代码常量固定，测试名指向覆盖该机制的 spec。

| 边界         | 上限                                                   | 实现                                                    | 验证                                              |
| ------------ | ------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------- |
| 全文文档缓存 | 2 篇、64 MiB、120 秒                                   | `src/enrichment/service.ts`                             | `tests/host/enrichment-publication-reads.spec.ts` |
| 语义向量缓存 | 16,384 项、64 MiB                                      | `src/enrichment/semantic/vector-cache.ts`               | `tests/unit/semantic-vector-cache.spec.ts`        |
| 持久向量库   | 128 个产物、每产物 2,048 条文本、96 MiB、单向量 16 KiB | `src/enrichment/semantic/persistent-vector-database.ts` | `tests/unit/semantic-vector-persistence.spec.ts`  |
| PDF 证据扫描 | 256 页、5 秒、引文 2,000 字符、4 页并发                | `src/client/reader/pdf-evidence.ts`                     | `tests/client/reader/pdf-evidence.spec.ts`        |
| 证据排序输入 | 500,000 字符                                           | `src/local/retrieve.ts`                                 | `tests/local/retrieve/retrieve-ranking.spec.ts`   |

写请求的 1 MiB 载荷上限见[配置](configuration.md)。

### 语义读取生命周期

本地语义：排名 scope 在任何来源 I/O 前 `admit()`，固定已提交配置、模型目标与服务世代，整次读取在 `finally` 释放；加载在该 scope 上立即开始，准入后的模型切换不会把这次读取换到另一份模型上。模型切换只在新模型加载成功后提交；旧实例等最后一个 scope 与实际推理结束再释放；持久向量存储按输出 root 租赁，root 切换后旧库等在途排名释放再关闭，卸载时排空并关闭全部 root；常驻模型在 `semanticIdleTimeoutMs`（默认十分钟）无请求后回收。`tests/host/enrichment-vector-store-lifecycle.spec.ts` 验证 root 切换及卸载时的关闭次序。

### 作业取消链

作业取消链是 `registry.kill`、注册表调用该作业的 `cancel` 钩子、钩子中止生产者信号、生产者结算，最后才移除注册记录。等待生产者结算是上游 `dsh-jobs` 契约（"owner and service disposal cancel live work and await compliant producers"）的要求，因此这一步不设超时：生产者结算前注册记录保留，组件卸载同样等待。每个生产者都必须响应收到的 abort，否则卸载会停在这次等待上。`tests/unit/job-runner-cancel.spec.ts` 钉住 kill 到信号中止这段链路。

## 安全与信任边界

### 信任范围

文档传输、索引查询、模型安装和 URL 阅读的信任范围各自独立。某一用途允许访问的站点不自动获得其他用途的授权。参见[路由策略](../scripts/fake-ip-guard.mjs)、[MinerU 凭据隔离](../tests/host/enrichment-transport.spec.ts)和[安全政策](../SECURITY.md)。

### 提示词工具面

模型步骤的提示词工具面必须与该步骤真正可见的工具一致。原生根读取 `ToolStep.declarations`；声明 `run_code` 的 PTC 根合并该步骤固定的程序绑定。受限代理和子代理由宿主作用域过滤，因此 `tools:sdk`、`zotero:policy` 与 `scholarly:policy` 使用同一来源。私有兼容访问和复核触发见[开发留意](development-notes.md) DN-62；`tests/unit/step-tools.spec.ts`、`tests/host/write/prompt-ptc.spec.ts` 与 `tests/scholarly/prompt-ptc.spec.ts` 覆盖该回归。

工具定义在提示词组装时读取已提交的配置上限，原生 schema 与 PTC SDK 均显示该说明。跨工具路由要求步骤声明涉及的全部工具；无步骤或作用域不匹配时只呈现常驻策略。配置关闭写入、写面故障、步骤未获写入口分别提示；执行授权由写门与宿主守卫独立检查。`tests/host/write/prompt-policy.spec.ts` 覆盖旧会话中路由撤回和信任规则保留。

### 批量操作与归档

批次绑定原始 Agent 和确认时的 PDF 清单。Workspace 归档准入将整批报告为一项工作，包括尚无子 job 的间隙；「停止并归档」关闭后续派发并让当前批次操作结算，不取消其他等待者共享的解析。`tests/host/enrichment-batch-archive.spec.ts` 验证归档和取消时序。

### URL PDF 阅读

URL PDF 只接受当前本机 Zotero 实例的已限定附件 ref；服务自行解析 URL，拒绝任意网址输入。每个主机都执行公网地址与 DNS 校验，使用固定解析地址连接，重定向逐跳校验并拒绝 HTTPS 降级；不发送浏览器 Cookie、认证或 Referer。下载上限为 32 MiB、60 秒、最多 5 次重定向和 2 个并发，检查媒体类型与 PDF 文件头，失败不返回截断文件、不自动重试；关闭授权会取消在途下载。完整 PDF 写入随机私有临时目录，通过宿主公开文档阅读器在原会话侧栏或浮窗打开；阅读标签关闭或插件卸载时释放文件，最多保留 16 个阅读文件。保存设置和恢复标签页都不会自动发起外网下载。浏览器保存附件来源 ref，恢复的 PDF 标签可从标签菜单显式「重新载入 PDF」，重新校验授权与来源并替换原会话标签；不持久化下载 URL。此授权不启用外部索引搜索、Agent 工具或 scholarly 提示词。

## 端侧契约与界面表面

### 调用与传输契约

管理页和会话活动按会话共享 `zotero/watchBatchParse` 的快照流；`zotero/batchParseStatus` 仍用于按需读取失败页，指定 `operationId` 后拒绝读到替换批次。受限客户端的流、详情和停止权限分别授予。全文翻译的运行记录由当前浏览器的插件装配持有，按会话隔离；已保存的译文继续按文档版本和修订标识读取。`tests/host/enrichment-maintenance-endpoints.spec.ts`、`tests/client/enrichment/batch-parse-source.spec.ts` 和 `tests/client/library/parsed-translation-jobs.spec.ts` 覆盖这些契约。

方法清单由 [wire 注册表](../src/wire-schemas.ts)维护，[阅读器契约测试](../tests/host/reader-wire.spec.ts)直接比对实现。只有 `gateway/service-unavailable` 表示组件缺席。

Typert 经 Cordis traceable Proxy 调用服务方法；方法访问 ECMAScript `#` 私有成员时，brand check 会在方法体执行前失败。`tests/host/reader-translation.spec.ts` 验证阅读器模型路由。

### 组件披露

scholarly 与 enrichment 的披露由共享仲裁器按注册顺序逐条呈现；确认状态规则见[配置参考](configuration.md)。

## 设计边界

### 提示与重试

采用宿主控件，纯图标操作使用 `IconButton`。操作结果走轻提示，决策走模态框，持续状态走[共享提示](../src/client/components/notice.module.css)，阅读器问题留在工具栏。正文内只保留文档状态、表单校验和草稿丢失警示。失败使用 alert，加载和常驻提醒使用 status。

可恢复读取失败使用宿主 `FailureNotice` 与 `useRetryNotice`；远程选项菜单的重试入口使用 `useRetryMenu`。

### 悬停提示约定

`aria-label` 提供无障碍名称；悬停提示按控件形态补充可见文案。

| 控件形态                                              | 提示处理                                                                   | 验证                                                                                     |
| ----------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 纯图标按钮                                            | 必须有 tooltip，文案与 `aria-label` 同文                                   | `tests/client/components/MoreActionsMenu.spec.tsx`                                       |
| 图标+文字，提示与可见文字逐字相同                     | 不挂 tooltip                                                               | `tests/client/components/copy-and-read-states.spec.tsx`                                  |
| 图标+文字，提示给出全称、目的地或禁用原因             | 保留 tooltip                                                               | `tests/client/open/BlockedReadAction.spec.tsx`                                           |
| 文字被省略号截断                                      | 用 `Tooltip onlyWhenClipped`；原生 `title` 仅作无原语时的截断兜底          | `tests/client/enrichment/parsed-manager-actions.spec.tsx`                                |
| 按钮随容器宽度收成纯图标                              | tooltip 常驻，以共享可见性 hook 的 `disabled` 控制显隐，宽度数字只留在 CSS | `tests/client/reader/ReaderToolbar.spec.tsx`、`tests/unit/tooling/reader-layout.spec.ts` |
| 禁用态按钮                                            | tooltip 说明不可用原因，外层用 `tip.module.css` 的 `.seat` 承接悬停        | `tests/client/components/copy-and-read-states.spec.tsx`                                  |
| 有完整 ARIA 语义的非按钮控件（如 `role="separator"`） | 不用 tooltip                                                               | `tests/client/reader/ReaderPanel.spec.tsx`                                               |

禁用原因也要进入可见文案或无障碍描述。宿主 `Tooltip` 的 `disabled` 只抑制气泡，不重挂锚点；宽度变化保留焦点与过渡。
