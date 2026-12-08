<p align="right"><a href="skills.en.md"><b>English</b></a></p>

# 研究 SOP 技能参考

技能是分阶段的指令。模型先从短目录选择技能，再通过 Harness 的 `skill` 工具加载完整 Markdown SOP；完整正文不进入常驻 system prompt。目录保留技能名称和短描述，仍会占用少量 Token。

技能目录的 name 与 description 统一使用英文，中文提问由模型跨语言匹配，`tests/host/skill-contracts.spec.ts` 断言描述中不含中文字符。模型按所需交付物选择技能。

所有研究 SOP 与组合工作流只对模型开放，注册时固定 `modelInvocable: true`、`userInvocable: false`，用户不得从 `/` 技能列表显式选择。`tests/host/skills.spec.ts` 断言目录中每个技能的调用策略。

## 选择技能

| 技能                                | 组件      | 输入与产出                                           | 职责边界                                               |
| ----------------------------------- | --------- | ---------------------------------------------------- | ------------------------------------------------------ |
| `zotero-research-landscape`         | Scholarly | 研究问题 → 检索日志、主题簇、锚点与待核实空白        | 开题与主题发现，不做种子论文引文追踪                   |
| `zotero-citation-lineage`           | Scholarly | 种子 DOI/arXiv/PMID → 有向引文边及未覆盖分支         | 引用关系不等于支持或因果；相似关系单列                 |
| `zotero-paper-digest`               | 核心      | 单篇文献 → 元数据、核心论点/证据片段与 BibTeX 简报   | 单篇速读提炼，不做多篇横向对比或主题扩展               |
| `zotero-evidence-synthesis`         | 核心      | 固定 2–12 篇文献 → 带出处的实验/方法比较矩阵         | 比较研究证据，不检查草稿逐条主张                       |
| `zotero-manuscript-reference-audit` | 核心      | 用户提供的草稿/书目 → 主张、引文、记录、原文的核对表 | 不编辑文稿文件，不扩展主题检索                         |
| `zotero-library-governance`         | 核心      | 已有库的明确范围 → 字段/标签/合集差异与经审批修正    | 不发现或导入库外文献，不自动合并/删除重复项            |
| `zotero-publication-integrity`      | Scholarly | 明确可疑文献 → 身份、字段与来源报告的撤稿状态        | 调查具体疑点，不重复整稿例行核验                       |
| `zotero-literature-intake`          | Scholarly | 用户选定的库外文献 → 核验、去重、审批、入库回执      | 将用户选定的文献元数据保存至本地库                     |
| `zotero-targeted-search`            | 核心      | 问题和范围 → 检索清单及候选集                        | 按约束匹配论文；主题覆盖用版图，已定语料筛选用入库     |
| `zotero-literature-screening`       | 核心      | 候选集和纳排标准 → 逐条筛选及理由                    | 按规则判定候选集资格；查找新候选用定向检索             |
| `zotero-deep-reading`               | 核心      | 单篇论文 → 论证与证据映射                            | 追踪论点如何成立；速读取简报，可靠性用质量评价         |
| `zotero-method-reconstruction`      | 核心      | 论文方法 → 有序步骤及缺失参数                        | 重建可复现流程；结构化数值表用数据提取                 |
| `zotero-data-extraction`            | 核心      | 文献和字段 → 数值、条件及出处                        | 提取已报告的量；步骤顺序用方法重建，综合用证据比较     |
| `zotero-scientific-qa`              | 核心      | 限定问题 → 答案与反证                                | 回答有边界的科学问题；固定证据矩阵用比较               |
| `zotero-contradictory-evidence`     | 核心      | 分歧 → 可比条件及可能解释                            | 解释文献间的具体分歧；一般对齐用证据比较               |
| `zotero-research-gap-hypothesis`    | 核心      | 限定证据 → 研究空白与可检验假设                      | 界定知识边界并提出可检验假设；需要领域图谱时用研究提案 |
| `zotero-critical-appraisal`         | 核心      | 研究设计 → 分项判断及理由                            | 评价研究设计的可靠性；书目事实用真伪审查               |
| `zotero-review-synthesis`           | 核心      | 论点证据映射 → 综述草稿                              | 基于已有证据写综述；需要可复现协议时用系统综述         |

Scholarly 指 `dsh-zotero/scholarly` 组件。该组件未启用时，四个对应技能不注册。核心技能在外部工具可用时使用条件化的外部核验或全文配方，不可用时交付本地结果和证据缺口。

## 复合工作流与交接

