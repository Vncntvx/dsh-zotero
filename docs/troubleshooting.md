<p align="right"><a href="troubleshooting.en.md"><b>English</b></a></p>

# 故障排查

常见问题、可能原因与处理方式按主题分组；条目编号保持不变，便于文内引用。

## 连接与本地 API

### 1. Zotero 无法连接

- **现象**：工具调用返回 `ZOTERO_NOT_RUNNING` 错误。
- **原因**：Zotero 桌面端未运行，或本地端口未处于监听状态。
- **排查**：启动 Zotero 桌面版，在 **设置 → 高级** 中确认已勾选“允许此计算机上的其他应用程序与 Zotero 通信”。

### 2. 本地 API 请求被拒绝 (403)

- **现象**：工具调用返回 `ZOTERO_API_DISABLED` 错误。
- **原因**：Zotero 运行中，但本地 API 通信权限被关闭。
- **排查**：进入 Zotero **设置 → 高级**，勾选“允许此计算机上的其他应用程序与 Zotero 通信”。

### 3. API 版本不兼容

- **现象**：工具调用返回 `ZOTERO_API_VERSION` 错误。
- **原因**：Zotero 本地 API 版本与插件支持的版本不一致。
- **排查**：根据错误信息提示的版本号判断，若 Zotero 版本过低，请升级 Zotero；若 Zotero 本地 API 升级，请更新 dsh-zotero 插件。

### 11. Server ID 或 ref 不匹配

- **现象**：工具调用返回 `ZOTERO_SERVER_MISMATCH` 错误。
- **原因**：使用的 ref 来自另一个 Zotero 实例（如更换了数据库路径或同步至新机器）。
- **排查**：重新执行搜索获取当前实例下的新 ref，避免跨实例复用历史 ref。

## 安装、配置与诊断

### 8. 安装提示 nothing installable

- **现象**：执行 `dsh plugin --profile <profile> add` 时报错 `nothing installable: the plugin(s) need a build step`。
- **原因**：从 GitHub 源码分支安装时需在本地编译，而 pnpm 默认拦截依赖构建。
- **排查**：
  - 推荐：改用 npm 包名或 GitHub `#stable` / `#release` 预构建分支安装。
  - 若需从源码构建：在当前 profile 的 `pnpm-workspace.yaml` 中为 `dsh-zotero` 设置 `allowBuilds: true` 后重试。

### 12. 配置文件修改后未生效

- **现象**：修改配置后插件行为未发生改变。
- **原因**：改错了文件或位置。用户层配置位于当前 profile 的 `cordis.patch.yml` 中对应条目（`zotero` / `library` / `scholarly` / `enrichment` / `reader`）的 `config`；也可能是 YAML 键层级写错，或该项被 home patch / 命令行 overlay 覆盖。
- **排查**：在插件管理器中打开 **dsh-zotero** 的配置区保存一次（写入落在当前 profile 的 `cordis.patch.yml`），并在详情页底部的服务状态卡点击刷新验证状态；确认修改的是当前启动所用 profile 的文件。

### 18. 如何获取诊断信息

当报错信息不足以排查问题（如功能静默失效、卡片或标签页渲染异常、返回结果异常）时，可按以下步骤导出诊断日志：

1. 在插件管理器中打开 **dsh-zotero** 的详情页，在配置区「基础设置 → 诊断」分组中开启「开启诊断」并保存。
2. 开启后，详情页底部的「服务状态」区块中会出现「诊断记录」卡片；复现一次问题后，点击卡片中的「复制诊断信息」，将内容附在问题反馈中。
3. 导出的诊断包包含插件版本、Zotero 运行端点与版本、调试开关状态以及按时间倒序保存的日志条目（前端组件渲染异常也会自动汇总至此）。

注意：诊断记录仅保留在当前进程内存中，宿主重启后将被清空。如需保留排查信息，请在重启宿主前完成复制。

### 27. 从 main 源码分支安装报 ERR_PNPM_IGNORED_BUILDS

