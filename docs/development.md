<p align="right"><a href="development.en.md"><b>English</b></a></p>

# 开发指南

## 安装与构建

运行 `npm install` 安装并构建。用 `npm run` 查看当前[命令](../package.json)。迭代时运行相关测试和 `npm run typecheck`；浏览器改动另跑 `npm run build:client`。参见[测试设计](../tests/README.md)。

说明：默认从 registry 安装 pin 版本的 `@deepseek-ai/*` 包，类型检查读取 registry 包自带的声明；运行 `npm run link:local-harness` 后，类型检查与测试改为读取 sibling 检出 `deepseek-harness` 的构建产物（检出对齐要求见 pin 升级复核清单）。

发布版的 `@deepseek-ai/dsh-client-*` 把第三方运行时依赖声明在自身的 `devDependencies`（由 shell 打包时提供），并在 `lib/` 中直接引用 `.module.css`。因此本仓库在 `devDependencies` 中补齐这些第三方依赖，`vitest.config.ts` 把 `@deepseek-ai/dsh-client-*` 列为内联依赖，使只有 registry 安装、没有 sibling 的环境（CI）也能运行客户端测试车道。

`jsdom` 固定为 `31.0.1` 而不跟随 `^31.0.0`：`vitest@5.1.2` 读取 jsdom 的 `lib/generated/idl/utils.js` 取得 `implForWrapper`，jsdom 31.3.0 删除了该模块，jsdom 环境下的 `URL.createObjectURL` 会抛 "Vitest cannot read the bytes of a jsdom Blob"，客户端阅读器与导出用例随之失败。升级 jsdom 前先确认该模块仍存在。

### 上游产物一致性门禁

若 `npm run harness:check` 提示链接的上游产物过期，重建相应层：

```sh
pnpm --dir ../deepseek-harness run build             # 第 1 项：重建声明与 Node 端产物
pnpm --dir ../deepseek-harness run build:lib:client   # 第 2 项：只重建浏览器产物
```

不带 `--strict` 时，两项检查输出 note（提示）。带 `--strict` 时（`release:check` 使用此模式），两项都升级为 problem（拦截）。声明文件缺失则在两种模式下都是 problem，因为类型检查根本解析不到。

同一脚本还校验 vendored 框架包：`dependencies` / `devDependencies` / `peerDependencies` 中 `cordis`、`cosmokit`、`schemastery`、`cordis-plugin-*` 的区间下界，必须等于 sibling `vendor/<pkg>/package.json` 的 version，不符时两种模式都直接失败。这类包不跟随 Harness 版本钉，下界写成 `^X.Y.Z-alpha.N` 会在同一个 profile 里留下两份 `cordis`。

### pin 升级复核清单

`npm run harness:pin -- <ver>` 从上游目标标签更新版本快照和 consumer 清单。随后刷新两份 lockfile，再运行 `harness:check`。上游标签可用时，该检查也核对来源提交和 `packageManager`。

```sh
npm install --package-lock-only
npm install --package-lock-only --prefix tests/fixtures/dsh-cli-consumer
npm run harness:check
```

本地验证时，将 sibling 检出到 `dsh-v<pin>` 后再运行 `npm run link:local-harness`；链接后运行 `node scripts/harness-state.mjs --strict`，确认没有过期产物并查看 sibling HEAD 的对齐提示。

`engines.dsh` 的上界是下一 minor 的首个预发布（`<X.Y.0-0`，由 `harnessUpperBoundOf` 生成），例如 `>=0.3.0-rc.4 <0.4.0-0`。DSH 使用 `includePrerelease: true` 评估范围；写成 `<0.4.0` 会误收 `0.4.0-rc.1`，因此上界必须保留 `-0`。

升级时还要复核本仓库镜像的上游语义。

```sh
pin=$(node -p "require('./package.json').devDependencies['@deepseek-ai/dsh-agent']")
git -C ../deepseek-harness grep -n -E 'ClientBundleRegistration|ClientModuleMetaFactory' "dsh-v$pin" -- packages/client/modules/src/client
git -C ../deepseek-harness grep -n 'stylesheets' "dsh-v$pin" -- packages/client/ui-renderer/src/client/styles
git -C ../deepseek-harness show "dsh-v$pin:packages/client/ui-chat/src/client/contract/chat-nodes.ts" | rg -n 'export function isSettledTool' -A 3
git -C ../deepseek-harness show "dsh-v$pin:packages/client/ui-tool/src/client/tool/models/tool-call-model.ts" | rg -n 'export function resultText' -A 13
git -C ../deepseek-harness show "dsh-v$pin:packages/core/agent/src/index.ts" | rg -n '  register\(agent' -A 3
```