- `zotero-systematic-review` 保存协议、筛选决定、质量评价、提取、比较、综合和引文审计。
- `zotero-research-proposal` 结合领域图和证据空白，提出竞争解释、预测和验证设计。
- `zotero-manuscript-writing` 先建立论点和证据的关系，再起草并核查引文。
- `zotero-peer-review` 逐条关联稿件问题、评审意见、核验结果和拟答复。
- `zotero-cross-study-analysis` 记录筛选、方法、数据、可比组及剩余分歧。
- `zotero-research-workflow` 负责复杂请求路由；五个模板不匹配时，可定义只包含叶级 SOP 的自定义阶段图。

复合流程在 Workspace 中自动保存。单步 SOP 默认留在会话；`promote` 提升到 Profile，`import` 复制到当前 Workspace。保存 `ResearchQuestion`，在 `protocol` 行写入 `workflow`、`question`、`scope`、学科档案和研究约束。自定义流程在协议提交中附上最多 20 个 `workflowPlan` 阶段，每阶段引用一个已注册叶级 SOP，阶段之间不得嵌套复合流程或形成循环。系统性综述及跨文献研究同时声明 `eligibility` 和 `extractionFields`。同行评议为每条意见设置稳定的 `issueId`。每个执行工作流的轮次都带协议 ID 与 `activate=true` 调用 `guide`，等待成功结算后再继续。指南列出精确的当前输入、已保存输出、流程状态及累计预算。默认跨轮次最多 3 次发现调用和 24 个不同阅读目标，每次发现至多 8 条，每个已激活轮次最多读取 12 个不同对象。批量读取按唯一文献计数，重复读取不重复消耗累计额度。用户同意改变范围后，可设 `searchLimit`（1–100）和 `readLimit`（1–500）。普通单轮请求直接查询即可。

阶段记录引用完整的当前协议及必需的上游输入。系统性综述和跨文献研究可使用有实际检索清单的候选集，也可明确记录用户直接提供的语料。筛选保留每个候选及规则版本。提取区分已报告、不可获得、未报告和不适用。比较将不可比终点放在独立组。研究提案对每个完整假设记录可执行的 `verificationDesign`。起草引用论点证据映射，审计覆盖稿件中的主张 ID。可选阶段填写理由后可跳过。允许使用部分产物的下游阶段在交接中保留已有局限。

记录合同按 SOP 和产物类型校验必需字段。证据行标注来源类别；作者报告与解释关联带定位的原文，推断和假设关联支持或限制它们的来源。检索清单关联已观测调用。未知数值使用明确缺失状态，不填入推测值。阶段声明的产物类型必须由对应 SOP 支持，交接保留精确协议和上游修订。

学科配置包括 `general`、`natural-sciences`、`materials-chemistry`、`biomedicine`、`computing`、`engineering` 和 `social-sciences`。向 `guide` 指定产物类型和学科可加载建议字段、阅读重点及评价维度。学科配置按显式 `profile` 参数、协议行保存的 `profile`、`general` 的顺序选择；协议还可保存 `discipline`、`researchParadigm`、`appraisalCriteria` 和 `outputRequirements`。指南返回可用组件、需在当前 Agent 工具范围核对的工具及本地降级说明。叙述采用直接、克制的学术表达，陈述范围和语气与证据相符，并区分作者报告、作者解释、Agent 推断和假设。

## 阶段、批处理与终止条件

每个 SOP 定义阶段、配方示例、失败处理规则和输出合同，批量读取与证据定位规则由共享合同统一约束。需要保存时，用 `zotero_research` 记录阶段结果及精确的上游修订，文献轨迹展示这些修订及其来源。

