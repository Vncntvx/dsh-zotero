<p align="right"><a href="architecture.en.md"><b>English</b></a></p>

# 系统架构

本文按运行时关注点描述系统：组件拓扑、数据流、状态与一致性、并发与资源、安全边界、端侧契约、设计边界。每条不变量给出当前实现和验证位置。配置字段、工具参数、界面呈现分别由 `configuration.md`、`tools.md`、`features.md` 拥有；上游绕行补丁由 `development-notes.md` 拥有。本文按职责组织，不按源码目录罗列实现。

## 组件拓扑与生命周期

### 组件与依赖方向

| 组件                    | Cordis 键                                 | 设置命名空间 | 默认 | 职责                                 |
| ----------------------- | ----------------------------------------- | ------------ | ---- | ------------------------------------ |
| `dsh-zotero`            | `zotero`（wire 命名空间 `zotero`）        | `zotero`     | 启用 | 连接、模型工具、文献轨迹、设置页     |
| `dsh-zotero/library`    | `zoteroLibrary`（wire 命名空间 `zotero`） | `library`    | 启用 | 文献面板的宿主端点与右侧边栏界面     |
| `dsh-zotero/reader`     | `reader`（wire 命名空间 `zotero`）        | `reader`     | 关闭 | 文档阅读器标签页与阅读端点           |
| `dsh-zotero/scholarly`  | `scholarly`                               | `scholarly`  | 关闭 | 外部学术索引检索与全文读取           |
| `dsh-zotero/enrichment` | `enrichment`                              | `enrichment` | 关闭 | 主动解析、产物查询与本地语义模型管理 |

核心持有数据面与 Agent 能力。Library、阅读器、scholarly 和 enrichment 均依赖核心。Library 将本地文库请求转发给核心，阅读器复用核心读取与写入，scholarly 授权外部检索，enrichment 提供只读产物查询与主动解析。核心通过 `FulltextEnhancer`、`EvidenceRanker` 和 `PassageLocator` 三个接口槽调用增强能力。`FulltextEnhancer` 提供两个只读方法，`lookup` 按来源查找 Markdown，`lookupArtifact` 按不透明产物 ID 解析本地产物。`PassageLocator` 用解析索引定位 `locatePassage` 的候选，未安装时回退到 Zotero 全文检索。

### 挂载、配置与卸载

加载器把默认导出的 `ZoteroService` 与校验后的配置一同挂载；插件按请求访问网络，加载阶段不发起任何外部或本地请求。`TRANSPORT_CONFIG_KEYS` 的七个键（`baseUrl`、`timeoutMs`、`maxResponseBytes`、`maxInFlightRequests`、`writeAuthorizeDeadlineMs`、`writeEnabled`、`userWriteEnabled`）任一变化时，结构性配置变更在现有实例上重建 HTTP 客户端、Provider 与写工具集；写工具集的增删随后经 `zotero/write-enabled` 事件通知依赖组件。其余限额由 Provider 实时读取，不触发重建。

组件卸载时撤槽、停止新准入、终止自己启动的解析与下载作业并等待清理；已接纳的前台读取作用域排空后释放。本地终端子进程使用上游 `scrubbedParentEnv()`：它在删减凭据形状与 `DSH_*` 之后补回宿主代理变量，使子进程与宿主使用同一网络路径；调用方显式传入的环境表按同一规则处理，但不补代理。

### 宿主契约适配

`ctx.zotero` 是核心服务边界；Typert 服务与 wire 端点见「端侧契约」。宿主契约中依赖具体 pin 的镜像、私有路由与控件适配不写进本节：它们属于 `development-notes.md` 的上游补丁，本条目不复制补丁的成因与退出条件。

## 数据流

### 本地读取

面板经 `ctx.zoteroLibrary` 调用 browse/collectionPath/search/item/childPage/export；`useLibraryFeed` 合并同请求并做短 TTL 缓存，按 `serverId` 重新键入，只缓存成功读取。模型工具经 Provider 读取搜索、条目、附件、批注、笔记与上下文；scope 名称与 item type 词汇由本地缓存目录解析；`trash` 只属于面板，模型工具 schema 不提供。

阅读器从 Zotero 返回的附件确定父条目，并将已核验的文库及服务器身份带入父条目读取。阅读器通过核心读取父条目和限量子条目，即使 Library 已关闭。附件和笔记分别翻页。已加载的笔记可跨页批量选择，笔记写入后刷新列表。切换到同一条目的 PDF 时先重新解析本地文件，各附件保留各自的阅读状态和几何位置。`tests/host/reader-details.spec.ts` 验证群组文库读取、子条目分页和会话授权。`tests/client/reader/ReaderDetails.spec.tsx` 验证跨页批量引用笔记。

阅读器按宿主分屏面板的实际宽度切换工具栏和侧栏。停靠侧栏改变 PDF 视口时，适应模式以已加载页面的最大相关尺寸重算统一缩放，手动缩放保留用户设定。浏览器 `smoke:web-composition` 拖动宿主分屏手柄，核对不同页尺寸的 PDF 完整容纳在视口中。

阅读器在读取 Zotero 附件的一页原生标注前核查会话访问权限。响应保留附件的文库和实例、标注版本，以及已验证的 PDF 坐标。核心启用写入时，该端点仅对个人文库报告可写。`tests/host/reader-annotations.spec.ts` 使用模拟 Local API 验证分页、坐标、身份和权限拒绝。

阅读器在浏览器发布限量阅读历史。读取前拒绝超过 1,000,000 个 UTF-16 代码单元的序列化记录，再解析其条目。只有带服务器限定符的附件 ref 才能进入历史快照，避免旧式 ref 在实例身份缺失时跨库恢复。若存在父条目 ref，快照只接受同一服务器和文库中的条目，以免文献列表把阅读时间归给错误来源。最近阅读只显示当前带服务器限定符的文库，打开前重新解析附件，并优先显示父条目题名；旧记录缺少题名时按附件 ref 回填到快照。恢复位置还需核对文件指纹。文献面板的「最近阅读」作用域由同一快照派生，按服务器与文库筛选后直接列出，不经过 wire 检索，选中行把父条目 ref 交给详情栏。Harness 阅读标签页和浏览器页面均可见时才累计阅读时间。关闭阅读状态持久化会隐藏快照并停止保存。`tests/client/reader/reading-history.spec.ts`、`tests/client/reader/ReaderTab.history.spec.tsx` 和 `tests/client/library/reading-visits.spec.tsx` 分别验证存储、计时和列表更新。

历史 PDF 引用从已完成轮次中已接收的用户及引导消息的 Composer 引用块读取。阅读器按当前会话权限再次解析完整限定的附件 ref，即使同一附件已打开也重新读取当前文件。PDF.js 可在独立 Worker 校验整份 PDF 的 SHA-256 期间显示页面。仅在指纹一致时复用页码和坐标。旧指纹仍可打开附件，并显示版本无法核验提示。阅读器导航和引用测试覆盖权限收回、版本不符和引用页缺失。

