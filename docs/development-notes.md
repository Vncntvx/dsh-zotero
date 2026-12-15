<p align="right"><a href="development-notes.en.md"><b>English</b></a></p>

# 开发留意

<!-- harness-reviewed: 0.3.0-rc.1 -->

当前宿主契约复核：2026-12-14，pin `0.3.0-rc.1`。本文只保留上游补丁；每条已对照当前实现与测试复核。

## 升级复核

每次 harness pin 变更都逐条核对“上游期望”：已提供就同一次改动完成迁移并删除本条；没有提供就只更新 pin 与复核日期。已适配的破坏性变更不新增条目。

`0.3.0-rc.1` 复核证据：本次 pin 变更窗口是 `dsh-v0.2.3-alpha.4` → `dsh-v0.3.0-rc.1`。窗口内 5 个破坏性提交均不涉及本插件：`3b13fbfb3b` 删除 `@deepseek-ai/dsh-client-ui-rewind`（不是本仓库依赖）、`c79555ed73` 改 subagent provider（插件不创建 subagent）、`e98d408df1` 删除 declarative agents 配置（插件不声明）、`838adce48d` 与 `c753c36ca1` 改 exec-host 命名与 bootstrap（插件不用 `ctx.host`、`execHost` 或 `sessionData`）。该窗口跨整个 0.3.0 线，`devDependencies` 中 85 个 `@deepseek-ai/dsh-*` 有 41 个存在改动，这些适配已由 0.3.0 迁移与 typecheck/测试覆盖；本条只复核上游补丁，因此沿用上一次复核基线 `dsh-v0.3.0-alpha.1`：同一组 85 个包中 82 个逐字节未变，变更的 3 个是 `@deepseek-ai/dsh-client-ui-plugin-manager`（仅测试）、`@deepseek-ai/dsh-client-ui-primitives`（`HoverCard.tsx` 与其测试）和 `@deepseek-ai/dsh-client-ui-session-panel`（新增 activity item actions 插槽与 ActivitySection 重构）；新增声明的 `dsh-fs`、`dsh-sandbox`、`dsh-working-directory`、`dsh-workspace` 在该基线窗口内也逐字节未变。只有 DN-60 涉及变更的包：`MarkdownText` 仍无 `remoteImages` 策略，`render.tsx` 的 `imageSource` 未改，`/client` 仍不导出 `parseGfmWithMath` 与 `texParses`，vendored grammar 的源文件哈希不变，补丁仍然必要。没有任何“上游期望”被提供，因此本轮不迁移也不删除条目。

## DN-1：面板解析完成通知的抑制

- **上游**：`@deepseek-ai/dsh-jobs` 与 `dsh-tool-jobs`（pin `0.3.0-rc.1`）。
- **上游特性**：面板解析 job 通过 `ctx.jobs` 承载，结算后宿主向所属会话投递“后台任务状态更新”。
- **上游缺陷**：通知只要求模型读取 job 输出；解析 job 的输出是回执（artifactId、字符数、有界 preview），没有正文或可读路径。空闲会话被 `followup` 唤醒，模型翻找主机文件并输出没人要求的报告。
- **本地补丁**：`src/enrichment/parse-jobs.ts` 的 `EnrichmentParseJobs` 以 `owner` 注册 job、`toolCall` 留空，并重叠续挂 `ctx.jobs.wait`（`holdNotice`、`PARSE_NOTICE_WAIT_MS`、`PARSE_NOTICE_REARM_MS`）；结算被记为 `awaited`，tool-jobs 的投递条件跳过它。waiter 不消费输出、不取消 job、不删除结算记录。
- **为什么是妥协**：`awaited` 的本义是“某个调用方已收到终态投影”，不等于“这个 job 不需要模型知道”；任何把 `awaited` 解释成“模型已消费”的消费者都会收到假信号。续挂依赖 Node 到期 timer 与 microtask 排空顺序。
- **上游期望**：`JobSpec` 增加 `notify?: false`（或 `modelFacing?: false`）并由 registry 带到 `JobSettledData`；或 tool-jobs 按 `JobSpec`/`JobSettledData` 中的 `toolCall` 只通知工具创建的 job。任一即可删除本补丁。
- **复核触发**：每次 `npm run harness:pin` 后；在 `node_modules/@deepseek-ai/dsh-jobs/src/types.ts` 搜索 `notify`/`silent`/`modelFacing`/`toolCall`，并复核 tool-jobs 的结算投递条件是否仍只跳过 `awaited`。
- **验证**：`tests/host/enrichment-parse-jobs-notice.spec.ts` 覆盖 completed、failed、killed、跨等待窗口，四例均为 `awaited === true`；删除 `holdNotice` 后这些用例必须失败。
- **后续处理**：改用新声明或按来源推断；删除 `holdNotice` 与两个常量；把 spec 断言换成“面板解析不产生通知、模型主动后台 job 仍通知”；同步 `architecture.md` 与 `AGENTS.md`。