- **现象**：执行 `dsh plugin --profile <profile> add github:Vncntvx/dsh-zotero`（未带 `#stable` 或 `#release`）时 pnpm 以 `[ERR_PNPM_IGNORED_BUILDS] Ignored build scripts: dsh-zotero@…` 失败，退出码 1；包已链接，但命令报告失败。
- **原因**：源码分支不带预构建的 `lib/`，安装时由插件自己的 `prepare` 脚本现场构建；pnpm 11 起，依赖的构建脚本没有显式决定会让整次安装判为失败。npm 包、`#stable` / `#release` 分支与本地 tarball 都带预构建产物，安装时直接使用这些产物。语义排序的 WASM 运行时也随包发布，不需要任何批准。
- **排查**：在当前 profile 的 `pnpm-workspace.yaml` 中批准这一个脚本，然后重跑同一条 `add`：

  ```yaml
  allowBuilds:
    dsh-zotero: true
  ```

  这是授权该包在安装期执行自己的构建脚本；只对可信来源这样做，并把源码链接钉到 commit。桌面客户端也可以直接点安装失败页的「允许这些脚本并重试」。不要通过关闭 pnpm 的构建脚本策略来绕过。

## 组件与功能开关

### 4. 学术检索工具不出现

- **现象**：模型看不到 `scholarly_search` 等 7 个学术工具，或设置页的「学术检索」标签页只显示一条提示、没有任何字段。
- **原因**：`dsh-zotero/scholarly` 组件未挂载。该组件随包发布但默认关闭，只有「包含的组件」中的这一行控制挂载；启用后才注册服务、传输层和工具。
- **排查**：在插件管理器「包含的组件」中打开 `dsh-zotero/scholarly` 那一行；启用后无需重启，工具与设置页即时生效。外部检索的授权边界见[产品模型](product-model.md)。

### 5. 安装后当前会话看不到 Zotero 工具

- **现象**：Agent 无法识别或调用 Zotero 相关工具。
- **原因**：当前会话创建于插件加载之前。
- **排查**：新建对话会话即可使新安装的工具生效。

### 23. 旧版密钥字段导致学术检索组件无法挂载或告警

- **现象**：`dsh-zotero/scholarly` 组件加载失败，错误消息含 `s2Key` / `ncbiKey` / `openalexKey` 并列出迁移步骤；或组件正常挂载，诊断记录出现一条 `scholarly.config.legacy-credential-fields` 告警。
- **原因**：旧版配置把 API 密钥字面量存进 `scholarly.config`；当前 schema 已移除这三个字段。空字符串、纯空白与 `undefined` 在挂载时忽略；非空字符串不再生效，组件照常挂载并告警一次（只列字段名，不含值）；非字符串值使挂载被拒绝。
- **修复**：打开当前 profile 的 `cordis.patch.yml`，从 `scholarly` 条目的 `config` 删除 `s2Key` / `ncbiKey` / `openalexKey`；在设置页「学术检索 → 数据源身份与密钥」把密钥重新输入到三个密码框（保存时把建议引用名 `S2_API_KEY` / `NCBI_API_KEY` / `OPENALEX_API_KEY` 写入配置，并把密钥值写入宿主凭据存储）；轮换旧密钥：旧值曾以明文存储。重启 profile 后重试。

### 24. 学术检索报 `ZOTERO_SCHOLARLY_CREDENTIAL_UNRESOLVED` / `ZOTERO_SCHOLARLY_CREDENTIALS_UNAVAILABLE`

- **现象**：`scholarly_*` 工具调用失败并返回上述错误码之一。
- **原因**：`UNRESOLVED` 表示配置的引用名不是合法环境变量名，或凭据存储中没有该引用的值；`UNAVAILABLE` 表示配置了引用，但宿主没有装载凭据服务。两种情况都按 fail-closed 拒绝调用。
- **修复**：检查 profile 配置中「学术检索」的引用名拼写与语法（首字符为字母或下划线，其后仅字母、数字、下划线）；确认该引用在宿主凭据存储中有值（设置页密码框保存，或由凭据管理/环境变量层提供）；只想匿名访问时在配置中清空引用并删除对应密钥；`UNAVAILABLE` 时让宿主装载凭据 provider（如 `@deepseek-ai/dsh-credentials-local`）。