客户端 bundle 按上游 `meta.stylesheets` 交接样式，`build-client` 在样式表缺失或改形状时报错。`isSettledTool` 由上游 `@deepseek-ai/dsh-client-ui-chat/client` 公开导出，`resultText` 没有公开入口，两个镜像都在 host 半被复用，因此不能改成值导入。上游实现若有变化（尤其是"空内容 + 错误"的回退、"preparing" 的判定），同步 `tests/client/presenters.spec.ts` 的退化矩阵。

本仓库的测试支撑层调用 `ctx.agents.register(agent)`（`tests/host/support/enrichment-parse-endpoints.ts`、`tests/host/support/enrichment-parse-jobs.ts`）。`0.3.0-rc.4` 的标签只有 `AgentRegistry.register(agent)`；`registerTestAgent(ctx, agent)`（`@deepseek-ai/dsh-agent-loop-testkit`）出现在 tag 之后的主干 testkit。当前不改；当目标标签不再导出 `register(agent` 而 testkit 导出 `registerTestAgent` 时，把这两处改成 `registerTestAgent(ctx, agent)`，不要保留兼容分支。

升级时复核客户端注册与渲染器的 `meta.stylesheets` 契约：构建检查 bundle 元数据，浏览器冒烟检查宿主渲染器是否应用设置页样式。凭据由已挂载的 credentials 服务解析，该服务要为已配置的引用提供值。

宿主升级可能改变本仓库镜像的样式配方。基线 pin 与当前 pin 不同、宿主规则或镜像声明发生变化，或镜像与宿主不一致时，`npm run recipes:check` 会失败。升级后先运行 `npm run recipes:write`，按新 pin 重读宿主规则；检查会列出镜像尚未跟上的属性。逐项决定让镜像与宿主保持一致，或在对应镜像的 `differences` 中说明保留差异的原因，再运行 `npm run recipes:accept` 更新镜像基线并确认 `recipes:check` 通过。宿主规则的选择器发生变化时，手动更新 `tests/fixtures/host-recipes.json` 中对应的 `host` 条目。

## 集成测试

### 结构化消歧验收

Web、Desktop 和 PTC 使用已发布的 DSH 原生提问组件。用同一隔离文库各放两个同名合集、同名规则不同的保存搜索、一条匹配分歧的引文和两个标题相同的 PDF。验证选项、键盘、翻页、跳过、取消、配置切换，以及后续只读取选中的完整 ref。检查普通读取和写入预检不会弹出消歧卡。

运行 `npm run smoke:web-composition -- --structured-disambiguation --dsh /absolute/path/to/dsh/lib/bin.js`，使用环回合成模型与文库验证安装包的浏览器选择。

```sh
npm run test:integration
```

集成测试需要本地 Zotero 运行在 `127.0.0.1:23119` 并启用本地 API 通信。

仅在明确授权的一次性个人库中，运行 `ZOTERO_INTEGRATION=1 ZOTERO_WRITE_PROBE=1 npx vitest run tests/integration/write-probe.integration.spec.ts` 并在桌面端处理授权。分别记录 Windows Zotero 10.0.10 与 Zotero 11 的结果。[元数据探针](../tests/integration/metadata-probe.ts)仅修改本轮新建的两条记录，核对六字段清除、过期版本整批拒绝、免写项、标签和 URL 同批变更，以及移至回收站的回执。中断或结果不明时先人工核对探针记录，不要直接重跑。

## 解析检索基准

