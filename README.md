# 视界

Flutter 多端影视播放器，适配手机、平板、电脑与电视。

- 包名：`com.shijie.player`
- 版本：见 `pubspec.yaml`
- 技术栈：Flutter（UI）+ Go（原生核心，c-shared 通过 FFI 调用）

## 目录

```
lib/              Flutter 界面与状态
  ui/             页面（发现/详情/播放/搜索/设置/我的）
  core_bridge.dart  FFI 桥接与 AppRepository 契约
native/           Go 原生核心
  core/           站源调度、播放、下载、网盘、订阅
  bridge/         c-shared 入口
modules/          JS 站源模块（构建时复制进 native/core/bundled/）
scripts/          构建与发布脚本
packages/         本地 patch 的第三方 package
android/ ios/ macos/ windows/   各平台工程
```

## 功能概览

- 多端界面：手机、平板、桌面窗口和电视模式共用一套界面，按设备形态调整布局、导航和焦点操作。
- 站源浏览：支持分类浏览、站源切换、分组管理、聚合搜索、标签搜索、继续观看、发现页网格/宽图/瀑布流布局，以及标题行数和列数设置。
- 剧集播放：支持选集、线路分组、倍速、清晰度、画面比例、弹幕、小窗、画中画、投屏入口和播放进度恢复。
- 追剧与历史：追剧更新检查、收藏、观看历史、本地搜索、最近观看和按用户独立记录。
- 下载管理：选集下载、下载队列、暂停/继续/重试、已下载管理、分集合并、批量导出和下载目录设置。
- 直播与解析：支持直播模块入口，以及 B 站、抖音、快手、YouTube、TikTok、普通网页视频和直链等链接解析入口。
- 模块生态：支持 JS 站源模块安装、调试、自定义操作、模块仓库、TVBox 订阅和内置模块更新。
- 数据与设置：支持多用户、外观主题、播放器按键、代理、隐私与无痕浏览、WebDAV 云同步、本地备份恢复和诊断信息。

## 环境与构建

前置：Flutter 3.47.9、Go 1.24+、Android SDK + NDK 28.2、JDK 21。Windows 构建还需要 Visual Studio 2022 C++ 工具链；macOS/iOS 构建需要在对应 Apple 环境执行。

常用入口：

```bash
# 依赖
flutter pub get

# Android Go 核心（arm64-v8a）
export ANDROID_HOME=/path/to/Android-SDK
export ANDROID_NDK_HOME=$ANDROID_HOME/ndk/28.2.13676358
python scripts/build_native.py --platform android --abi arm64-v8a

# Android APK
flutter build apk --release --target-platform android-arm64

# Windows 安装包
python scripts/build_windows.py

# Android APK（脚本会构建 Go 核心并复制到 dist/android）
python scripts/build_android.py --abi arm64-v8a
```

`scripts/build_native.py` 会先把站源模块复制到 `native/core/bundled/`，再由 Go 的 `go:embed` 打进核心。默认内置 `modules/` 下所有带 `manifest.json` 的模块目录，可用 `--bundle`、`BUNDLED_MODULES` 覆盖来源，或 `--no-bundle` 不内置。该目录和平台核心产物不入库。

应用不预置任何在线模块仓库：用户在「我的 › 模块 › 模块仓库」自行添加。

常用辅助参数：

| 参数 | 说明 |
|---|---|
| `-PemuAbi=x86_64` | 构建模拟器可用的包（`build.gradle.kts` 读取） |
| `PACKAGE_NAME` 环境变量 | 覆盖 applicationId |
| `PROJECT_URL` | 构建期 `--dart-define` 注入 |

## 站源模块

模块是运行时加载的 JS（两个文件：`manifest.json` + `main.js`）。把模块目录放进 `modules/<标识>/` 后重新执行 `build_native.py`，该目录会随包内置；`modules/` 下每个带 `manifest.json` 的子目录都会被收进安装包。

模块可声明 `customAction`，在长按站源时挂一个自定义面板（换源、设置等），契约见 `modules/` 内已有实现。

## 目录约定

- 站源统一走 `native/core/module_*.go` 的加载器，不在 Dart 侧直接拼请求。
- 播放取流走 `resolveMedia`，播放地址不受模块 `hosts` 限制。
- 分集标题里 ` · `（空格+U+00B7+空格）会被拆成线路分组。
- 用户能感知的改动写入 `CHANGELOG.md` 当天日期（`## YYYY-MM-DD`）一节。
- 未实机验证的改动标记为「开发快照」。

## 开发检查

```bash
flutter analyze lib test
cd native && go test ./core
```

界面改动不为 UI 内容新增单元测试；实机验收由用户完成。除非当前任务明确要求，不主动启动应用、模拟窗口或播放操作，也不额外测试安装包。

## 许可

GNU General Public License v3.0，见 `LICENSE`。

本仓库基于 [guoapp](https://github.com/Xanerix/guoapp)（作者 Xanerix，GPL-3.0）持续开发，保留原项目版权声明，并在其之上做了品牌、界面、原生核心与站源模块的改造。上游仓库以只读远端 `upstream` 跟踪，合并方式见 `DEVELOPMENT.md`。