## DN-5：打包冒烟必须脱离父进程的 npm dry-run 模式

- **上游**：npm 11 生命周期（Node 24.22.3 自带 npm 11.19.1）。
- **上游特性**：`npm publish --dry-run` 运行 `prepublishOnly`，冒烟内嵌套 `npm pack`。
- **上游缺陷**：`npm_config_dry_run=true` 被继承，嵌套 pack 产出 0 个 tarball，`verify:pack` 报错。
- **本地补丁**：`scripts/smoke-archive-worker.mjs` 从子进程环境移除该变量，其余 npm 设置照常继承。
- **为什么是妥协**：只覆盖这条冒烟链；新增嵌套 npm 调用要重新检查。
- **上游期望**：npm 不再把 dry-run 传给生命周期子进程，或提供显式关闭方式。
- **复核触发**：发布脚本链、npm 主版本、新增子进程调用；重跑 `npm publish --dry-run`。
- **验证**：dry-run 日志同时出现 `archive-worker pack smoke ok` 与 `verify-pack ok`；`release:check` 通过。
- **后续处理**：删除环境清理，保留“冒烟产出一个真实 tarball”的断言。

## DN-7：语义排序运行时打进包内

- **上游**：pnpm 11 `strictDepBuilds`；`onnxruntime-web` 传递依赖 `protobufjs` 的空 `postinstall`。
- **上游特性**：本地语义排序使用 onnxruntime-web。
- **上游缺陷**：依赖存在未决定构建脚本时 pnpm 整次安装非零退出（`ERR_PNPM_IGNORED_BUILDS`），桌面插件安装回滚。
- **本地补丁**：运行时不是依赖，而是打进包内的资产：`scripts/vendor-onnxruntime.mjs` 复制 Node 入口、wasm 胶水与二进制到 `assets/onnxruntime/<version>/`，写 `provenance.json`（来源、字节数、SHA-256）与 MIT 许可；`semantic/runtime.ts` 用绝对 URL 加载并把 `env.wasm.wasmPaths` 设为该目录的 `file:` URL（末尾带 `/`），这个值最终进入动态 `import()`，盘符路径会被 Node ESM 拒绝；`verify:pack` 校验哈希、许可与三个资产文件进包。
- **为什么是妥协**：资产是生成产物，升级要重建；`onnxruntime-common` 仍是正常依赖；打包产物 7.0 MB / 解包 27.4 MB（`npm pack --dry-run`，2026-11-21，其中 vendored wasm 14.8 MB）。
- **上游期望**：pnpm 允许或豁免该构建脚本，或 `protobufjs` 8.x（无 `postinstall`）。
- **复核触发**：升级 onnxruntime-web（同步 `SEMANTIC_RUNTIME_VERSION` 与精确 devDependency）、pnpm 主版本、新增运行时依赖、`wasmPaths` 的解析方式（目录 URL 形式）。
- **验证**：`vendor-onnxruntime.spec.ts`、`enrichment-semantic-runtime.spec.ts`、`build-approvals.spec.ts`、`verify-pack.spec.ts`；用 pnpm 11 把打包产物装进干净 profile 应零批准通过。
- **后续处理**：改回 dependencies，删除 vendor 脚本、包内资产与相关守卫。

## DN-9：上游「无会话面板」拒绝只是一句散文

- **上游**：`@deepseek-ai/dsh-client-ui-sidebar-right`（pin `0.3.0-rc.1`）。
- **上游特性**：面板用 `openResource` 打开本地 PDF。
- **上游缺陷**：本次会话没有挂载会话面时，上游直接 `throw new Error('sidebarRight: no session surface is mounted')`，没有错误码或可判别类型。
- **本地补丁**：`NO_SESSION_SURFACE_REFUSAL` 子串常量，用 `includes` 匹配（上游带 `sidebarRight: ` 前缀）；其它失败保留原消息。
- **为什么是妥协**：消息文本是唯一判别依据，上游改字就失效。
- **上游期望**：该分支提供错误码或错误类型。
- **复核触发**：每次 pin；`rg "no session surface is mounted" ../deepseek-harness/packages/client/ui-sidebar-right/src`。
- **验证**：`tests/client/library/library-panel.reader.spec.tsx`（拒绝翻译成面板提示，外来拒绝保留原消息）。
- **后续处理**：按 code 判定，删除子串常量。

## DN-10：工具结果文本镜像

- **上游**：当前 pin 的客户端工具卡。
- **上游特性**：工具卡将文本与非文本结果块格式化。
- **上游缺陷**：格式化函数是客户端包的内部实现，宿主侧也需要这些文本生成展示内容。
- **本地补丁**：`resultTextOf` 镜像默认格式化行为：块之间以换行衔接，前一块已换行结尾时不重复换行；结果内容为空且有错误时使用错误名与错误码。
- **为什么是妥协**：pin 中的格式化行为变动后须同步镜像。
- **上游期望**：通过宿主可用的公开入口提供默认格式化函数。
- **复核触发**：每次 pin 升级时检查发布标签中的格式化函数。
- **验证**：`tests/client/presenters.spec.ts`。
- **后续处理**：使用公开格式化函数并删除镜像。