2026-11-21 在 Apple M4 Pro、24 GiB 内存、macOS arm64、Node 24.20.0 环境下测量。语料为 5,183 篇公开论文的英文题名和摘要。按数据集顺序保留 300 条有测试集标注的查询，再按 `floor(i * 300 / 120)` 读取 120 条，各条路径共享同一组文档级相关性标签。FTS5 索引含 8,836 段。远端重排使用 `deepseek-flash` 对 FTS5 的前 20 个去重文档排序，每次传入公开题名和摘要。[SciFact 语料](https://huggingface.co/datasets/BeIR/scifact) · [测试集标注](https://huggingface.co/datasets/BeIR/scifact-qrels)

| 路径                              | Recall@20 | MRR@20 | nDCG@10 |                     p95 |
| --------------------------------- | --------: | -----: | ------: | ----------------------: |
| 内存 BM25（索引预建）             |    0.8208 | 0.6328 |  0.6690 |                 5.36 ms |
| SQLite FTS5（全语料查询）         |    0.8208 | 0.6333 |  0.6692 |                23.59 ms |
| FTS5 候选经 KaLM 重排（原生 CPU） |    0.8208 | 0.7009 |  0.7249 |        22.69 ms（重排） |
| FTS5 候选经远端模型重排           |    0.8208 | 0.7410 |  0.7581 | 1,266.52 ms（重排请求） |
| Granite-97M（生产 WASM）          |    0.8167 | 0.6343 |  0.6572 |                49.72 ms |
| Granite-97M（原生 CPU）           |    0.8625 | 0.6752 |  0.7026 |                 7.70 ms |
| KaLM-0.5B（原生 CPU）             |    0.8958 | 0.7166 |  0.7478 |                30.38 ms |

内存 BM25 每次重建语料索引时，12 次抽测的 p95 为 363.46 ms。SQLite 首次建库用时 2.40 秒，主库 26.1 MiB。扩容测量使用 5,000 份扩写的合成文档，共 107,289 段，建库 12.67 秒，主库 284.9 MiB，SQLite 查询 p95 为 198.65 ms，`PRAGMA quick_check` 返回 `ok`。SQLite 计时涵盖 worker 往返、允许名单写入及排名，库或合集入口还要协调 Zotero 的来源核验和 Markdown 校验。这些数值描述全语料查询，受限范围重算词频的开销需单独测量。

固定 FTS5 候选集后，KaLM 以已编码的文档向量和查询余弦相似度重排，nDCG@10 提高 0.0557，远端模型提高 0.0889，Recall@20 均为 0.8208。120 次远端重排共用 837,954 token。重排计时从取得候选后开始。

ONNX 为每篇题名和摘要生成一个归一化向量，查询计时包括查询编码、余弦打分和排序。生产 WASM 的 Granite-97M 首次编码 70.64 分钟，进程 RSS 较启动前增加约 1.40 GiB。原生 CPU 对照使用独立安装的 ONNX Runtime Node 1.31.1、6 个算子内线程和同一套生产分词、池化及归一化。Granite 和 KaLM 的首次编码分别耗时 4.55 和 31.07 分钟，进程峰值 RSS 分别为 5.41 和 7.44 GiB，原始向量分别占 7.59 和 17.72 MiB。

KaLM 在 12 个 FTS5 没有召回任何标注文档的查询中找回证据，FTS5 在 3 个 KaLM 漏召回的查询中找回证据。各取前 20 篇求并集时，候选最多 40 篇，Recall 为 0.9250。用等权倒数排名融合（RRF，`k=60`）合并后只保留 20 篇，FTS5 加 KaLM 的 Recall@20 为 0.9083、nDCG@10 为 0.7415，FTS5 加 Granite 为 0.8917 和 0.7231。插件跨文档检索使用持久化 FTS5，单篇证据保留预建内存 BM25 和可选本地 ONNX。融合、全库向量和重排数值来自公开摘要实验。

KaLM-0.5B 使用 `bilingual` 档固定的 INT8 权重，模型文件为 562,341,284 字节，输出 896 维向量。生产 WASM 抽测采用 24 篇 SciFact 摘要和 12 条查询，按 8 篇一批，加载后编码 24 篇耗时 240.88 秒，查询编码 p95 为 754.18 ms。36 个输入在两个后端的向量余弦最小值为 0.91495。抽测与原生全库建索引部分重叠，计时包含共享机器上的资源争用。[KaLM INT8 固定版本](https://huggingface.co/thomasht86/KaLM-embedding-multilingual-mini-instruct-v2.5-ONNX/tree/1ef826ab24cfcf52243ea16fefaf239b8c7fa285/onnx)

## 语义准入档位

每档的 `floor`（绝对余弦门槛）与 `margin`（相对最高余弦的容差）位于 `src/enrichment/semantic/model-profiles.ts`。安装好模型包即可工作；未知档位按 `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE` 明确失败。

2026-11-17 使用六档 pinned ONNX 包，经生产 worker 实际编码，原始向量与完整报告归档在 `tests/fixtures/semantic-admission/`。数据是 `tests/helpers/semantic-recall-fixtures.ts` 的 24 个手工编写回归例：20 个改写、2 个词面和 2 个重复控制例，每例 8 段，其中 1 段为标注答案；english 仅使用 12 个英文例，其中改写 10 个。移除各例答案后的 7 段构成无关对照语料。它与 `semantic-calibration/` 的五特征 logistic 数据集是两套协议。

| 档位        |    floor | margin | 改写例数 | 改写 recall@4 | 改写 MRR | 对照语料命中 |
| ----------- | -------: | -----: | -------: | ------------: | -------: | -----------: |
| balanced    |    0.427 |   0.12 |       20 |           90% |      0.9 |         0/24 |
| lightweight |    0.797 |   0.02 |       20 |           55% |     0.55 |         0/24 |
| bilingual   |    0.515 |   0.12 |       20 |           90% |      0.9 |         0/24 |
| english     |    0.593 |   0.12 |       10 |           80% |      0.8 |         0/12 |
| hybrid      | 0.509118 |   0.12 |       20 |           90% |      0.9 |         0/24 |
| academic    |    0.584 |   0.12 |       20 |           95% |     0.95 |         0/24 |

同一批改写问题上，BM25 的答案 recall@4 为 0%；完整回归集包含词面控制例，BM25 recall@4 为 4/24（english 为 2/12），两个分母不能混用。`margin` 是固定策略值，本次未声称独立拟合得到最优 margin。所有当前 floor 均高于实测移除答案对照的最高余弦；hybrid 的 0.509118 按实测最高余弦 0.508117562 加 0.001 安全距离取整，替换曾放进两条无关对照的旧值 0.461，本组改写召回不变。

2026-11-21 重新下载并校验 KaLM 的五个固定文件，用生产 WASM worker 编码全部 66 个唯一输入，复现归档的准入结果。KaLM 召回 18/20 条改写证据，其中英文 10/10、中文 8/10，无关对照 0/24。Granite 的归档结果为英文 6/10、中文 5/10。每档使用表中固定的 `floor` 和 `margin`。

这些结果的覆盖范围是同组回归检查：同一批改写例、归档向量与固定 floor/margin。档位仍可漏召回。报告列出模型 identity、输入摘要、向量文件 SHA-256、逐例余弦、语义与 BM25 排名；自动测试只复算归档向量，不加载模型、不联网。

重新测量使用以下完整流程；编码是明确的手工模型执行，其余步骤只读本地数据：

先在 fish 中将 `TMPDIR` 指向真实存在、非符号链接的外置 scratch 目录；基准脚本只在该目录内写输出。

```fish
set -gx TMPDIR /path/to/external-scratch
npm run build
npm run assets:semantic -- --model=<key> --dir=<model-root>
node scripts/semantic-calibration/prepare-admission.mjs > "$TMPDIR/admission-input.json"
node scripts/semantic-calibration/encode-admission.mjs --request "$TMPDIR/admission-input.json" --model <key> --dir <model-root> --out "$TMPDIR/<key>-vectors.json"
node scripts/semantic-calibration/measure-admission.mjs --embeddings "$TMPDIR/<key>-vectors.json" > "$TMPDIR/<key>-report.json"
```

编码输出以独占创建保存，重复执行应选择新的输出路径。测量报告同时提供显式的 floor/margin 候选及支持范围，须结合逐例结果复核后再修改策略、更新归档向量和报告。`fit.mjs` 的 logistic 阈值不用于生成 cosine floor。`self-check.mjs` 与 `validate.mjs` 仍只验证独立的离线拟合协议。

### 真实语义模型验收（`eval:semantic`）

`npm run eval:semantic` 是 `release:check` 与默认测试套件之外的 opt-in live 验收；默认模型 `balanced`，模型根目录 `~/.dsh/models`（`DSH_HOME` 改变 `~/.dsh`）。先安装模型（`npm run assets:semantic -- --model=<key> --dir=<model-root>`），再运行：

```sh
npm run eval:semantic -- --json
```

脚本通过生产 WASM worker 打开已安装的 release，校验 tokenizer 批次、向量维度与有限性，断言相关文本对的余弦高于无关文本对，并输出 5 次单条编码的 p50 与 CPU/内存信息；未安装模型时退出码为 2。例如在 Apple M4 Pro / 24 GiB / macOS arm64 / Node 24.22.3 上，`lightweight`（`granite-97m`，384 维）测得相关 0.903854、无关 0.590523、p50 20.45 ms（2026-12-17）。

## 本地调试

### 完整插件调试（含 Web 界面）

```fish
set -gx DSH_HOME "$TMPDIR/dsh-zotero-dev"
mkdir -p -m 700 "$DSH_HOME"
cp ~/.dsh/.credentials.yaml "$DSH_HOME/"   # 仅预置写入凭据；插件配置见块后说明
chmod 600 "$DSH_HOME/.credentials.yaml"
npm run build
dsh plugin --profile web add .
npm run dev &        # 监听 Node 端变更
npm run dev:client & # 监听浏览器端变更
cd ../deepseek-harness && env DSH_HOME="$DSH_HOME" \
  node --import tsx/esm apps/cli/src/bin.ts web --port 3307
```

> 说明：插件配置持久化在当前 profile 的 `cordis.patch.yml`（`zotero` 条目）。Zotero 连接等配置首次在临时实例的插件管理器中打开 **dsh-zotero** 配置区填写一次即可（也可从现有 profile 的 `cordis.patch.yml` 拷入 `zotero` 条目的 `config`）。

> 学术组件：随包发布的 `dsh-zotero/scholarly` 行默认关闭，开关只有这一处。两份叠加层模板（`dev.cordis.yml.example` / `dev-lib.cordis.yml.example`）都会挂载学术组件，本地调试无需先在插件管理器里打开该行；在真实 profile 中调试时，在「包含的组件」中启用该行即可，工具与设置页即时生效，无需重启。

### 仅 Host 端调试（支持 HMR）

```sh
npm run build                                    # 首次构建 lib/ 目录
npm run dev &                                    # 监听并自动增量编译至 lib/
cp dev-lib.cordis.yml.example dev-lib.cordis.yml # 复制叠加层模板并配置实际绝对路径
dsh web --patch ./dev-lib.cordis.yml --port 3307
```

> 注意：`dev-lib.cordis.yml` 叠加层通过配置构建入口的绝对路径（`<absolute-path-to-dsh-zotero>/lib/index.js`）加载插件，使得 Host 端（模型工具）能在 Loader 监视下实现免重启热重载；但 Harness 客户端模块加载器仅解析已注册的裸包名，因此该模式不加载浏览器端前端组件（设置页、文献轨迹与文献面板）。如需调试前端 UI，请使用上述「完整插件调试」流程（`dsh plugin --profile web add .` 与 `npm run dev:client`）。

### 诊断面板与诊断包

排查插件运行问题时，可在配置区开启「开启诊断」后，在插件详情页底部的「服务状态」区块中查看连接状态与「诊断记录」卡片：

- **日志收集与过滤**：开启诊断后，收集并保留相关条目，支持按级别筛选（「仅问题」筛选 warn 与 error）。条目按时间倒序排列，连续出现的重复记录会自动合并计数；
- **诊断模式**：在 dsh-zotero 配置区的「基础设置 → 诊断」分组中开启「开启诊断」并保存后，「服务状态」区块中出现「诊断记录」卡片并记录详细排障日志；
- **前端异常捕获**：前端界面（文献轨迹、文献面板、工具卡片等）发生渲染崩溃时，错误边界会自动记录异常信息，并在 `surface` 字段标明触发位置（如 `sources`、`tool:zotero_search`）；
- **导出诊断包**：点击「复制诊断信息」可生成包含插件版本、Zotero 端点与版本、debug 状态及全部缓冲记录的文本包，便于粘贴至问题报告。

### 实时验收

先取得用户对具体文档的授权。列明未测项目；夹具无法验证真实模型的路由、科研质量或 token 用量。

- **MinerU free / pro 实时上传**：分别用内容已知的专用合成 PDF（附件放隔离库/测试条目）测试；无 pro 凭据或实时服务时列为未验收。
- **浏览器端到端验收**：打包到临时 Harness profile，实际操作附件解析、顶层附件、URL 解析、重新解析、取消、重连、组件切换与模型切换，验证按钮权限、进度、错误恢复、窄屏/键盘与旧响应隔离。

## 发布检查清单

发布前运行 `npm run release:check`。实测结果随版本记录，不写进本指南。各项任务见 [CI](../.github/workflows)。

发布机器另跑 `npm run perf:check`（需将 `TMPDIR` 指向规范的外置 scratch）：它运行全文索引、搜索及 ResearchStore 三份合成基准并写出墙钟报告；ResearchStore 使用 `JsonStorage` 的真实逐记录存储域，覆盖 10、100、1000 个 artifacts 与每项 1、8 个修订的组合。每种 workload 单独运行，数据通过 `ResearchStore.copyArtifact()` 复制完整修订祖先写入，重开存储域后预热 5 次并采样 30 次完整范围加载，记录 p50、p95 和进程峰值 RSS。加载时间样本在存储域完成磁盘打开后采集，RSS 包含该进程内已加载的 JSON 记录。搜索基准的 `--filtered-walk <output>` 模式只运行 1k/5k/10k/20k 过滤遍历样本，记录该进程的峰值 RSS（`rssMiB`，来自 `process.resourceUsage().maxRSS`）；完整模式另外在 Local 搜索完成后经两次强制 GC 记录 `steadyHeapMiB`，与进程峰值 RSS 分开。CI 不比较这些机器相关指标；报告可用 `--baseline <path>` 与同机基线比较，任一 `*Ms` 或 `*MiB` 指标回退超过 25% 即失败。

`npm run copy:audit` 是确定性文案检查，已进入 `release:check`。`npm run verify:search` 是只读的手工核对：默认自动查找已安装的 Zotero 归档（macOS 先查 `Zotero.app/Contents/Resources/app/omni.ja`），也可用 `--source <file>` 或 `--archive <omni.ja>` 指定；它不联网，逐字符比对 `src/search-text.ts` 与 Zotero 的 `normalizeForSearch`，需要 Node 24。

三平台安装 smoke 将 `tests/fixtures/dsh-cli-consumer/` 的清单和 lockfile 复制到 runner 临时目录，再用 `npm ci` 安装固定版本的 dsh CLI 与 pnpm。各平台的浏览器作业还按照 lockfile 安装仓库开发依赖。npm 缓存键包含两份 lockfile。CLI 安装步骤输出 npm 分阶段耗时，作业失败时保留计时文件。

### 版本、发行说明与发布动作

版本号以 `package.json` 为准，发布前同步更新 `package-lock.json` 根清单，并准备该版本的变更、验证结果与迁移要求。若该版本包含已接受的 alpha 数据重置（例如首次打开时清除旧研究存储域），tag 注释与发行说明必须明确写出会丢弃哪些数据、用户需要重新记录什么；未声明的重置不得随版本发布。版本 tag 使用 `v<version>`，指向通过全部门禁的 main 提交；tag、清单版本与发行说明版本必须一致。预发布版本使用 SemVer 写法（如 `1.3.0-alpha.1`），npm 发布时显式选择首个预发布标识作为 dist-tag（此例为 `alpha`；纯数字或 `latest` 标识使用 `next`），GitHub Release 同步标记为 prerelease 且不设为 Latest。正式版本发布到 `latest`。

CI 的 quality gate 生成 `release-artifact-<source SHA>`；安装矩阵的三个平台都消费其中的确切 tarball，由 consumer lockfile 安装发布版精确 pin 的 dsh CLI，保持宿主默认的 pnpm 构建批准策略，并从安装后的 profile 实际 import 五个宿主入口。Linux 继续验证浏览器组合、设置保存与重载。publish 作业下载该产物，验证来源及每个文件后，以 CAS lease 更新项目的 tag 发布通道 `stable` 分支；`prebuilt.yml` 则更新跟随 main 的滚动通道 `release`。两个通道各自记录来源：main 被 amend 或 force push 重写后，滚动通道在下一次运行中自动以当前 main 重新初始化，`stable` 仍只允许沿 main 历史前进。发布作业只下载、验证并发布既有产物。旧 tag 的来源早于已发布来源时，推送被拒绝。

npm 发布与 GitHub Release 已自动化：推送 `v<version>` tag 时，`npm-release` 作业下载同一份已验证产物，重新校验来源与每个文件，并核对 tag、manifest 与产物内的版本一致。发布前查询 `registry.npmjs.org`。已有版本的名称、版本和 SHA-512 integrity 必须与产物一致。首次查询返回 404 时，作业通过 OIDC 将 `artifact.json` 指定的原 tarball 提交给 npm，符合条件的公开包自动附带 provenance。

`verify-npm-release` 下载公开 tarball 并校验实际字节；校验通过后创建或更新 GitHub Release，正文记录 tag 注释、GitHub 生成的变更说明、源 SHA、artifactDigest 和 tarballSha256。作业使用源提交的脚本核验。版本暂不可见时最多查询 12 次、间隔 10 秒；持续返回 404 时在作业摘要中提示，待 npm 显示 **Published** 后可重新运行。原产物保留 7 天，下载或核验失败后也可重新运行。内容变化需要新版本与重新验证。

启用延迟核验前，在 GitHub 仓库 Settings → Environments 的 `npm-publication` 环境设置 **15 分钟** wait timer，并将核验工作流合入默认分支。GitHub 在等待结束后启动 runner；核验作业最多运行 15 分钟。

可信发布要求 npmjs.com 上为 `Vncntvx/dsh-zotero` 配置可信发布者，workflow 文件名须精确为 `release-branch.yml`（区分大小写，含扩展名），并允许 `npm publish`；配置绑定文件名，重命名会导致发布中断。一次性配置步骤与故障排查见本节。

本地 `npm run release:branch -- --dry-run --source-sha <HEAD SHA>` 可审阅产物；工作树须干净。真实推送要求显式 `--push --artifact <checked artifact directory>`，目标固定为项目 origin 的滚动 `release` 分支；加 `--branch stable` 审阅或发布 tag 通道。

发布与 harness 升级的浏览器验收：在完整 `release:check` 之后运行 `npm run smoke:web-composition`，保留临时 profile、浏览器报告和错误日志；保证范围按实际测试的精确 pin 计。

要同时验收从文献面板打开阅读器，在隔离的 Zotero profile 中为一个具名条目导入至少两页的可搜索 PDF。运行 `npm run smoke:web-composition -- --reader-zotero-base-url http://127.0.0.1:24193/api --reader-fixture-title 'Synthetic Reader verification paper'`，填写隔离实例的端口和父条目完整标题。脚本在一次性的 Harness profile 中启用阅读器，经文献面板打开条目，将 PDF 选区及页段加入草稿，并验证关闭阅读器后恢复第 2 页。环回测试模型完成合成对话轮次。脚本重新加载会话后从历史引用打开第 2 页，再停用阅读器并验证原生预览。样本超过隔离 Harness profile 的整文件预览上限时传入 `--reader-native-pdf-limit`。脚本验证阅读器渲染后，原生预览对同一文件返回 `workspace-file/too-large`。用 `shasum -a 256` 计算样本的指纹，将十六进制摘要传给 `--reader-pdf-sha256`，可同时核对持久化指纹及关闭后的 Worker 和画布清理。浏览器验收会输出该样本从点击到画布可见的耗时。

传入 `--reader-note-fixture-title` 和独立笔记在文献列表中的完整标题，可同时验证打开笔记。若父条目恰有一个名为 `Synthetic saved snapshot` 的本地 HTML 附件，且正文含 `Captured methods` 标题，可将父条目完整标题传给 `--reader-snapshot-fixture-title`，验证快照标题可见且图片未激活。

若快照所在条目还包含类型为 `text/markdown` 的 `Synthetic attachment Markdown` 和类型为 `text/plain` 的 `Synthetic attachment plain text`，加上 `--reader-text-attachments`。Markdown 样本包含 `# Structured methods`、`**bounded result**` 与 `![Source chart](https://example.invalid/chart.png)`。UTF-8 文本样本在两行分别包含 `Synthetic sample: 𝒳 and β` 和 `Second line, literally **written**.`。使用带图笔记样本及 `--reader-result-note-preview` 时，测试还验证关闭并重新打开编辑器后保留选区格式，以及模拟存储配额错误后仍可恢复草稿。

传入 `--reader-parsed-fixture-dir` 指向隔离产物目录，其中应有已提交的 PDF 样本 Markdown 产物，带实例限定符的附件 ref 和完整 PDF SHA-256 必须一致。将样本第 2 页片段置于单独的 Markdown 段落。浏览器确认解析启用说明后，验证跳到缓存文本块以及返回 PDF 高亮。同一套样本还检查摘录 PNG、主动提交的会话模型翻译和发送后按引用高亮准确选区。加上 `--reader-result-note-preview` 可在隔离组合中启用写入界面，核验回答和附件出处已预填到可编辑笔记。预览测试取消两个表单，并检查标注列表仍为空。若笔记样本带有替代文本为「Synthetic note figure」的 32 × 12 PNG 及外部图片，可同时传入 `--reader-note-fixture-title` 和 `--reader-note-embedded-image`，验证本地图片按需加载且外部图片保持惰性。

传入 `--reader-cached-region-text` 可验证截图按需读取同指纹的 MinerU 缓存文字。`content_list.json` 需在文字层空白区域放置一个合成 `text` 块；浏览器打开样本 PDF 并截取该区域，再将缓存文字和来源记录引用到草稿。

用 `--reader-non-pdf-history` 同时指定 `--reader-note-fixture-title` 和 `--reader-snapshot-fixture-title`。隔离的笔记和 HTML 快照需包含脚本预期的样本文字。重载已完成轮次后，浏览器重新打开笔记并核对快照中的确切高亮范围。

双附件样本可传入 `--reader-sibling-pdf-title` 指定另一份 PDF 的标题；脚本据此在文献面板的 PDF 选择框中选回原件，再按单附件流程继续。结果笔记样本还通过回环会话模型翻译选区并显示译文。

加上 `--reader-capture-image`，验证从输入区粘贴的已确认 PNG 和来源记录到达回环测试模型。用 `--reader-evidence-ref` 指定样本条目的限定 ref，验证检索证据和保存的论点链接可在阅读器中打开。加上 `--reader-semantic-model-dir` 指向已安装锁定 `lightweight` 模型的目录，要求检索实际发生 ONNX 匹配。已安装包检查还会向语义 Worker 提供一个缺失的模型目录，以核验错误回执。

使用 `--reader-result-note-preview` 时，可用 `--reader-write-probe-attachment` 传入隔离配置中尚无标注的 `[dsh-zotero-reader-probe]` PDF 的实例限定 ref。浏览器核对所选 Reader 标签对应指定父条目下唯一同名的 PDF 后，再以 owner 身份提交直接写入。测试人员需在 Zotero 桌面端处理原生 Local API 授权提示。脚本会在创建和编辑后回读标注，再核验是否删除。加上 `--reader-result-note-write` 可将回答保存为样本 PDF 父条目的关联笔记。宿主测试覆盖 Agent 审批及计划审查。脚本从同一实例回读笔记，核验父条目、回答和附件完整 ref。样本数据会保留此笔记，因此请在一次性配置中运行。若写入中途停止，应先在 Zotero 检查样本，再开始新一轮。

完成构建后，运行 `npm run smoke:reader-pdf` 默认测试 Chromium。设置 `READER_PDF_BROWSER=firefox` 或 `READER_PDF_BROWSER=webkit` 可改用另一种已安装的 Playwright 浏览器。Firefox 使用配置的临时目录下独立的应用数据和本地应用数据目录，使打包浏览器在 macOS 27 上无需访问用户的 Firefox 数据即可启动。退出时脚本会删除这些目录。发布流程在 Linux 上用三种引擎验证已安装包的 PDF 运行时，在 macOS 和 Windows 上用 Chromium 验证。样本包括带有表格的富文本摘录，以及包含公式、表格和图表的双栏论文。[Playwright 浏览器安装](https://playwright.dev/docs/browsers)

设置 `READER_PDF_BENCHMARK=1` 并运行 `npm run smoke:reader-pdf`，测量同时打开文本 PDF 和 320 页合成扫描 PDF 的表现。脚本包含损坏文档，并输出首尾页画布耗时、保留的画布数、主线程最长任务和 Worker 释放结果。

运行 `npm run smoke:reader-document` 验证 HTML 快照的样式隔离与选区、Markdown 渲染，以及长 TXT 的查找和末尾命中跳转。默认使用 Chromium，可设置 `READER_DOCUMENT_BROWSER=firefox` 或 `READER_DOCUMENT_BROWSER=webkit`。
