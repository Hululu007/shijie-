# 参与开发

## 提交前

- 用户能感知的改动在 `CHANGELOG.md` 当天日期（`## YYYY-MM-DD`）一节补一条，同一天合并到同一节。
- 界面改动不写 UI 单元测试；提交说明写清平台、页面和需要实机验收的内容。
- 未实机验证的改动标记为「开发快照」，用户确认后再移除。
- 不新增解释性代码注释，靠命名和模块边界表达意图。
- 不要提交 `android/app/src/main/jniLibs` 里的核心库，也不要提交 `native/core/bundled/`（构建时自动生成）。

## 代码检查

```bash
flutter analyze lib test
cd native && go build ./... && go test ./core
```

界面实机验收由用户完成。除非当前任务明确要求，不主动启动应用、模拟窗口或播放操作，也不额外测试安装包。

## 站源模块

站源是运行时加载的 JS 模块，放在 `modules/<标识>/`，一个目录一个模块，
包含 `manifest.json` 与 `main.js`。

- 写法见 `DEVELOPMENT.md` 的「站源模块」一节，模板见
  `native/module_example/jsexample`。
- 模块只发同步调用，不能用 `async` / `Promise`。
- 剧集/分集 ID 发布后不要改，否则用户的追剧、记录、下载全部失效。
- 新增模块前先在本地把列表、详情、取流三段都验证一遍。