## DN-17：样式 token 的 pin 来源

- **上游**：宿主 theme 与 token 源码（pin）。
- **上游特性**：客户端 CSS 消费宿主 token，`style:check` 校验。
- **上游缺陷**：没有完整的公开 token 清单；来源是 theme sheet 与运行时 seam。
- **本地补丁**：`scripts/style-tokens.mjs` 在 CI 读 lockfile 安装的精确 theme，链接开发读 sibling pin tag；`RUNTIME_SEAMS`/`verifyRuntimeSeams` 逐项对应设置、CSS 定义或 `setProperty` 调用；来源表与快照闭合。
- **为什么是妥协**：依赖 pin 的内部实现，移动定义会失败。
- **上游期望**：上游提供完整 token 清单。
- **复核触发**：pin、增加 token、移动上游定义。
- **验证**：`tokens:check`（在 `release:check` 中）、`style-tokens.spec.ts`。
- **后续处理**：用公开清单替换来源表，保留精确 pin 与删除检查。

## DN-24：上游镜像、静态清单与搜索折叠复验

- **上游**：Cordis 枚举、Typert 生成器、工具步骤声明、Zotero 搜索内部。
- **上游特性**：服务状态/日志枚举、Typert RPC、步骤级工具声明、搜索折叠。
- **上游缺陷**：const enum 没有运行时对象；Typert 生成器要求 monorepo；Zotero `normalizeForSearch` 是内部实现。
- **本地补丁**：`src/fiber-state.ts` 的类型锚定数值镜像与穷举表；`src/typert.ts` 的严格 descriptor 表派生宿主/浏览器成员；动态写工具注册；`src/search-text.ts` 镜像与 `scripts/verify-zotero-search.mjs`。
- **为什么是妥协**：镜像要随 pin/Zotero 升级复核；验证器以实际源为准，不能用镜像生成预期值。
- **上游期望**：运行时枚举导出；独立仓库可用的 Typert 生成器；Zotero 提供稳定搜索契约。
- **复核触发**：pin、枚举/日志变化、工具步骤声明、生成器布局、Zotero 升级、`search-text.ts` 修改。
- **验证**：`npm run typecheck`、`typert-parity`、Remote 契约与写策略测试、`verify-zotero-search.mjs`。
- **后续处理**：出现运行时导出即删镜像；生成器支持独立仓库即迁移；搜索等值失败先核对源版本。

## DN-27：工具参数名在执行前封闭

- **上游**：工具参数 DSL（pin `0.3.0-rc.1`）。
- **上游特性**：工具注册与参数验证。
- **上游缺陷**：DSL 生成开放根对象，未知根参数会被接受。
- **本地补丁**：统一构造器标 `additionalProperties: false`，发现未知根参数时调用宿主 `validateJsonSchemaValue` 并抛 `ToolArgsError`，在执行前拒绝；已声明字段仍由 `defineTool` 验证；唯一近似匹配覆盖缺失必填/可选参数，不猜歧义名称。
- **为什么是妥协**：本地闭包层重复了部分宿主契约；动态后台参数只在实际注册时可用。
- **上游期望**：宿主公开封闭参数根的 DSL。
- **复核触发**：工具 DSL、执行管线、参数错误类型、新增工具或动态参数。
- **验证**：`tool-parameter-closure`（全部 30 个真实注册与零副作用拒绝）、`parameter-correction`、工具与 scholarly 行为测试。
- **后续处理**：直接用宿主能力，删除本地根参数拒绝分支。

## DN-29：公开测试支持与注册表入口差异

- **上游**：测试支持包（pin `0.3.0-rc.1`）。
- **上游特性**：host lane 的 `executeModelToolFixture`、`TestClient`/`SlotTestRuntime`、发布入口。
- **上游缺陷**：完整 runtime 根入口依赖加载器形式的 `/client` 产物；包内 Vitest 4 与仓库 Vitest 5 会分裂。
- **本地补丁**：测试支持源码门禁的精确发布清单；`client-test-platform.mjs` 把类型路径映射到显式发布的生产源码，缺契约或文件即失败；Vitest 单实例；真实 `TestClient`/`SlotTestRuntime`；pin 脚本补齐 harness overrides。
- **为什么是妥协**：源码映射是维护清单；缺文件会让门禁失败。
- **上游期望**：`/client` 入口公开为可直接执行的 ESM。
- **复核触发**：测试支持包、客户端加载器、测试运行器、pin 写入逻辑。
- **验证**：host/tool 真实调用、`harness-state`、`test-lint`、locale/客户端 DOM/发布检查。
- **后续处理**：删除发布源码映射与入口例外。

## DN-40：宿主交付按钮的私有路由适配