### 26. 文档解析组件的错误码

- **现象**：主动解析或语义读取返回 `ZOTERO_ENRICHMENT_*` 错误码。
- **原因与排查**：
  - `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`：语义检索已开启，但所选模型缺失、损坏，随包发布的推理运行时文件缺失或推理失败。读取返回错误。请下载、修复或校验模型；运行时文件缺失时重新安装插件；也可关闭语义检索以使用完整 BM25。
  - `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`：`pro` 精准模式下配置的 MinerU Token 凭据引用无法解析，读取返回错误。检查引用名与宿主凭据存储中的值。
  - `ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE`：主动解析需要会话所属 `ctx.jobs` 与实时会话控制器，当前缺失；确认在可用的会话与宿主环境中提交。
  - `ZOTERO_ENRICHMENT_OPERATION_CONFLICT`：同一操作 id 被以不同目标或配置快照重放，或该解析代次已被更新的提交取代；改用新的操作标识重新提交，升级冲突时先读取当前代次。
  - `ZOTERO_ENRICHMENT_TASK_FAILED` / `ZOTERO_ENRICHMENT_ARCHIVE_INVALID` / `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT` / `ZOTERO_ENRICHMENT_OUTPUT_INVALID` / `ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED`：分别是 MinerU 任务失败、归档包校验失败、输入超出接口上限或非 PDF、输出目录校验失败、模型在全部镜像源下载失败。解析失败时返回错误。
