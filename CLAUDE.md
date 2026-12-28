# CLAUDE.md

本文件给自动化助手提供本仓库的约定。

## 版本与变更日志

- 改版本时同时递增 `pubspec.yaml` 的版本号与构建号。
- 更新内容写在 `CHANGELOG.md`，按提交日期分节，标题格式 `## YYYY-MM-DD`（如 `## 2026-12-28`），每节不超过 3500 字；同一天有多条改动合并到同一日期节下。
- 每条只写简单描述，不写实现细节。
- 未实机验证的改动标「开发快照」，如用户未反馈异常开始新的任务，且代码逻辑验证通过后移除标记。

## 代码风格

- 不新增解释性注释，必要的编译或工具指令除外。用清晰命名和模块边界表达意图。
- 不为 UI 内容写单元测试；界面验收由用户负责，除非用户明确要求，不主动打开界面或做实机测试。

## 架构

- 界面在 `lib/`，原生能力在 `native/core/`（Go），两者通过 `lib/core_bridge.dart`
  的 FFI 桥接通信。新增原生能力时，`AppRepository` 抽象类要带默认实现，
  这样测试替身不必同步修改。
- 站源是运行时加载的 JS 模块（`native/core/module_*.go`），构建时由
  `scripts/build_native.py` 复制进 `native/core/bundled/` 再 `go:embed` 打进核心
  （默认内置红果，可用 `--bundle`、`BUNDLED_MODULES` 覆盖，或 `--no-bundle` 不内置）。
  该目录不入库。

## 站源模块约定

- 模块只发同步调用，不能用 `async` / `Promise`。
- ID 格式 `<sourceId>:<key>`（剧集）/ `<sourceId>:<key>:<chapterKey>`（分集），发布后不要改，
  否则用户的追剧、记录、下载全部失效。
- 跨调用状态走 `host.saveState` / `host.cacheSet`，不要依赖顶层变量（多实例不共享）。
- 模块可声明 `customAction`，长按站源时挂自定义面板（换源、设置等）。
- 新增站点前先在本地验证列表、详情、取流三段都通，再打包。