- **上游**：`deliverables.file.actions`（pin）。
- **上游特性**：交付文件按钮。
- **上游缺陷**：owner props 不提供文件 path。
- **本地补丁**：只接受 `api/present.open` 的 `sessionId`、正整数 `seq`、非负整数 `index`，再通过 ChatSnapshot 定位文件；未知路由或坐标记日志；文件右键菜单保留。
- **为什么是妥协**：私有路由不是公开契约；坐标形状变化会失效。
- **上游期望**：公开 path 或文件身份。
- **复核触发**：pin、present-open 路由、slot owner props。
- **验证**：`tests/client/deliverables/`、`smoke:web-composition`。
- **后续处理**：改用公开字段，删除解析器。

## DN-42：按钮样式的归属与内容行布局

- **上游**：宿主 `Button`（pin）。
- **上游特性**：所有控件使用宿主 Button。
- **上游缺陷**：只有固定块高 `md`/`sm`，没有内容高度参数。
- **本地补丁**：`ContentButton` 用原生 `style.height="auto"` 作为唯一宿主覆盖；行高由标题/元数据/内边距决定；图标尺寸与窄容器图标席位由共用 IconButton 适配；业务样式不覆盖宿主颜色或几何。
- **为什么是妥协**：受限例外；字号、横向内边距、圆角、hover、焦点仍由宿主提供。
- **上游期望**：内容高度或图标按钮 API。
- **复核触发**：Button 内容高度/图标 API、尺寸阶梯、新包装器。
- **验证**：`control-style-ownership` 门禁（JSX 导入到 CSS；只放行 `height:auto` 与图标尺寸/圆角）；真实浏览器验收。
- **后续处理**：用宿主 API 替换适配，保留业务样式归属门禁。

## DN-49：解释作答的界面语言注入

- **上游**：客户端 `ctx.locale` 与模型请求（pin）。
- **上游特性**：解释与提问按界面语言作答。
- **上游缺陷**：生效界面语言只存在于浏览器，宿主与模型请求都不携带它。
- **本地补丁**：`src/client/answer-language.ts` 把语言名（如 `Simplified Chinese (简体中文, zh)`）写进 `parsedExplainPrompt` 与 `libraryAskFulltextPrompt`。
- **为什么是妥协**：prompt 携带显示名；新增语言要先能被 `Intl.DisplayNames` 命名。
- **上游期望**：宿主向模型暴露界面语言。
- **复核触发**：`ctx.locale` 服务、prompt 形状、新增语言包。
- **验证**：`tests/client/answer-language.spec.ts`、`tests/client/library/parsed-document-*.spec.tsx`、`library-inspector.spec.tsx`。
- **后续处理**：宿主暴露语言后删除客户端注入；保留解释与提问的行为约束。

## DN-50：会话批准与 Zotero 写入计划分开审阅

- **上游**：`conversation.approval.detail` 与宿主审批命令（pin `0.3.0-rc.1`）。
- **上游特性**：宿主在对话中展示会话审批及调用详情。
- **上游缺陷**：宿主审批命令占用唯一的 `conversation.approval.detail` 插槽，审批响应缺少承载完整计划反馈的字段。
- **本地补丁**：通过会话审批后，用独立的 Zotero 计划卡收集确认或完整修改意见。
- **为什么是妥协**：Agent 写工具先取得会话授权，随后审阅具体写入计划；Reader 的 owner Remote 写入由 `userWriteEnabled` 直接授权。
- **上游期望**：审批详情支持组合，审批响应支持结构化计划反馈。
- **复核触发**：升级宿主 pin 时检查审批详情插槽和审批响应类型。
- **验证**：`tests/client/apply-gating.spec.ts`、`tests/client/apply.spec.ts` 与计划审阅和写入用例。
- **后续处理**：在可组合的宿主审批详情中呈现计划并保留完整修改意见。

## DN-51：按请求条目限定 Local API 导出结果

- **上游**：Zotero 桌面端 Local API（`127.0.0.1:23119/api`，实测 `11.0-beta.6`）。
- **上游特性**：`GET /users/0/items?itemKey=KEY` 按 key 返回条目，命中父条目时会一并返回其子项。`include=data,csljson` 在每个对象的 JSON 行内附带该对象的 CSL JSON 导出。
- **上游缺陷**：响应多出的子项行会让按请求集合核对的书目、BibTeX 等格式校验失败；直接请求 `format=csljson` 时，展开的附件或笔记也会写进正文。
- **本地补丁**：`src/local/export-domain.ts` 的 `fetchRawItemBatch` 只保留请求 key 的响应行，并要求每个 key 恰好出现一次。CSL JSON 正文逐行取自验证后的 `csljson` 字段，按响应顺序组装，记录 `entryIndex`；引用键来自同一行。
- **为什么是妥协**：Local API 会先为展开的子项生成 CSL JSON，插件只能从响应中挑出请求对象；其他整批格式继续使用 Zotero 返回的正文。
- **上游期望**：提供关闭子项展开的查询选项，让原始响应和导出正文都只含请求的 key。
- **复核触发**：Zotero 更新条目范围或 CSL JSON 序列化后，用带附件和笔记的父条目复核原始响应与导出正文。
- **验证**：`tests/local/export-item-scope.spec.ts` 覆盖范围展开、重复 key、显式请求子项和 CSL JSON 正文定位。
- **后续处理**：上游提供精确批读和可定位的批量导出时，可移除这一适配。