| 流程     | 顺序                                          | 默认预算与终止条件                                                                                                                                           |
| -------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 主题版图 | 界定 → 检索 → 锚点 → 主题与缺口               | 每主题最多检索 3 次，每次 8 条，详查 5 个锚点。快速梳理默认一个主题，宽范围综述先确定主题与文献预算。覆盖充分、连续两次无新增或预算用尽即结束该主题。        |
| 引文脉络 | 种子 → 首跳 → 精选前沿 → 有向关系             | 默认两跳、5 次图查询、展开 3 个首跳节点，每次 10 条。用户明确要求扩大范围时，事先确定有限深度与调用预算。找到目标路径或前沿为空即停。                        |
| 单篇速读 | 元数据与附件 → 聚焦证据 → 引用生成 → 简报组装 | 限制单篇；至多 4 段核心证据；无正文时仅摘要降级，输出即停                                                                                                    |
| 证据比较 | 固定语料/维度 → 定位 → BM25 → 比较            | 每篇最多两次 BM25（包含一次改写）；本地段落不超过 6 且遵守更小配置上限，外部不超过 5；最后可读取一个不超过 4000 字符的定向章节/片段                          |
| 写作对账 | 清单 → 身份 → 支持 → 差异                     | 按主张 ID 分批处理独立章节，共享同一文献的证据。每个唯一主张/ref 问题最多两次 BM25、每次 4 段。输入指纹变化时重跑一次匹配，每条输入均给出结论。              |
| 文库治理 | 定界 → 检查 → 变更提案 → 审批与核验           | 默认 5 页、100 条顶层条目；用户可在执行前明确扩大一次范围；不完整目录阻止写入，不常驻扫描                                                                    |
| 真伪审查 | 固定疑点 → 注册库 → 交叉索引 → 报告           | 每批最多 40 条核验；最多 10 篇疑点各交叉查一次；索引失败不改写成“文献不存在”                                                                                 |
| 文献入库 | 固定选择 → 核验去重 → 字段映射 → 审批落定     | 核验每批 40 条，匹配每批 50 条，以输入 ID 合并。宿主允许时并发执行独立核验批次。每批写操作经审批且至多 50 个，并遵守配置上限。部分提交或结果待核验时先对账。 |

已知本地 refs 优先批量读取，每次最多 50 个唯一 refs，标准字段即可；外部指纹先批量本地匹配，每条必须有唯一 `inputId` 及 DOI 或标题。不要逐篇重复扫描 DOI 全库匹配。参数名错误只允许对照 schema 修正一次，不能换名试探。

## 证据与安全边界

- 阅读时先结合附件元数据与批注定位章节，再检索相关 BM25 片段，引用原文并标注真实 locator。
- Zotero 原生批注提供 `pageLabel`；无页码的本地全文及 Scholarly 段落使用真实章节、字符或 chunk 位置定位。用户批注评论与论文原文分别标识。
- `UNVERIFIED` 表示注册库不可达，`NOT FOUND` 表示未检索到记录；相似标题需比对标识符确认身份；撤稿状态需明确标注检查日期、查询索引与缺失来源。
- 写入操作在用户明确要求后由根 Agent 执行，依次通过能力检查、审批与计划卡。子 Agent 仅返回修改提议。`committed-unverified` 或未核验项执行对账，不自动重试。
- 子 Agent 按持久会话 `origin`/`delegationDepth` 判断，包含恢复为运行时 root 的派生会话。15 个核心写工具和 Scholarly 的保存入口均被隐藏，执行 guard 也拒绝按名称绕入；根 Agent 的审批路径不变。

## 注册与维护

`src/skills/` 为纯 Host 模块。每个 SOP 独立定义 TypeScript 数据和 Markdown 指令，`definition.ts` 统一渲染共享合同及 JSON Recipe，`register.ts` 通过可选 `ctx.inject(['skills'])` 注册。核心服务按「基础设置 → 科研工作流」的选择注册 14 个专业 SOP、5 个复合模板和 1 个流程协调技能，默认全选；复合工作流自动带上必需的阶段 SOP，`researchEnabled` 关闭时核心 Skills 全部撤销。Scholarly 服务注册 4 个专业 SOP。组件或 registry 卸载时由 fiber 清理，registry 后挂载或被替换时自动重绑。

Harness 基础组合提供 `dsh-skill` registry 和 `dsh-tool-skill` 消费端；自定义组合也需要两者。依赖版本由 `npm run harness:pin -- 0.2.3-alpha.4` 生成，锁文件通过 npm 更新。

测试归属：`tests/host/skills.spec.ts` 验证组合与生命周期；`tests/scholarly/skills.spec.ts` 验证外部授权目录；`tests/host/skill-contracts.spec.ts` 双向校验全部 Recipe，把 recipe 参数、中英文工具参考的参数表与真实 schema properties 逐项对照，并递归校验嵌套键、扫描模型可见字段中的工具名；`tests/host/subagent-view.spec.ts` 验证 scoped 视图与一次性限制生命周期，`tests/host/subagent-guard.spec.ts` 验证晚注册的写工具与执行期拒绝；`tests/unit/tooling/client-graph-authority.spec.ts` 拒绝浏览器导入。测试均不访问真实文库或外部索引。

发布前运行 focused specs、`npm run typecheck`、`npm test` 和 `npm run release:check`。构建直接编译 TS 正文，无需复制 Markdown 资源。发布门禁验证客户端边界、覆盖率、构建和打包；工具字段合同见 [工具参考](tools.md)。
