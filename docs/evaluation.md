<p align="right"><a href="evaluation.en.md"><b>English</b></a></p>

# 评测与准入数据

评测数据来自固定语料与归档向量，涵盖解析检索性能、语义准入档位和真实语义模型验收。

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

---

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