## DN-52：全库标签按名称搜索

- **上游**：Zotero 桌面端 Local API 的个人库与群组库 `/tags` 接口（实测 `11.0-beta.6`）。
- **上游特性**：`/tags` 分页列出全库标签，条目范围下的 `/items/.../tags` 支持按名称查询。
- **上游缺陷**：全库 `/tags` 忽略 `q` 和 `qmode`，返回未过滤的标签与总数。
- **本地补丁**：全库标签查询读取完整分页，按名称进行不区分大小写的匹配，再返回过滤后的分页和总数。
- **为什么是妥协**：每次全库标签搜索都需要扫描标签列表。
- **上游期望**：全库接口支持按标签名称匹配并返回过滤后的总数。
- **复核触发**：升级 Zotero 后向全库 `/tags` 发送只匹配部分标签的查询，核对结果及总数。
- **验证**：`tests/local/browse.spec.ts` 模拟忽略查询词的接口，检验跨页匹配、前缀匹配和空结果。
- **后续处理**：上游支持全库搜索后，复核大小写和分页语义，再移除本地过滤。

## DN-53：PDF.js 的画布选区渲染在 Shadow DOM 里失效

- **上游**：`pdfjs-dist` 6.3.289 的 `PDFViewer`。
- **上游特性**：`enableSelectionRendering` 把选区画到页面画布上，默认开启（浏览器支持 `backdrop-filter` 时），同时给文字层加 `selectionRendering` 类把原生 `::selection` 置为透明。
- **上游缺陷**：画布选区读取 `document.getSelection()`，其范围在主文档里被重定向到 Shadow 宿主，`intersectsNode` 匹配不到文字层，于是什么都不画；原生高亮又已被关掉，阅读器里选区完全不可见，只能靠顶栏出现的选区动作才知道选中了内容。
- **本地补丁**：`mountPdf` 给 viewer 传 `enableSelectionRendering: false`，选区回到原生 `::selection`，颜色由影子主题里的 `--dsw-alias-bg-document-selection` 提供。
- **为什么是妥协**：失去画布选区在高 DPI 下的锐利描边，速度优势也用不上；原生选区在缩放页面上照常可用。
- **上游期望**：选区读取改用 `getComposedRanges` 并在 Shadow 根内匹配文字层，或对 Shadow DOM 容器默认关闭画布选区。
- **复核触发**：升级 `pdfjs-dist` 后，在 Shadow DOM 页面上拖动选中文字，检查高亮是否出现；同时看 `enableSelectionRendering` 的默认值与读取选区的 API。
- **验证**：`tests/client/reader/pdf-runtime.spec.ts` 断言传入的 viewer 选项；`scripts/smoke-reader-pdf.mjs` 在浏览器里核对渲染与选区。
- **后续处理**：上游修好 Shadow DOM 选区后，删掉该选项并让影子主题恢复只改取色。

## DN-55：交付 turn-data 的类型增强不从公共入口导出

- **上游**：`@deepseek-ai/dsh-client-ui-deliverables`（pin `0.3.0-rc.1`）。
- **上游特性**：交付卡片通过 `ConversationTurnDataMap['deliverables']` 读取本轮产出、变更与交付坐标。
- **上游缺陷**：增强声明只写在包内 `src/client/turn-deliverables.ts` 的 `declare module` 里；公共 `/client` 入口不重导出它，而本仓库禁止导入上游 `src/*` 子路径，客户端拿不到该键的类型。
- **本地补丁**：`src/client/deliverables-turn-data.d.ts` 以公共 `@deepseek-ai/dsh-tool-present/types` 的 `PresentedFile` 为基座，重述 `ProducedPath`、`PresentedPath`、`ChangesTurnData`、`DeliverablesTurnData` 与 `deliverables` 键；`tests/client/deliverables/turn-data-contract.spec.ts` 把形状钉到生产读取端。
- **为什么是妥协**：形状有两份，上游字段变化只能靠契约测试发现。
- **上游期望**：`/client` 公共入口导出该增强，或提供独立的公共类型入口。
- **复核触发**：pin 升级时检查 `packages/client/ui-deliverables/src/client/index.ts` 的导出与 `turn-deliverables.ts` 的 `declare module`。
- **验证**：`tests/client/deliverables/turn-data-contract.spec.ts`、`tests/client/deliverables/DeliverableZoteroAction.spec.tsx`。
- **后续处理**：上游导出后删除本地声明，改引公共入口。

## DN-56：限制 PDF.js 合并的读取区间