文献轨迹用全文检索结果自带的限定附件 ref 和片段预览定位原文。阅读器在会话文件权限下读取当前 PDF。若片段来自 MinerU 产物，先核对产物记录的 SHA-256 与当前 PDF 一致。阅读器最多扫描 256 个物理页，每页上限为 16,000 个 UTF-16 代码单元，扫描时限为五秒。匹配区分大小写，归一化空白和常见连字。只有完整扫描才能确认唯一命中。唯一命中会打开对应页，文本层可用时绘制临时证据区域。跨页命中从第一个已核验页打开，并在各页文本层渲染时标出对应文字。重复命中分别显示各个出现位置，包含同页的重复位置。未完成或未找到时显示相应状态。跳转、取消和卸载均会停止扫描。客户端证据测试覆盖附件路由、匹配、产物版本、取消和迟到的响应，Chromium PDF smoke 核对叠加层与已渲染文字的位置。

模型选区翻译只在用户明确提交后发送限长选段。宿主在准备适配器调用后复查会话访问权限，只返回完整结果。模型翻译使用固定 provider 与模型配置。固定路由通过 `ctx.llm` 调用，只要求会话访问授权，跟随会话模型时还要求原 Agent 持续拥有该会话。单边配置在模型调用前拒绝。整篇 Markdown 的分块、重试、输出预算与浏览器缓存见[文档阅读器](reader.md#预算与上限)。

阅读器通过受会话权限约束的 Remote 读取选中的笔记，并向核心显式请求原始 HTML。独立笔记标签页由 Zotero 条目规范 ref 和会话标识，单独检查笔记权限并按需加载阅读器界面。宿主验证条目类型后才返回内容。响应同时提供笔记版本和限长纯文本。浏览器在惰性模板中解析 HTML，用固定的元素和属性重建富文本；链接和外部图片保持惰性。用户明确请求图片时，阅读器检查笔记、附件定位和 Workspace Files 权限，再读取由 Zotero 确认为同实例、同库且属于该笔记的本地位图附件。单张限 2 MiB，关闭笔记时释放本地图片 URL。普通条目读取和模型工具仍按纯文本输出笔记。`tests/host/reader-note.spec.ts` 和 `tests/client/reader/ReaderDetails.spec.tsx` 分别覆盖读取和显示边界。

阅读器的文本附件标签页重新解析带实例限定符的 Zotero 附件，确认本地附件类型后才通过 Workspace Files 限量读取。支持 HTML、XHTML、Markdown 和纯文本。HTML 以无活动内容的元素重建。Markdown 渲染不继承上级的文件或图片解析器，并事先替换所有 Markdown 图片。前缀读取可带提示显示和引用正文范围，完整读取才记录内容指纹。

PDF 与解析标签页只有在带实例限定符的附件 ref 和完整 SHA-256 相符时才传递选中文字。PDF 端按会话权限检查指定附件的缓存并打开不透明产物 ID。解析端再次校验缓存元数据后搜索渲染后的文本块。逆向操作在会话文件权限下解析同一附件，并复用 PDF 证据定位。只有唯一匹配才绘制区域或高亮文本块。缓存坐标通过同一个文档租约读取。主机校验内容列表摘要，只读取最多 240 条、256 KiB 的平铺列表，并验证物理页索引与 0–1000 的整数坐标。坐标不可用或来源页面方向未经验证时，可回退到记录的物理页。PDF 选区按页码与重叠面积匹配唯一缓存条目，然后才回退到 Markdown 文本。产物测试及浏览器验收覆盖无效或缺失坐标、多个重叠条目和正向页面插图的双向跳转。

解析条目引用复用 Composer 引用卡片，保留产物 ID、条目类型、附件 ref、PDF SHA-256、物理页及可选的归一化坐标。历史引用核验身份、指纹及坐标后，复用 PDF 证据定位器。每次定位区域都重新读取当前 PDF，即使该标签页已经打开。坐标无法核验时使用已记录的物理页。引用 Markdown 选段时还会在 UTF-16 范围之外记录限长文本前缀。如果记录了前缀，只有渲染范围的文字与其相符时才会高亮。

关闭 PDF 截图预览会取消待完成的解析区域跳转。失去缓存读取权限时，截图预览和 PDF 选区都会取消待完成的跳转。从解析文档跳转回 PDF 时，发起新跳转、切换解析产物、关闭解析标签页或撤销附件定位与文件读取权限中的任一项，都会取消待完成的跳转。切换选区也会取消当前选区的查找。相同文字、物理页和偏移量构成同一个选区，重复上报时继续查找。截图预览可以在用户明确请求后读取同一附件指纹下的 MinerU 缓存文字。主机只接受每页一个、限制在 0–1000 坐标内的区域，且仅引用完整落入截图的文字或标题块，跨边界或缺失页会标记为不完整。请求复用解析缓存摘要校验和现有会话读取权限，不上传截图或重新提交解析。截图、选区和解析文档测试覆盖迟到的响应、撤权及重试。

读并发由 `searchConcurrency` 与 `graphConcurrency` 约束；候选与附件扫描共享检索预算，预算为 1 时串行；批量 get 在传输容量允许时为交互读取保留一个槽位。笔记正文使用 `Total-Results` 和实际返回行数分页，扫描上限为 `maxNoteScanRecords`。分页期间总数或库修订变化时，本次扫描作废；修订已核验的部分索引仍可复用。导出的非 `citation` 格式单次取回全部条目（上限 50），`bibtex`/`biblatex` 另发一次元数据批请求，`citation` 按 50 分批；面板只取渲染文本/引文。

保存搜索和全文查询在发布或复用筛选索引前核对完整的有序候选键。相对日期和全文索引更新都可能在库版本不变时改变候选。探测最多读取 1,000,000 个键，并在服务端缩短页面或响应触及 `maxResponseBytes` 时续读键页，验证实例、库版本、总数及键的唯一性。`tests/local/search/search-persistence.spec.ts` 覆盖索引复用、同版本候选变化和响应上限。

工具 schema 的 `default` 只是不参与验证的 JSON 注解，默认值由工具代码应用；互斥组合按参数是否存在校验（省略 retrieve mode 的契约是 evidence）。

原文检索用 BM25（k1=1.2、b=0.75）按条目内片段语料排序；查询侧去掉功能词与重复词项，零分段落不进入词面路线。混合排序器对查询的每个表述分别在两条路线中评分，再融合词面与语义排名。单次检索的证据排名输入上限为 500,000 个字符；全文输入同时受 `maxFulltextChars` 和该总预算约束。enrichment 模型启用时，`EvidenceRanker` 槽换装词面+语义混合排序器；RRF 用于合并排名。`search-text.ts` 保持镜像 Zotero 的 `normalizeForSearch`；`includeTrashed` 不出现在检索工具 schema。

全文读取先查同源有效 Markdown；未命中时本地读取 Zotero `/fulltext`，学术读取沿已有授权下载 PDF 后抽取文本。`complete=true` 一次返回整篇有界文档或 spill 句柄；窗口链通过 `nextStart`/`continuation` 无损续读。每次续读先核对源戳；来源或代际变化时拒绝该次续读。完整内容哈希按原始 UTF-16 代码单元计算。不存在产物或源戳变化是正常未命中；权限、I/O、协议损坏明确报告。

文献轨迹从会话事件增量折叠，按窗口交付列表头并携带截断前的精确聚合（过滤计数、段落总数、导出去重数、每个列表的精确 total）；窗口后的列表由核心 `sourcePage` 按页补齐，续页必须携带上次的 `revision`，轨迹变动以 `ZOTERO_SOURCE_PAGE_STALE` 拒绝。证据事实保留附件、匹配方式与匹配字段；只有成功且结构合法的调用产生事实。

论点关联由读者编辑。浏览器会话存储最多保留 32 个论点，每个论点最多 24 条关联，总长度最多 256 Ki 个 UTF-16 代码单元。每条关联保留片段、来源及附件 ref，以及可用的检索和位置标识。只有当前投影中可唯一匹配的片段才可从论点打开阅读器，定位仍经过来源详情中的相同核验流程。

### 本地写入

阅读器以独立的 `userWriteEnabled` 状态开放个人库标注操作，不依赖 Agent 会话状态。用户提交编辑时携带表单显示的版本，领域层从锁定实例读出对象、核对标注类型和版本，再带版本条件 PATCH；冲突时刷新列表，由用户决定是否重新提交。Agent 发起的标注写入仍通过会话审批。`tests/local/write/annotations.spec.ts` 验证 Local API 请求及过期版本拒绝，Reader 测试验证 owner 入口在空白会话可用。

阅读器通过 PDF.js viewport 转换文本节点的矩形坐标，每个物理页提交一条原生标注。选区缺少页面几何或文本被截断时禁用创建。Agent 创建的标注计划审查展示各页原文、颜色与评论；用户直接提交时由领域层直接处理，并在锁定的 Zotero 实例中校验目标附件后提交批次。回执逐页报告结果。PDF 浏览器 smoke 验证旋转后的逆向跨行、跨页选区，宿主与 Local API 标注测试验证审批路径、原生请求及部分失败或提交情况不明的回执。

阅读器在标量编辑使用的同一版本下合并标注标签变更，保留未移除标签类型。用户删除前在标签页确认具体标注，随后由 owner 直接写入执行单条版本化 DELETE；Agent 操作沿用会话审批。版本过期时刷新列表，提交情况不明时返回标注 ref 供用户核对。Local API 标注测试校验版本头、标签保留和删除结果不明的处理。

取消编辑或删除标注时，若原阅读器标签页仍可见，焦点回到该标签页内触发操作的按钮。`tests/client/reader/ReaderTab.annotations.spec.tsx` 覆盖同时打开同一附件的两个视图，以及焦点回调前隐藏或关闭原标签页的情况。

阅读器的用户提交通过核心 Markdown 笔记流程创建关联笔记；Agent 写入仍经会话审批。编辑流程在锁定的 Zotero 实例中核对表单显示版本，只在解析确认的普通文本片段位置写入转义文本及可选粗体、斜体或代码格式，保留周围 Zotero HTML、引文属性、标注反链及图片。片段内格式选区使用提交文字的半开 UTF-16 偏移，写入前校验两个边界，再转义并包裹选中文字。领域层重读保存的笔记以核验版本与内容。永久删除使用相同版本校验及单条目 DELETE。草稿按 DSH 会话及带服务器限定符的条目存入浏览器会话存储。存储拒绝写入时，当前浏览器标签页在内存保留最多 16 条记录，包括覆盖旧存档的清除标记。版本不一致或提交结果未核验时，用户可以打开只读草稿并复制原文。经核验的保存会清除草稿。`tests/local/write/reader-notes.spec.ts` 验证标记保留与回读。宿主和客户端笔记测试覆盖 owner 写入、Agent 审批、冲突和草稿恢复。

所有写入经 `ctx.zotero` 的统一接缝。Agent 写入必须通过 `writeEnabled`、只读预检、`ctx.approval.request` 与计划审查卡。文献面板和阅读器的 owner 提交由 `userWriteEnabled` 与宿主验证的 owner Remote principal 授权，随后沿用相同领域层、串行写入闸和 Local API 授权，并独立于 Agent 会话审批流程。Zotero 在鉴权时消耗一次性密钥，授权到发送完成期间独占；整次读改写周期含 15 分钟总时限，覆盖排队与授权。每条请求发送前重新核验配置代次；代次已变化时不发送请求。批量写最多 50 项，按依赖层先子后父；每项回执必须证明索引、身份、版本和全部提交字段，缺失或矛盾返回 `committed-unverified` 且不重试。

笔记比较 HTML 结构，只接受已核实的 Zotero 外层包装、控制字符清理与 HTML 解析等价形式；标签与集合按集合比较；个人库关系 URI 统一为本地身份。合集永久删除在计划审查前绑定解析后的 ref、server ID、目标版本、库版本及完整后代 ref/版本清单；审批后重新采集并比较快照，只有快照未变化时才在库版本前置条件下用一条批量 DELETE 删除目标与后代。Agent 全文替换笔记也会在计划审查前绑定 ref、server ID 和笔记版本，审批后仅在版本未变时写入。其他集合、笔记与合集归属由 `preflightWrite` 校验目标，并在写入前重读当前状态。计划卡的自由文本意见一律拒绝当前写入，即使同一答复选择 Apply。保存的检索在 PATCH 后重读并验证名称、全部条件与版本。`tests/tools/write/delete-collection-drift.spec.ts` 与 `tests/host/write/note-baseline.spec.ts` 验证审批后的子树和笔记版本漂移不会产生写请求。

`src/shell-write-detector.ts` 在 `tools/pre-execute` 把可识别的 Local API 写命令提升为一次预运行审批；它只覆盖已识别的命令形状，运行期拼出的请求是已知盲区。

### 学术检索

组件是否挂载就是授权。索引检索只访问 `SCHOLARLY_HOSTS` 白名单；开放获取 PDF 臂离开白名单时还要过公网地址门。融合以强标识（正式 DOI、PMID、PMCID、arXiv ID）优先；无共享标识时，标题词集合完全相同、第一作者姓氏与名首字母一致、双方年份相差不超过一年才合并；版本关系合并为一条，主记录取正式版，版本元数据保留在 `ScholarlyPaper.versions`，撤稿只在同一记录内传播。

引用工具按请求格式解析正文并核对 DOI：CSL-JSON 需可解析、非空标题与匹配 DOI；BibTeX 需 `@type{...}` 结构与匹配 `doi`；RIS 需 `TY`/`ER`/`DO` 结构；`text` 拒绝空正文与明显 HTML 错误页。HTTP 2xx 不是引用有效性的证据。`scholarly_verify` 对裸 DOI 只核对标识符与撤稿状态，完整参考文献只比较实际提供的字段，未提供字段为 `not-compared`。

### 文档解析

解析目标只接受 `{kind:'attachment',ref}` 或 `{kind:'url',url}`：具体子附件、顶层 PDF 附件或公开 PDF URL；拒绝主机路径、会话文件、原始字节与未知字段。请求携带会话与每次用户操作的幂等标识，模式固定为已提交配置快照。用户确认后才调用 enrichment 端点；上传要求组件启用、具体目标、远端动作与会话检查。学术检索或 `allowUrlPdfRead` 的阅读授权不授予上传。

解析 job 用真实 `ctx.jobs` 承载，按来源、模式与代次共享 `ParseFlight`，各会话只能读取或取消自己的任务。取消同步、幂等发出中止，`done` 在真实清理后落定；关闭界面只释放观察；明确取消、会话关闭或卸载撤销等待者，最后一个等待者离开才中止共享解析。重新解析使用新 generation，完整写入新产物后才原子切换源指针；失败或取消不删除上一份有效产物。

解析回执包含目标身份、代次、模式、缓存或新产物、fingerprint、artifact revision、实际可得页数、字符数与有界预览；错误消息先去除 URL、路径与凭据，再限制为 256 字符。回执不泄露主机路径、签名 URL、token 或正文日志。会话操作回执与 generation 指针位于独立的 `$DSH_HOME/zotero-receipts/parse-jobs/`，不随产物目录变化；代次目录索引收据和来源 generation，删除只枚举目标代次的索引目录，写入与删除由跨进程锁串行；上传前后任务记录满 24 小时过期，轮询耗尽清除续挂记录。面板解析 job 的完成通知绕行见 `development-notes.md` 的 DN-1。

### 文献轨迹

轨迹只展示本会话读类工具与导出产生的事实，不记录写入或库外文献。投影状态版本为 8。`zoteroSources` 投影是浏览器读取轨迹的唯一来源；投影缺失、pending 或 failed 时只呈现对应状态，不从 `ChatSnapshot` 或会话事件重建。分块 ledger 记录需要去重的 PTC 调用和未完成调用，旧 checkpoint 由宿主从持久事件重放。活动分支复用分块累计计数和 PTC 去重集合，分页从增量索引读取。`tests/host/source-ledger-cache.spec.ts` 检查历史、分叉和长会话追加。运行中、失败、已停止的调用只计入 `operations`，不进入成果；没有条目 ref 的检索另计入 `searchOperations`。检索 episode 按 identity 折叠；`evidenceMatch` 由客户端用状态探针物化。完整事件与正文由宿主保留，分页读取不截断正文。

定位出处的会话查询从宿主完整投影读取已记录的证据预览。批注评论与 PDF 引文分别保存，笔记坐标以其规范纯文本为准。全库查询同时要求会话与全局调用权限，查询本机 Zotero 和已提交的解析缓存。解析索引只从本机核验链接附件的缓存身份。宿主在查询后再次核对授权和会话身份。解析索引未命中时，宿主搜索最多八个本地候选，同时读取最多两个条目的证据。缺失条目会跳过，其他读取失败会取消同批读取并返回错误。开启诊断后，`locate.passage` 记录回退耗时与成功状态。回退测试覆盖取消与错误处理，性能测试核对候选数、并发数和固定样本的 HTTP 请求数。

## 状态、存储与一致性

已提交的传输配置若无法构建，service 保留提交状态，但把 `transport` 标为 `failed`；状态探针不再访问 provider，后续 provider 调用以 `ZOTERO_TRANSPORT_UNAVAILABLE` 失败。写入工具注册成功但 `zotero/write-enabled` 监听器失败时，`writeSurface` 标为 `degraded`，写入入口以 `ZOTERO_WRITE_SURFACE_FAILED` 失败；两者都在下一次成功应用后清除。

### 解析产物

产物目录以 `<outputDir>/<sha256>/` 存放 `full.md`、`meta.json`（精准模式另有 `content_list.json`）与 Markdown 引用的 `images/`；`meta.json` 最后写入作为提交标记。源映射按 canonical source 的 SHA-256 存在 `sources/records/`，每个 artifact 的别名清单保存在 `sources/artifacts/`。多别名发布先原子写入 `sources/transaction.json`，再幂等应用记录与别名变更，最后更新 revision 并删除 journal。读取将未完成 journal 作为批次覆盖层，确保别名更新整体可见。单条查找只读 journal 和对应 source 文件；每次写入只更新相关 source 记录。管理库存仍合并记录与产物目录以识别孤儿、悬空映射与损坏 meta。`tests/host/enrichment-source-publication.spec.ts` 覆盖 journal 重放、别名原子性和宿主文件锁；`tests/host/enrichment-artifact-store.spec.ts` 覆盖单条来源查找与库存。

语义模型按物理模型键保存到 `<modelDir>/releases/r-<uuid>/`。安装器在隔离发布目录完成全部下载和摘要校验后，以原子替换 `<modelDir>/active.json` 作为唯一激活提交点；读取器只解析该指针选中的完整发布。强制重装失败保留旧指针，旧发布仅在新发布激活后清理。移除操作在同一模型锁下撤销指针并清理 catalog 管理的发布文件。`tests/unit/enrichment-model-installation.spec.ts` 覆盖旧指针保留与清理结算；`tests/host/enrichment/model-removal-safety.spec.ts` 覆盖移除。

删除必须先独占 generation、中止并等待所有相关解析实际结算，再清掉全部别名键、任务文件、该 generation 的解析收据与内存记录，并先失效绑定该产物的读租约；首个 orphan 尚未创建 `sources/` 时，删除仍须安全建立索引锁目录。完整 canonical URL 只在 host 磁盘与 `meta.json.sourceUrl` 中用于恢复孤儿 target，不进入 identity、回执、wire 结果或显示字段。

产物根必须是当前用户所有、组与其他用户不可写的 POSIX 目录；祖先须归当前用户或 root，或具有 sticky 保护，任何可被其他用户写入的祖先必须有 sticky 保护；新建目录 0700。提交元数据记录 Markdown、可选内容列表与全部图片的 SHA-256，每次读取验证摘要与字节/字符边界；缺少摘要的旧产物显式无效。Windows 不以 POSIX uid/mode 判定 ACL。

ZIP 先验证目录、local header、数据描述符与条目范围一致，再只解压被选择的文本与引用图片。deflate 的原生 `maxOutputLength` 限制实际输出；输出长度、消耗的压缩长度与 CRC 必须全部匹配；originalSize 仅作元数据。Worker 设置堆/栈限制与 30 秒截止，取消后等待退出再释放槽位；未引用条目仍计入目录与范围预算，不解压。

### 写代数与缓存

活动的 `ParsedArtifactStore` 实例对应一个规范化的输出目录。每次写入尝试都会递增代次并使库存失效，包括失败的写入。所有在途写入结束后代次才稳定。源索引按调用读取，I/O 错误会明确返回。

SQLite 解析索引以 MinerU 已提交的 Markdown 为数据权威。每个解析输出目录在 `<outputDir>/index.db` 保存独立的 SQLite 数据库。FTS5 分区使用固定名称，可随目录迁移，通过 WAL 事务发布完整代次。解析提交和删除维护索引，库或合集检索会回填已有产物。产物删除先提交目录、来源指针和任务收据，再清理 FTS；清理请求以产物代次和 Markdown 摘要写入独立的持久队列，FTS 清理失败时删除仍保持已提交，后续前台搜索会重试带版本信息的清理。核验后的库存按稳定发布代次复用。补录提交通过暂存段落表的产物索引定位行，并在同一事务发布新增和删除。候选在排名前按当前 Zotero 实例、有效来源与合集成员资格过滤，返回的偏移量以已校验的 Markdown 为准。受限范围使用独立的文档长度和词频统计，范围外产物不参与排名。单篇证据排序使用内存 BM25 和可选的本地 ONNX，解析索引负责跨文档候选召回。真实 SQLite 的代次、范围及原文区间由 `tests/host/enrichment-parsed-index.spec.ts` 验证。

库与合集检索以当前 Zotero 实例和库修订确认候选成员表的缓存命中。交付前重新批读命中项的附件与父项，校验来源戳和原文摘要，再确认库修订。`tests/local/parsed-search-authority.spec.ts` 验证成员表复用、跨修订失效及命中项重读。

`lookupArtifact` 按 store 实例、稳定发布代次与产物 ID 缓存 Markdown。缓存命中时核对元数据和正文的文件修订，以捕获同目录中其他 store 的写入。读取期间若代次发生变化，则不写入缓存。目录切换、丢弃和卸载均使旧正文失效。缓存最多保留两篇文档，总量不超过 64 MiB（按 UTF-16 计量）。`tests/host/enrichment-publication-reads.spec.ts` 验证同目录的替换、失败发布和删除。全文工具可显式保留已授权的有界正文十分钟，每会话最多四份、全局最多十六份及 32 MiB。令牌绑定会话、provider、来源和当前产物代次。`tests/tools/retrieve-fulltext-snapshot.spec.ts` 验证续读请求数、会话隔离、过期和撤权。

### 解析译文缓存

解析文档的完整译文与对齐分块存放在浏览器 IndexedDB（数据库 `dsh-zotero-parsed-translation`，对象仓库 `translations`）。主键由解析产物 ID、内容指纹、目标语言和翻译任务版本组成。`[artifactId, fingerprint]` 复合索引用于重开标签页时恢复该文档版本的最近结果。历史引用核对译文的目标语言、引擎、任务版本和原始选区。最多保留最新 6 份，每份文本上限为 3,000,000 个 UTF-16 代码单元；每次写入与淘汰在同一事务中完成。配额不足时删除最旧记录并重试一次。重试仍失败、文档超出上限或 IndexedDB 不可用时，译文仅保留在内存，任务视图记录 `too-large`、`quota` 或 `unavailable`，译文区提示刷新后会丢失。首次使用时清除旧的 `dsh-zotero:parsed-translation:v1:` localStorage 键。插件卸载时先将进行中的任务标记为取消，再中止任务，避免清理注册表后补发失败通知。`tests/client/library/parsed-translation-indexeddb.spec.ts`、`parsed-translation-storage.spec.ts` 与 `parsed-document-translation.spec.tsx` 验证容量、配额、恢复和提示。

### 结果交付与收据

保存超预算结果前，交付流程先确认包含计划内容寻址文件引用的有界收据能放入内联预算，再将完整结果存为附件并返回收据；存储失败会明确报错。收据按发布时间保留每会话最近 128 次、全局最近 1,024 次交付，call/job 双键共同淘汰；删除收据不删除宿主保留的会话历史文件。坏收据逐条备份隔离。

解析检索的出处引用保存在持久收据和会话呈现元数据中。模型侧附件公告按内联预算依次省略预览和出处列表，用 `detailOmitted` 标记。`tests/host/result-delivery.spec.ts` 核对同一结果的附件、收据、会话元数据和公告字节数。

浏览卡片保留最多 20 行完整前缀，并在 6 KiB 行预算内计入 JSON 分隔符；保留真实分页与返回计数，以 `omitted` 明示未展示行。写入在计划前与服务批准前检查标量，HTTP 编码前限制为 1 MiB，正文不截断。前台提升竞态只发布一次附件，未提升候选不把正文复制到 job outcome。卸载关闭新准入，最多等待 5 秒；已进入发布的工作保留域句柄直到结算。

### 轨迹持久状态

投影版本 8 在结算事实中保存 PTC 去重标记。宿主从会话事件重放恢复旧 checkpoint。每个活动分支维护自己的派发 ID 集合，只把新增结算事实应用到索引。分页使用同一索引并按偏移取切片，同一视图复用过滤位置。宿主在读取分页前后检查会话权限。`tests/host/source-page.spec.ts` 验证分页和权限。

### 外部缓存

学术全文缓存按 key 存 JSON 正文，内存保留 8 条索引；读结果分 `hit`/`miss`/`corrupt`，损坏条目被驱逐并记录。驱逐立即使内存条目失效；磁盘清理失败作为本次读取的问题返回；冷读只采纳未与写入或驱逐交错的快照，迟到的字节不能重新进入内存。

`include:["fulltext"]` 读取当前全文索引清单（`/fulltext?since=0`），返回各附件的全文索引版本；它不是从库事务游标计算的增量，不能据此判断附件何时重新索引。回收站降级推导只有两侧清单都完整时才给出条目，残缺输入不得当作删除证明。

### 科研产物修订

文献轨迹投影从 Harness 成功结算事件读取会话科研产物。跨会话记录以版本化、追加式的哈希修订保存在 `ctx.storageDomain`。工作区身份取宿主稳定标识；独立 SOP 默认保存在会话，复合流程保存在当前工作区，档案范围通过 `promote` 或 `import` 显式写入。导入会复制完整输入祖先及其来源记录，来源保留原会话、调用、工具、Zotero 实例和附件指纹。每次提交保留精确上游修订，并发更新保留多个修订头，待显式合并。阶段计划变化会使引用旧协议修订的下游产物进入待复核状态。分叉独立重放继承的事件，来源查询使用已结算的调用 ID。工作区、档案分页沿用会话授权端点；缺少持久化能力或工作区时返回不可用状态。恢复或打开来源会核对当前 Zotero 实例和附件指纹，未匹配来源仍可查看其保存证据。Host 测试覆盖真实工具结算、重放、分叉隔离、祖先复制、并发冲突及行级失效。

跨范围存储先按稳定 ID 幂等写入来源与检索记录，再写修订记录；修订记录是可见提交点。重试会比对已有记录的哈希和内容，冲突时拒绝覆盖。修订头由追加式记录日志重建，因此依赖记录写入失败时不会暴露未完成修订。叶级 SOP 合同校验允许产物类型、必需字段、来源类别、原文定位、检索调用和缺失值状态；复合阶段还校验声明的输出类型与 SOP 定义及精确上游输入。

学科档案随 `ResearchQuestion` 的 `protocol` 行传递，指南依次采用显式参数、协议档案和 `general`。指南报告已挂载组件及阶段所需工具，Agent 在当前工具范围确认入口后选择本地降级路径。Harness 不向工具执行上下文开放工具注册表反查，因此插件不会在工具内部模拟运行时工具目录。

投影也从成功结算的指南和同轮原生或程序化工具起始事件读取协议激活及预算入场。检索尝试包含失败结果，检索、读取、匹配、获取和核验均计入流程预算。批量读取按唯一文献计数，轮次结束时解除激活，恢复协议时继续累计使用量。后台证据需有原始确认和成功结算的自有生产任务，两者均与收据的调用和作业 ID 对应。交付预算较小时，精简收据会省略科研预览。验证包含原生宿主调用、工具事件回放、存储恢复、预算累计、有无托管存储的收据和浏览器修订分页。

## 并发、资源与隔离

传输层持有跨传输重建的全局在途请求闸门（`maxInFlightRequests`，默认 8）：缩容时已接纳请求先排空，扩容时按顺序释放等待者；响应读取受 `maxResponseBytes` 限制；超时由融合 deadline 与调用方取消信号共同管理。
进程级缓存只允许两种形态：有界纯 memo，或绑定窗口/会话生命周期的资源闸门。引用身份 memo 500 条、证据语料 8 条/1 MB、阅读器标签标题 64 条、笔记草稿 16 条都只保存派生值且逐出有界；PDF 前台队列由 `pdf-runtime` 的 lifetime 创建并在 teardown 中 abort，取消同时从 `pending` 移除；解析译文的 IndexedDB 单例可被测试注入替换并随页面生命周期结束。跨度超过单次调用、没有失效条件的可变业务状态不得放在模块级。

解析任务收据与 artifact 来源指针分属两个提交，来源指针证明 generation、source 和 artifact ID。进程重启后读取仍为 pending 的收据时，宿主按收据中的来源、generation、解析模式与当前配置的输出目录检查该指针并校验 artifact；若主产物已提交，则原子补写 completed 收据并返回同一 artifact 回执；没有匹配产物时，任务结算为 cancelled。恢复只读已提交产物，不再次请求 MinerU。`tests/host/enrichment-parse-jobs-persistence.spec.ts` 验证收据写入缺口恢复。

解析索引和语义模型的子进程在启动时复用 Harness 的环境变量清理规则。

文档读取用 `documentArtifact`：`open` 携带客户端 UUID `requestId`，绑定真实 peer、会话、原 Agent 与 open 时固定的 store，返回读取 lease、图片 manifest 与首块正文；`page`/`image` 按 lease 读取固定版本；`release` 按 requestId 幂等释放。正文块上限 65,536 字符；读取前与异步 I/O 后复核授权。源换代与目录切换不影响旧快照；browserPeer 可被浏览器连接共享，页面关闭由显式 release、一次性期限与资源预算共同兜底，不能只依赖 `peer.signal`。

ZIP 解包、引用分析与内容列表校验在独立 Worker 完成；父线程验证闭合消息，持久化只接收归一化负载；发布运行使用 `lib/enrichment/zip-worker.js`。归档准入的并发与队列上限实时取自配置的 `artifactReader`；`ParseFlight` 必须收到实时限额策略，用默认策略构造会让这两个配置静默失效。

本地语义：排名 scope 在任何来源 I/O 前 `admit()`，固定已提交配置、模型目标与服务世代，整次读取在 `finally` 释放；加载在该 scope 上立即开始，准入后的模型切换不会把这次读取换到另一份模型上。模型切换只在新模型加载成功后提交；旧实例等最后一个 scope 与实际推理结束再释放；常驻模型在 `semanticIdleTimeoutMs`（默认十分钟）无请求后回收。

ONNX Worker 运行在宿主拥有的子进程中。子进程通过 IPC 接收当前 Harness 包解析表，Worker 使用正式的 profile bootstrap。推理保持校准时的批次划分和张量形状，每段分词一次，只读取池化所需输出。到达模型打开或推理截止时间时，宿主结束子进程并等待退出，WASM 堆随进程释放。

每个模型使用独立 worker：打开时限 180 秒，单次推理时限 120 秒。超时后终止线程并等待退出，再打开下一个模型；取消操作只结束调用方的等待。worker 返回的向量逐批核对数量、Float32 类型、维度和有限值。终止的常驻模型不再服务新 scope；后续请求从磁盘重新打开。bundle 校验、tokenizer 和 ONNX session 均由 worker 持有；manifest 单次读取上限为 64 KiB，拒绝符号链接，并逐文件校验 SHA-256。查询与改写每条最多 2,000 字符；含前缀的嵌入文本最多 131,072 字符。含 padding 的批次按 32,768 token 拆分，保留所有行且每行只编码一次。每代向量缓存最多允许一个推理 batch 在途，跨请求最多 16,384 项 / 64 MiB。持久向量库 `vectors-v2.sqlite` 以 `(artifact, generation, model, digest)` 为行键，其中 `digest` 标识分块文本；相同文本跨 chunk 复用向量，不受位置影响。每个产物最多保留 2,048 条唯一文本向量；全库上限为 96 MiB，按 `touched` 淘汰。升级时删除旧 `vectors.sqlite`，缓存因此冷启动一次。

确定性缺失或损坏的 bundle 最多缓存 16 个身份快照；复用前重新比较规范目录、catalog 指纹及目录、manifest、全部 pinned 文件的 identity（dev/ino/size/mtime/ctime 或缺失）。路径安全拒绝、I/O、运行时、取消和超时不缓存；排名失败不回退到词法结果。

## 安全与信任边界

本地 API 只支持环回地址（`127.0.0.1`、`localhost`、`::1`），固定 API 版本 3；`Zotero-Server-ID` 校验实例身份；严格禁止重定向；响应读取受 `maxResponseBytes` 限制。

外部出口按白名单判名，端口只允许 80/443（显式拼写等同默认端口）。离开白名单的开放获取 PDF 臂还要解析主机名并拒绝任何非公网单播地址（含 NAT64/IPv4-mapped 内嵌地址），把已验证地址钉进 undici 连接，逐跳重定向重新过词法门与解析门。fake-IP 例外只适用于已审阅白名单主机的 HTTPS 目标、HTTPS 公网 PDF 与 HTTPS MinerU；明文 HTTP、URL PDF 与模型下载仍要求真实公网地址。代理路由与地址钉住互斥，外部出口只用同一份 undici 的 `publicFetch`。两处自持传输带 `proxy-exempt:` 注释；URL PDF 与 MinerU 的代理路由分别由 `tests/host/library/url-pdf-egress.spec.ts`、`tests/host/enrichment-transport-egress.spec.ts` 覆盖。

MinerU API 主机固定为 `mineru.net`，`Authorization` 只发往该主机；签名上传、结果 CDN 与缓存 HEAD 不携带凭据。签名上传不附加任何 header；非 2xx 正文有界截断并去 URL。阶段时限包括 30 分钟总预算、900 次轮询、提交/轮询 60 秒、上传 20 分钟、结果下载 10 分钟、源传输 20 分钟与 HEAD 15 秒；上传前后任务记录满 24 小时过期。

URL PDF 阅读由 `library.allowUrlPdfRead` 独立授权；下载检查逐跳重定向、HTTPS 降级、类型、PDF 文件头、32 MiB、60 秒与两并发；撤销授权取消在途请求。浏览器只保留来源附件 ref，恢复的阅读标签通过显式重载重新下载并替换原标签。

模型下载只允许固定种子主机、按 revision 的 URL，并在每一跳把主机回钉到所选镜像的种子域（`hf-mirror.com` 或 `huggingface.co`/`hf.co` 子域）；仍逐跳重校验 HTTPS 与公网地址，并执行字节上限与 SHA-256 校验；host 路径不支持代理，CLI 支持 `--proxy`。解析页远端图片在显示前转换为普通链接，只有产物携带的本地图片经受控 Blob URL 显示；代码块中的示例不改；上游 renderer 先接受远端图片再调用 pathImages，因此拒绝策略在本地语法树阶段完成。

凭据：学术检索与 MinerU token 都是 `ctx.credentials` 的引用，每次调用解析；引用无效、服务缺失、值为空或含非法字符时 fail closed（`ZOTERO_SCHOLARLY_CREDENTIAL_UNRESOLVED`、`ZOTERO_SCHOLARLY_CREDENTIALS_UNAVAILABLE`、`ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`），不降级为匿名或免费。上游 `resolveCredentialRef` 在未挂载 credentials 服务时会回落到启动环境，本仓库因此保留本地按调用解析装配，服务缺失仍是失败。Zotero 写授权存于 `dsh-credentials`，不进入插件配置。

## 端侧契约与界面表面

宿主通过四个 Typert 服务在 `zotero` wire 命名空间注册端点。`ZoteroRuntime` 负责 `status`、`resolveAttachment`、`diagnostics`、`reportClientError`、`openProtocol`、`revokeWriteGrant`、`sourcePage`、`locatePassage`。`ZoteroLibraryService` 负责 `browse`、`collectionPath`、`search`、`item`、`childPage`、`export`、`readUrlPdf`、`releaseUrlPdf`、`journalMetrics`、`refreshJournalMetrics`，以及 owner 直接提交的新建文献与合集、合集重命名与精确子树删除预览/确认、条目对象图移入 Trash 的预览/确认、链接笔记创建、保存检索创建/重命名/删除和 Trash 恢复。破坏性确认绑定 Zotero 实例、根对象版本及完整子对象清单，提交时由核心写入层重新读取并复核快照；变化时拒绝写入。`ReaderService` 负责 `readerTranslate`、`readerDetails`、`readerTitle`、`readerPdfDigest`、`readerNote`、`readerWriteNote`、`readerAnnotations`、`readerCreateAnnotations`、`readerUpdateAnnotation`、`readerDeleteAnnotation`。`EnrichmentService` 负责主动解析、产物回执、已解析文档管理与语义模型管理。统一的 Typert 实现适配器在结构化 Remote 错误中保留领域错误码。取消和传输错误由 Gateway 处理。只有确切的 `gateway/service-unavailable` 表示组件缺席。

Typert 经 Cordis traceable Proxy 调用服务方法；方法访问 ECMAScript `#` 私有成员时，brand check 会在方法体执行前失败。`tests/host/reader-translation.spec.ts` 验证阅读器模型路由。

文献面板使用期刊指标 Remote 和已生效设置。面板加载 Zotero 条目后，在有列表候选时按当前页条目的刊名去重并查询。配置了详情指标时，选中条目的查询独立发起，并具有更高优先级。宿主在独立授权开启时解析凭据，合并同一刊名的在途查询，请求启动间隔至少 500 毫秒，并遵守 EasyScholar 的 Retry-After 等待时间。成功结果以密钥与规范刊名的组合摘要为索引，原子写入宿主缓存，最多保留 512 条。记录保存规范刊名、指标和查询时间。六小时内复用结果。设置中的 `refreshJournalMetrics` 使用相同队列更新当前密钥保存的所有期刊，汇报成功数与失败原因。刷新失败时保留已有记录。最后一个调用方取消等待时中止查询；撤销授权或更换凭据会使内存代次失效。查询只向固定 HTTPS 端点发送期刊名与密钥，不跟随重定向。跨重启复用、密钥隔离和刷新失败的回退由 `tests/host/library/journal-metrics-cache.spec.ts` 验证。

宿主以 `officialRank.all` 为准，并用 `officialRank.select` 补齐缺少的指标。`customRank` 为 `null` 时视为没有自定义评级。EasyScholar 的成功响应可能将 `officialRank.all` 和 `officialRank.select` 同时置为 `null`。两者为空且无自定义命中时，宿主缓存空的成功结果。实际错误只向客户端返回分类，避免透出可能包含密钥的原始响应或连接错误。

EasyScholar 返回 `40006` 表示密钥的累计查询额度已耗尽。宿主结束该密钥当前待处理的查询，保留已有缓存，并在一分钟内直接返回额度状态。更换密钥后可立即恢复查询。

浏览器先加载 `lib/client.js`。文献面板及其直接写入控件分别按需加载 `client.library-panel.js` 和 `client.library-write.js`。打开阅读器标签页或展示带阅读引用的已完成轮次时加载阅读器界面，打开 PDF 时加载 PDF 运行时和 Worker。阅读器界面因宿主未公开 `texParses` 而暂时携带 KaTeX parser，使用独立的懒加载体积上限；启动包仍受 804 KiB 上限约束。所有表面在 `remote.zotero` 挂载后注册。`whileServed('library')` 控制文献面板、配置行和请求。共享 DTO 不导入宿主执行上下文或全文 spill 实现。写入审批上下文和 job kinds 由宿主入口持有。浏览器单独编译且无 Node 全局。声明门禁检查 TypeScript 实际解析的文件清单，拒绝宿主 jobs、tools 和 agent 根入口。

阅读器文本附件页和解析结果页在按需加载的界面代码中应用 Markdown 图片策略，再把文本交给宿主渲染器。图片策略使用与 pin 宿主同源的 math grammar（`src/sources/vendor`，由 pin 哈希锁定）：宿主判定为非法的 TeX 不再遮住其中的图片节点，远程目标会在渲染前变成显式链接。启动包负责准备资源和检查权限。解析页加载与图片测试覆盖界面代码加载失败，并验证远程图片仅呈现为链接，不发起图片请求。

普通会话打开后，可在两个轮次之间编辑阅读器本地草稿或向模型提交选段。宿主为所属会话解析 Agent，随后复查权限。Agent 发起的 Zotero 原生写入须在 Harness 轮次中经过会话审批和计划审查。用户在阅读器中明确提交的写入由宿主验证 owner principal，并由 `userWriteEnabled` 独立授权，因而可在没有活动对话时使用。Harness 计划预览获得焦点时，阅读器标签页保持挂载，关闭标签页时取消工作。宿主测试验证请求结构和撤权，打包 Web 验收通过单次许可后拒绝计划，并核验 Zotero 未发生写入。

表面包括文献轨迹（`conversation.view`，id `zotero`，order 30）、文献面板（`sidebarRightTabs` + `sidebar.right.pane.tab`）、会话面板文献段（`conversation.session.panel.section`）、对话选区的定位出处菜单（`conversation.chat.text-interaction`）、回合证据（`conversation.chat.turnTail`）、工具卡片（`tool.call.toolview`）、设置与插件管理（`plugins.bundle.config` 等）、右键菜单（`contextMenus`）、文档预览动作（`sidebar.right.tab.document.actions` / `.unpreviewable`）。面板的数据面、访问门禁、会话绑定与导航状态以 `src/client/**` 的实现为准；布局档位在 `library.module.css`，用户可见行为在 `features.md`。

PDF、文本附件和 Zotero 笔记的选区操作由 `zoteroSelection` 菜单承载。文本附件与笔记在菜单打开时绑定选区文本和范围，供复制、引用、翻译与摘录图片使用。摘录图片的几何和文本布局同步捕获，预览首次遇到 KaTeX 公式时加载共享字体。字体加载或图像解码失败时使用标准文字排版。

披露：组件被 serve 且本浏览器尚未确认该披露时显示；确认按浏览器保存，客户端观察到组件关闭即撤销，之后重新 serve 再披露；存储失败时由会话状态承载接受与撤销。scholarly 与 enrichment 各一条披露，由共享仲裁器按注册顺序显示，不叠加模态框。

已解析文档管理页按 `listParsedDocuments` 窗口加载；行按 artifactId 打开、重新解析或删除，删除先确认并刷新已打开解析页。解析结果页的地址只包含会话与附件 ref（URL 来源用 artifactId），宿主 `useResource` 完成正文校验后先发布正文，再读取和解码插图。刷新期间保留旧正文，直到新正文通过校验。单张图读取或解码失败时保留正文和其他插图，并显示失败的文件名。解析回执触发当前会话已打开页面的更新：客户端用免租约 `meta` 确认来源的当前索引，附件页保留地址并刷新，产物页通过 `replaceTab` 保留原位置，切换清理旧选区和 blob URL。

FTS5 覆盖率按已提交产物的 artifactId、sourceId、generation 与 Markdown 摘要核对当前分区。重建作业将重新分词的段落逐篇写入私有暂存数据库。发布前在产物锁内重新核对代次和摘要，再用一个 SQLite 事务替换分区数据与 FTS5 表。取消、产物版本漂移或重建失败保留上一个已提交分区。索引通过子进程拥有 SQLite Worker。取消后，Worker 在查询和分批写入之间检查共享取消状态。同步 SQLite 语句持续阻塞超过 250 ms 时，宿主终止子进程，等待 SQLite 事务和文件锁释放，再恢复调度。空闲索引关闭时由 Worker 关闭 SQLite 连接，子进程须在一秒内退出。界面只在可见且有活动作业时持续读取进度。

批量解析先在同一 Zotero 实例和库版本下逐页读取 PDF 附件元数据，按父条目键分批补齐文献字段，并按会话保存带过期时间的清单快照。确认请求绑定清单、选择集合与操作 ID；全选表示该快照的全部 PDF 减去明确排除项。后台队列逐项接纳到现有解析作业，同一批次同时运行一项，复用单篇解析的代次、来源锁、回执和授权复查。取消撤销当前批次对解析的等待并跳过尚未接纳的附件。批次摘要随宿主和会话生命周期保留，单篇持久回执沿用现有存储。

解释/提问卡要求模型以 `mode="fulltext"`、`complete=true` 一次读取整篇有界文档；结果带 `spillRef` 时用宿主 `read`/`grep` 读句柄，否则读内联正文；完整读取不可用时回退窗口链。随后按界面语言分块解释（一句话主旨、论证位置、实质内容、范围与依据），引用原文或文献细节前先核对。界面语言只存在于浏览器，客户端把语言名写进 prompt；该上游缺口的补丁见 `development-notes.md` 的 DN-49。

导航：`useLibraryNavigation` 管理连续前缀、库版本、在途去重、最多四个导航任务；存储采用 v4 键与格式，按实例与会话隔离，只保留状态与视图标记。`collectionPath({library, ref, libraryVersion})` 经 `ctx.zoteroLibrary` → `ctx.zotero` → Local Provider，使用 browse 能力门控；返回根至目标的真实合集行与库版本，结束时用轻量列表读取校验版本。合集与保存搜索分页必须携带有效 `Last-Modified-Version`，双端 codec 拒绝缺失版本。条目详情在 Local API 提供对象版本时透传该版本，供后续面板编辑按版本提交。

诊断：500 条进程内环形缓冲记录 HTTP 请求、工具调用、job 状态、配置变更、写门禁、shell 直写检测、连接探测与降级；`tool.result` 在结果发布时记录，失败为 warn 并带稳定 `errorCode`，`ms` 从进入 `tools/execute` 到结果发布。默认不记录请求行；开启诊断后额外记录并合并连续相同条目。`zotero/diagnostics` 按时间倒序返回快照；前端诊断卡只在开启诊断且面板可见时轮询。记录只在内存，不落盘、不外发遥测；HTTP 记录不含响应体与文献正文。

## 设计边界

文献库默认只读；Agent 写工具由 `writeEnabled` 单独控制并要求会话审批与计划审查，面板和 Reader 用户提交由 `userWriteEnabled` 单独控制。两者都只修改个人库（`zotero://user/0/`）并经过共享写入领域层。本地请求严格限制在环回地址，拒绝重定向；外部学术检索由 scholarly 授权，用户主动的 URL PDF 阅读由文献面板独立授权；MinerU 请求只由用户针对具体目标主动提交的 enrichment 解析任务发起；本地语义不联系 MinerU，模型下载独立发起。

通用助手不因存在上游近似物就增加依赖：代理对安全截断保留 `src/utf16.ts` 的本地实现，避免为单函数把 `dsh-output-retention` 提升为生产依赖并加入 client 图白名单；错误消息保留 `src/errors.ts` 的既有渲染，避免对象 reason 的可见文案变化；记录判定保留 `src/json.ts` 的 record-only 收窄，上游 `hasPlainPrototype` 同时接受数组，不能替代该守卫。

无常驻轮询守护进程与遥测收集；核心、scholarly 与 enrichment 的长任务都由 `ctx.jobs` 承载。后台解析与下载在卸载时中止并等待清理，已接纳的前台读取作用域排空后释放。文献轨迹只展示本会话读类工具与导出产生的事实，不记录写入，也不含库外文献；回收站是文献面板专有范围，模型工具 schema 不提供。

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