- 完整错误码清单见[工具参考 · 错误码](tools.md#错误码)；上传相关的网络与授权边界见[产品模型](product-model.md)。

### 28. 学术检索在本地代理的 fake-IP 下失败

- **现象**：`scholarly_search` / `scholarly_get` 的每个源都报 `fetch failed`，或错误消息写明某个主机解析到 `198.18.x.x`；文献面板的 MinerU 解析在提交阶段失败；浏览器或普通 `fetch` 访问同一站点正常。
- **原因**：Clash/mihomo 的 TUN 模式启用 fake-IP 后，本机解析器把域名解析成 `198.18.0.0/15` 的占位地址。插件对白名单索引主机、HTTPS 开放获取 PDF 与 MinerU 的 HTTPS 目标接受这个占位地址，连接身份由已审阅主机名和 TLS 证书绑定；明文 HTTP 的 PDF、文献面板的 URL PDF 阅读，以及模型下载仍要求真实公网地址。解析失败的对话框、回执与持久记录会带上失败原因（地址与凭据已脱敏、长度受限）。
- **修复**（仅在需要让白名单索引主机重新使用真实公网地址时）：在 Clash Verge 的 Merge/覆写配置中关闭这些主机的 fake-IP。已审阅主机名的唯一真源是 `src/scholarly/transport/hosts.ts` 的 `SCHOLARLY_HOSTS`，其中一个的后缀写法如下：

  ```yaml
  dns:
    fake-ip-filter:
      - '+.publisher.example'
  ```

  按该表逐个补 `+.` 条目即可。出版商域名、`mineru.net` 与模型下载种子主机都不在这张表里：它们要么是已接受占位地址的 HTTPS 目标，要么是需要自身真实公网地址的严格路径。URL PDF 阅读与模型下载从不使用占位地址，给索引主机加 `fake-ip-filter` 不会改变它们；要用明文 HTTP 访问出版商或阅读 URL PDF，请让该目标拿到真实公网地址（或把代理切到 `redir-host`）。

- **自查**：`node -e 'require("node:dns").lookup("api.openalex.org",{all:true},(e,a)=>console.log(e||a))'`；返回 `104.20.x.x` 这类真实公网地址即生效。
- **边界**：不要为了让它通过而放宽插件的地址判断；`redir-host` 模式也能通过，但会失去 fake-IP 的分流与防泄漏优势。

## 读取、检索与导出

### 6. 搜索有结果但检索不到全文片段

- **现象**：`zotero_retrieve` 返回空片段列表，或 `sourcesSkipped` 中包含 `"fulltext"`。
- **原因**：目标 PDF 在 Zotero 中尚未建立全文索引。
- **排查**：在 Zotero 客户端中右键点击该附件，选择“重新建立索引”；或使用 `zotero_get(ref="zotero://user/0/item/ABCD1234", locations="best")` 获取本地文件路径进行查阅。

### 7. PDF 阅读与 Zotero 文献定位

- **原生阅读**：在文献面板、文献轨迹或工具卡片中点击「阅读 PDF」，本地附件会在 DeepSeek Harness 右侧边栏的阅读栏打开，无须跳转外部应用程序；桌面端和 Web 端行为一致。文献面板的阅读栏锚定面板所属会话，多会话时打开的是当前会话。
- **URL 附件**：附件本身是外部 URL（而不是本地 PDF 文件）时，「阅读 PDF」在浏览器新标签页打开该地址。
- **打开被拒绝**：宿主拒绝打开阅读栏或新标签页时，动作行就地显示行内提示。
- **快速定位**：若需在 Zotero 本地客户端中查看对应条目，点击「复制标题」，粘贴到 Zotero 快捷搜索栏（快捷键 `Cmd+F` 或 `Ctrl+F`）即可定位；或点击「复制链接」，将规范深链（支持个人库与群组库）粘贴到外部笔记或地址栏。
- **阅读器写入被拒绝**：`userWriteEnabled` 开启后，宿主所有者从阅读器提交的 Remote 写入可直接执行，不需要活动对话轮次或 Agent 会话审批。若使用 Agent 发起的写入，仍需 `writeEnabled`、活动会话、必要的 preflight、会话审批和计划审查；空闲会话中的 Agent 写入会被拒绝，草稿仍保留在标签页中，也可以直接在 Zotero 的编辑器中修改。

### 10. 单次导出超过 50 篇限制

- **现象**：工具调用返回 `ZOTERO_INVALID_ARGUMENT` 错误，提示 refs 数量超出限制。
- **原因**：除 `citation` 外的六种格式（`bibliography`、BibTeX、BibLaTeX、RIS、CSL JSON 与 CSV）单次最多导出 50 篇条目，受 Zotero `itemKey` 请求上限约束。
- **排查**：分批次调用 `zotero_export`，每批控制在 50 篇以内；或改用 `citation` 格式，它按 50 一组自动分批，但需先将配置文件中的 `maxExportRefs` 调至 50 以上。

### 13. 对话中工具卡片未直接展开

- **现象**：模型调用了工具，但消息流中仅显示一条摘要栏（如“已调用工具 · 2.1s”）。
- **原因**：DSH 通用设置中的“工作步骤展示”默认为标准模式，执行完毕后自动折叠过程卡片。
- **排查**：点击消息上方的过程摘要栏即可就地展开卡片；若需始终默认展开，可在 **设置 → 通用设置 → 工作步骤展示**（`Settings → General → Work details`）中选择 **完全展开**（`verbose`）。

### 21. 复制引文失败

- **现象**：从文献面板条目检视器动作行的「导出引文」菜单复制格式失败，动作行显示 `复制失败：<原因>`；请求期间按钮显示「正在生成…」，但剪贴板没有写入内容。
- **原因**：`zotero/export` 端点请求失败（本地 API 不可达、超时、导出内容超出限制、ref 或格式不受支持），或浏览器拒绝剪贴板写入（非安全上下文、无剪贴板权限）。
- **排查**：确认 Zotero 连接正常（见第 1、2 项）后重新点击该格式一次；单条复制不受 `maxExportRefs` 影响，若错误信息指向导出内容过大，检查 profile 配置中的 `maxExportChars` 与 `maxExportRefs`；剪贴板不可用时改用「复制Zotero链接」或「阅读 PDF」抄录。若失败持续，按第 18 项复制诊断信息。

### 22. 文献轨迹为空

- **现象**：文献轨迹标签页已出现，但「文献」视图显示「本会话还没有 Zotero 文献」。
- **原因**：本会话尚未调用任何读类工具（检索、浏览、详情、子对象、原文片段、附件定位、导出）；或会话创建于插件加载之前，Agent 没有可用的 Zotero 工具；或仅进行了写入与库外学术检索。文献轨迹只记录读类工具与导出，写入由审批卡记录，库外文献保存入库后才出现。
- **排查**：先在对话中让 Agent 检索或读取文献库（如 `zotero_search`、`zotero_get`）；确认会话在插件加载后创建并重试；确认核心 `webEnabled` 开启。学术检索结果需保存进 Zotero 文献库后才会出现在轨迹里；轨迹反映 Agent 的工具调用。

## 写入与审批

### 14. 写入被 `ZOTERO_INVALID_ARGUMENT` 拒绝

- **现象**：写工具立即返回 `ZOTERO_INVALID_ARGUMENT`，消息形如 `Unknown itemType "…"`、`A new item needs at least a title or a URL`、`add and remove must carry at least one entry between them`、`tags must carry at least one item`。
- **原因**：这类检查在工具层完成，先于任何网络请求；因此不弹出计划卡，Zotero 也不会收到写入。
- **排查**：按消息修正参数：`itemType` 使用闭集（`webpage` / `journalArticle` / `book` / `conferencePaper` / `report` / `thesis` / `document` / `preprint`）；列表参数非空；`set` 只写可更新字段。
- 另一类 `ZOTERO_INVALID_ARGUMENT` 需要先读取才能判定，因此出现在批准与读取之后：`A collection named "…" already exists at that level`、`Field "…" is not valid for item type "…"`。两者仍不发写入请求，但计划卡已弹出。

### 15. 删除计划卡上的数量显示 unknown

- **现象**：`zotero_delete_collection` 或 `zotero_delete_library_tags` 的计划卡中，条目数 / 子合集数 / 标签计数显示 `unknown`。
- **原因**：删除前的预览读取是尽力而为，读取失败不阻塞计划；删除本身仍携带读取到的库版本前置。
- **排查**：先在插件详情页的服务状态卡确认连接正常，可拒绝本次计划卡后重跑以取得准确计数。

### 16. 写入返回 ZOTERO_WRITE_CONFLICT (412)

- **现象**：写入提交被拒绝，返回 `ZOTERO_WRITE_CONFLICT`。
- **原因**：读取与提交之间对象被并发修改，版本前置条件未满足；这是预期的安全行为。
- **排查**：重跑一次工具；重跑会重新读取版本并重新执行合并。

### 17. 结果为 committed-unverified（写入已提交但未核验）

- **现象**：写工具返回 `committed-unverified`，卡片显示警示状态。
- **原因**：Zotero 已接受写入，但响应无法证明最终状态（提交未知或保存状态未核验）。
- **排查**：不要重试；在 Zotero 中按 key/ref 核对对象是否已创建或变更。

### 25. 撤销已保存的写入授权

- **操作**：打开插件管理器中的 dsh-zotero 详情页 → 「基础设置」标签页 → 「写入」分组 → 点「撤销已保存的写入授权」，勾选确认后执行。
- **效果**：删除插件保存在宿主凭据管理器中的 Zotero 写入密钥，并清空进程内授权。之后的第一次写入会重新弹出 Zotero 授权对话框。
- **边界**：这里只删除插件自己的记录；Zotero 侧已发放的「始终允许」密钥不会自动作废。若同时要清理 Zotero 侧，请在 Zotero 的本地授权列表中另行删除。

### 29. Full access 会话中的 Zotero 写入在计划审查前被拒绝

- **现象**：已开启 `writeEnabled`，写工具也已注册，但调用直接返回拒绝结果，没有显示计划审查卡。
- **原因**：`writeEnabled` 注册 Agent 写入工具，会话审批策略则决定调用能否进入计划审查。Full access 预设使用不受限的沙箱，并把审批策略设为 `never`，因此会在计划卡出现前拒绝写入。`stage: "session-approval"` 表示会话审批环节未放行，可能由策略或用户拒绝导致。`stage: "plan-review"` 表示计划未获批准。DSH 对两种拒绝都返回 `rejected`，可根据 `stage` 判断未通过的审批环节。
- **排查**：在当前 profile 的 `cordis.patch.yml` 中更新 `permission` 行。该 patch 会替换该行的整个 `config`，请保留现有预设，并新增一个 `zotero-full-access` 预设：`sandbox` 取与 Full access 预设相同的值，`approval` 设为 `ask`。例如（把占位值替换为 Full access 预设的 `sandbox` 值，并保留其余预设）：

  ```yaml
  - id: permission
    name: '@deepseek-ai/dsh-permission-presets'
    config:
      presets:
        # 保留现有预设，包括 Full access 预设
        zotero-full-access:
          sandbox: '<Full access 预设的 sandbox 值>'
          approval: ask
  ```

  保存后，在当前会话的 Permissions 选项中选择 `zotero-full-access`，或在支持权限命令的入口运行 `/permission zotero-full-access`，然后重试写入。要将其设为新会话默认值，请在 General 设置的 Default session permission 行选择该预设。`approval: ask` 保留 Full access 文件权限，并启用会话审批与 Zotero 计划审查。

## 文献面板与文献轨迹

### 9. 文献轨迹不显示

- **现象**：会话顶部没有「文献轨迹」标签页。
- **原因**：核心配置项 `webEnabled`（「基础设置 → 文献轨迹 → 显示文献轨迹」）被关闭；或核心 `dsh-zotero` 组件行未启用、插件加载失败（浏览器半侧装配失败会以入口 reject 结束，harness 将插件标记为加载失败）。
- **排查**：
  1. 在插件管理器中确认 `dsh-zotero` 行已启用，详情页没有加载失败提示；
  2. 打开 **dsh-zotero** 详情页配置区「基础设置 → 文献轨迹」，确认「显示文献轨迹」已开启并保存；该开关保存后即时生效，不需要刷新页面；
  3. 文献轨迹与文献面板不是同一条门控链：文献轨迹只跟随核心组件与 `webEnabled`；文献面板需要两闸同时成立（`dsh-zotero/library` 组件行 + `rightSidebarEnabled`），见第 19 项。

### 19. 文献面板不出现

- **现象**：右侧边栏没有「文献面板」标签页或快捷入口；设置页的「文献面板」标签页只显示一条指向「包含的组件」的提示。
- **原因**：文献面板要出现，需要两闸同时成立：`dsh-zotero/library` 组件行已组合；组件自己的 `rightSidebarEnabled`（「文献面板 → 侧边栏显示设置 → 在右侧侧边栏显示」）开启。两闸都满足时才注册面板表面并允许 `zotero/browse|collectionPath|search|item|childPage|export` 请求。
- **排查**：
  1. 在插件管理器「包含的组件」中确认 `dsh-zotero/library` 行已启用并重载插件；
  2. 打开设置页「文献面板」标签页或 `dsh-zotero#library` 行的「配置」，确认「在右侧侧边栏显示」已开启并保存；该开关保存后即时生效；
  3. 两闸都满足仍不出现时，按第 18 项复制诊断信息，检查插件是否加载失败。

### 20. 文献面板离线

- **现象**：面板顶部状态灯显示「未连接」，工具栏以下替换为离线说明，浏览、检索与详情请求暂停。
- **原因**：本机 Zotero 未运行、本地 API 未启用、`baseUrl` 指向了错误的本机端口，或当前 Zotero 实例与面板引用的来源不一致（Server ID 不匹配）。
- **排查**：启动 Zotero 并在 **设置 → 高级** 中勾选“允许此计算机上的其他应用程序与 Zotero 通信”；核对配置区「基础设置 → 连接」中的 `baseUrl` 为当前实例地址；在面板点击「刷新」重新探测，恢复连接后列表与详情自动重载。状态灯与离线说明中的诊断文案可用于区分“未运行”与“本地 API 未启用”。

### 30. 在 Zotero 客户端里直接修改后面板没有自动刷新

- **现象**：在 Zotero 客户端中新增笔记、修改条目或改动集合后，已打开的文献面板仍显示旧列表或旧详情。
- **原因**：文献面板的变更流只覆盖本插件发起的写入（对话写入工具、面板写入与阅读器写入）。直接在 Zotero 客户端中的修改没有推送通道，面板不会自动感知。
- **处理**：重试当前列表或重新选择条目以重新读取；子项分页遇到 `libraryErrorStale` 时点击重试即可重新读取父项并加载子项。