- **上游**：PDF.js `6.3.289` Worker 的 `ChunkedStreamManager.groupChunks`。
- **上游特性**：读取 PDF 时合并相邻缺失分段。交叉引用恢复还可能请求全部分段。
- **上游缺陷**：合并区间没有字节上限，恢复时单次回调可超过宿主 RPC 预算。
- **本地补丁**：`scripts/build-reader-pdf.mjs` 校验 Worker 摘要与唯一表达式，然后限制合并区间为 1 MiB。
- **为什么是妥协**：补丁替换固定版本中的内部表达式；升级时须复核匹配位置和摘要。
- **上游期望**：PDF.js 提供可配置、覆盖交叉引用恢复的最大传输区间。
- **复核触发**：更新 `pdfjs-dist` 或变更宿主分段读取上限。
- **验证**：`READER_PDF_LARGE_RANGES=1 npm run smoke:reader-pdf` 检查分段上限、正文指纹与 Worker 退出。
- **后续处理**：采用上游上限并删除构建时替换，保留分段验证。

## DN-57：刷新恢复侧栏标签丢失导航参数

- **上游**：`@deepseek-ai/dsh-client-ui-sidebar-right`（pin `0.3.0-rc.1`）。
- **上游特性**：资源型标签经 `sidebarRight.openResourceIn` 携带 `params`；`sidebar.right.pane.tab.title` 标题槽读 `tab.navigation.params` 渲染芯片，布局记录标题只在打开时由 `title(address)` 捕获一次。
- **上游缺陷**：浏览器刷新后 `TabDomain.sync` 以 `params: undefined` 重建 occurrence（`tab-domain.ts` 的 `hold` 分支），布局记录仍是 `title(address)` 的打开时文本。阅读器标签因此从文件名退回「阅读器」，正文里捕获、引文与阅读记录使用的文档名也一并丢失。
- **本地补丁**：`src/client/reader/tab-title.ts` 在打开、打开笔记与阅读器内切换附件时按地址保留最多 64 个内存标题，供宿主创建首个 `TabRecord` 时调用 `title(address)`；标题槽与正文按 `params.title`、内存标题、`tab.title` 的顺序取名。
- **为什么是妥协**：内存标题只覆盖创建记录的那次打开，刷新后由宿主持久化的 `TabRecord.title` 恢复名称。其余阅读器参数（`position`、`evidenceQuote`、`artifactEvidence`、`expectedFingerprint`、`textCitation`、`noteVersion`）是导航意图，刷新后标签仍在阅读记录的位置打开同一份文档，只是不再复现那一次跳转与校验。
- **上游期望**：恢复标签时保留 navigation params，或 `openResourceIn` 让调用方直接提供标签标题，使 `title(address)` 不再依赖本地记忆。
- **复核触发**：每次 pin 升级后检查 `packages/client/ui-sidebar-right/src/client/tab-domain.ts` 的 `sync`/`hold` 是否仍以 `params: undefined` 重建，以及 `tab-registry.ts` 是否新增恢复钩子。
- **验证**：`tests/client/reader/tab-title.spec.ts` 覆盖内存记忆及上限；`tests/client/reader/register.title.spec.tsx` 覆盖打开时写入布局标题、恢复后从 `tab.title` 读取芯片与正文标题、未提供标题时回退本地化名称。
- **后续处理**：上游恢复 params 或提供标题入口后删除 `tab-title.ts` 与两处标题兜底，标题槽只读 `params.title` 或上游标题。

## DN-58：source-ledger 递归校验触发宿主 schema 深度限制

- **上游**：`@deepseek-ai/dsh-session-projection`（pin `0.3.0-rc.1`）与 `@deepseek-ai/dsh-chunked-list`（pin `0.3.0-rc.1`）。
- **上游特性**：source projection 将按序追加的来源 checkpoint 记录作为 chunked-list 链保存并校验。
- **上游缺陷**：递归组合的 checkpoint schema 在足够长的合法链上触发宿主 schema 嵌套限制，拒绝本可读取的 session projection。
- **本地补丁**：`src/session-projection/source-ledger.ts` 沿 `previous` 显式迭代逐节点解析与校验链，检查节点形状、前驱引用与环；`tests/host/source-ledger-cache.spec.ts` 覆盖 10 万条 block 链的 schema 回放、畸形前驱和环。
- **为什么是妥协**：迭代解析保留完整链长与节点校验，但需要本地维护上游链表示的验证规则。
- **上游期望**：提供不会因合法链长耗尽递归 schema 深度的增量或迭代 checkpoint 校验，并保留相同节点约束。
- **复核触发**：升级 session projection 或 chunked-list pin，或上游改变 checkpoint schema、链节点和读取 API。
- **验证**：`tests/host/source-ledger-cache.spec.ts` 验证 10 万条 block 链的回放、畸形前驱和环检测；`npm run harness:check` 核实锁定上游版本。
- **后续处理**：上游迭代校验覆盖完整链契约后删除本地迭代校验与本条记录，保留回归用例。

## DN-59：ui-conversation 将 file-reference 放在 devDependencies

- **上游**：`@deepseek-ai/dsh-client-ui-conversation`（pin `0.3.0-rc.1`）。
- **上游特性**：Client assembly 将 file-reference capability 作为模块依赖加载。
- **上游缺陷**：`dsh-client-ui-conversation` 在 `apply.ts` 导入 `@deepseek-ai/dsh-file-reference`，但其发布清单仍把该包放在 `devDependencies`；registry consumer 安装不会因该字段获得依赖，插件 client bundle 的 Harness 闭包因此必须由本地 manifest 声明。
- **本地补丁**：根 `devDependencies` 精确声明 `@deepseek-ai/dsh-file-reference: 0.3.0-rc.1`，使构建和 client 测试解析到 pin 对应包；插件源码不直接导入它。
- **为什么是妥协**：宿主 bundle 引用该包，但发布清单把所有权留给 consumer；插件在 devDependencies 中提供构建输入。
- **上游期望**：`dsh-client-ui-conversation` 在发布清单的 `dependencies` 声明 `@deepseek-ai/dsh-file-reference`。
- **复核触发**：升级 pin 后检查目标 tag 的 `packages/client/ui-conversation/package.json` 依赖区块以及 `apply.ts` 导入；上游将其移入 `dependencies` 后删除本地 devDependency 与本条记录。
- **验证**：`npm run build:client` 与 `tests/host/development-notes.spec.ts` 通过；上游清单将该包移入 `dependencies` 后删除补丁。
- **后续处理**：上游发布清单声明依赖后删除 devDependency，保留客户端构建与测试作为回归。

## DN-60：MarkdownText 没有远程图片闸门，也不公开 math grammar

- **上游**：`@deepseek-ai/dsh-client-ui-primitives`（pin `0.3.0-rc.1`）。
- **上游特性**：解析文档经 `MarkdownText` 渲染 GFM 与 math；`render.tsx` 的 `imageSource` 把远程图片写成 `<img src>`，`math.ts` 只有 `texParses` 成功的片段才按公式处理。
- **上游缺陷**：pin 的 `MarkdownText` 没有 `remoteImages: 'allow' | 'block'` 一类策略，`imageSource` 对远程 URL 直接放行；`parseGfmWithMath` 与 `texParses` 也没有从 `/client` 公开。触发条件是“图片语法包在一段宿主判定为非法的 TeX 里”，而不是任意 `.png`：多数图片语法本身是合法 TeX。`&`（对齐制表符）、`#`（宏参数）、未配对的 `{`、未定义控制序列等会让 `texParses` 失败，宿主退回 GFM 并渲染 `<img src>`；例如 `$![x](https://tracker.example/a?x=1&y=2)$` 中的 `&` 就会触发。插件原先用 `micromark-extension-math` 预解析，只识别 `$...$`/`$$...$$` 且不校验 KaTeX，因此既漏掉这条路径，又把 `\(...\)` 当成普通文本重写，造成公式语义分叉。
- **本地补丁**：`src/sources/vendor/host-math.ts` 与 `host-tex-parses.ts` 是从 pin 住的宿主源码生成、由 `src/sources/vendor/host-math.lock.json` 哈希锁定的同源 grammar；`src/client/remote-image-links.ts` 与 `src/enrichment/markdown-images.ts` 都用它预解析。非法 TeX 不再是 math 节点，其中的图片节点会被遍历并改写成显式链接；合法公式保持 math 节点。`ParsedDocumentTab.tsx` 与 `ReaderTextDocument.tsx` 的所有 Markdown 渲染路径都经过该 gate。P0 已关闭。
- **为什么是妥协**：在 pin 上无法传 `remoteImages`，也不能从 `/client` 导入共享 parser，所以采用“生成式 vendoring + pin 哈希”而不是深导入宿主 `src`。`scripts/sync-host-math.mjs --check` 已接入 `harness:check` 与 `release:check`：pin 或宿主源码变化会失败，必须重新生成并跑 parity 测试。
- **上游期望**：`MarkdownText` 公开远程图片策略（`remoteImages: 'allow' | 'block'`，block 时只渲染 alt），并从 `/client` 公开 `parseGfmWithMath`。发布新 pin 后，插件传 `block`、用共享 parser 替换 vendoring，删除同步脚本与本地 grammar。
- **复核触发**：每次 `npm run harness:pin` 后检查 `packages/client/ui-primitives/src/client/markdown/MarkdownText.tsx` 是否接受 `remoteImages`、`render.tsx` 的 `imageSource` 是否执行该策略、`packages/client/ui-primitives/src/client/index.ts` 是否导出共享 parser；`npm run harness:check` 会核对 vendored 文件与 pin 的哈希。
- **验证**：`tests/client/remote-image-render.spec.tsx` 同时证明 pin 的宿主在无 gate 时会为非法 TeX 生成远程 `<img>`，以及经过 gate 后远程 `<img>` 为 0、`fetch`/`Image` 零调用；`tests/client/host-math-parity.spec.ts` 锁定源哈希并覆盖 `$...$`、`$$...$$`、`\(...\)`、`\[...\]` 的 KaTeX 回退；`tests/client/remote-image-links.spec.ts` 与 `tests/host/enrichment-image-contract.spec.ts` 覆盖渲染 gate 与图片清单的同源语义。
- **后续处理**：上游新 tag 发布后执行 `npm run harness:pin`，在 `ParsedDocumentTab`/`ReaderTextDocument` 传 `remoteImages="block"`，删除 `src/sources/vendor`、`sync-host-math.mjs` 与 lock，保留“不得回退到 allow”的测试，然后删除本条记录。

## DN-61：plan-review intent 没有本地化 display

- **上游**：`@deepseek-ai/dsh-user-questions`（pin `0.3.0-rc.1`）。
- **上游特性**：`plan-review` intent 只有 `kind`、`approve` 和可选 `callId`；带 `display: { question, detail, approve }` 的是另一个 `approval` intent。
- **上游缺陷**：`src/write-approval.ts` 的 question 与 Apply/Cancel 选项只能发送英文 wire 文案，无法按浏览器 locale 本地化。
- **本地补丁**：无。插件不添加 locale 分流或第二套 answer 值；`ctx.locale` 是 client-only 服务，Host 侧 `askPlanApproval` 读不到浏览器 locale，把中文写进 `option.label` 会改变 `approve` 的 answer value，使 `selected[0] === APPROVE_LABEL` 的判断失效。
- **为什么是妥协**：这是宿主 `plan-review` intent 的协议缺口，插件单方面无法在不改变 answer 契约的前提下补齐；假本地化会制造第二个协议分支。
- **上游期望**：`plan-review` intent 增加可选 `display`，客户端 plan card 用 display 渲染，answer 继续使用稳定 label。
- **复核触发**：每次升级 `@deepseek-ai/dsh-user-questions` 后检查 `packages/interaction/user-questions/src/types.ts` 的 `plan-review` 是否出现 `display`；出现后再单独做适配与测试。
- **验证**：`src/write-approval.ts` 的 wire label 不变；本缺口不产生运行时分支或兼容层。
- **后续处理**：上游发布 `display` 后，插件传中英文案并补测试，然后删除本条记录。

## DN-62：PTC 根下提示词工具面缺少程序绑定

- **上游**：`@deepseek-ai/dsh-tools` 与 `@deepseek-ai/dsh-tool-registry-ptc`（pin `0.3.0-rc.1`）。
- **上游特性**：PTC 根经 `ctx.tools.setRoot()` 成为所选根；`ToolStep.declarations` 只列出可直接调用的根入口 `run_code`，程序绑定由 `PtcToolRegistry.bindings(agent, step)` 渲染进 `tools:sdk`，并在首次查询时按模型步骤固定。
- **上游缺陷**：`ToolsService` 没有按 `ToolStep` 查询所选根或程序绑定的公开入口；`PtcToolRegistry.declaredBy()` 与 `bindings()` 虽然公开，实例只保存在 `ToolsService` 的私有 `roots` 中。插件提示词只读 `step.declarations`，在 PTC 根下把可见的 Zotero、parsed-search 与 scholarly 工具误判为空。
- **本地补丁**：`src/step-tools.ts` 在步骤声明 `run_code` 时通过结构化适配读取 `ToolsService.selectBaseRoot(step.agent)`，确认所选根提供 `declaredBy`/`bindings` 且 `declaredBy(step)` 为真，再把 `bindings(step.agent, step)` 返回的名称并入步骤工具名集合；契约缺失或声明不匹配时明确抛错，不回退到只读 `declarations`。
- **为什么是妥协**：依赖 TypeScript 私有方法 `selectBaseRoot` 与 PTC 根的内部方法形状；上游改动会在真实包测试和升级复核时明确失败，而不是静默生成错误的“无工具”或全量提示。
- **上游期望**：`ToolsService` 提供公开的按步骤查询所选根、可见工具或程序绑定的 API，或由 `ToolStep` 携带该步骤固定的绑定名称。
- **复核触发**：每次 `npm run harness:pin` 后检查 `node_modules/@deepseek-ai/dsh-tools/src/index.ts` 的 `ToolsService.selectBaseRoot`，以及 `node_modules/@deepseek-ai/dsh-tool-registry-ptc/src/index.ts` 的 `PtcToolRegistry.bindings`、`declaredBy` 与步骤固定语义；`npm run harness:check` 核实锁定版本。
- **验证**：`tests/unit/step-tools.spec.ts` 覆盖适配结构、守卫、缓存与缺失/不匹配错误；`tests/host/write/prompt-ptc.spec.ts` 与 `tests/scholarly/prompt-ptc.spec.ts` 使用真实锁定的 PTC 根验证提示词与 `tools:sdk` 的工具面一致，覆盖完整读写、只读、受限代理与子代理、步骤固定、parsed-search、零工具和跨组件写面。
- **后续处理**：上游公开步骤可见工具或程序绑定 API 后改用公开契约，删除 `selectBaseRoot` 结构化适配和 DN-62，保留 PTC 回归用例。
