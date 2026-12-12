# Astra 任务栏歌词

在 Windows 任务栏「显示隐藏的图标」箭头左侧显示 [Folia](https://github.com/chthollyphile/folia-major) 当前播放的歌词和专辑封面。支持逐字高亮、翻译、罗马音、长句滚动和可选的播放控制。

[下载安装包](https://github.com/kyrame/astra-taskbar-lyrics/releases/latest) · [反馈问题](https://github.com/kyrame/astra-taskbar-lyrics/issues) · [AGPL-3.0](LICENSE)

![单行逐字高亮与双语任务栏歌词示例](astra-taskbar-lyrics/preview.png)

## 安装

需要 Windows x64、.NET Framework 4.8 和 Folia 桌面版 0.8.2 或更高版本。使用水平任务栏。

1. 在 [Releases](https://github.com/kyrame/astra-taskbar-lyrics/releases/latest) 下载名为 `astra-taskbar-lyrics-版本号.zip` 的附件。GitHub 自动生成的 Source code 压缩包没有编译好的显示程序。
2. 打开 Folia 的「设置 → 模组」，开启「社区模组」，将整个 ZIP 拖入模组页面。
3. 找到「Astra 任务栏歌词」，阅读权限说明并确认信任后启用。建议停用占用同一区域的其他任务栏浮窗。
4. 播放有时间轴的歌曲。前奏、间奏和没有同步歌词时显示歌名、歌手和专辑。缺少封面时显示音符。

本项目由社区独立维护，未经过 Folium 官方签名。请只从可信来源安装。停用或卸载可直接在 Folia 的模组页面完成。

## 让歌词适合你的任务栏

| 选项 | 效果 |
| --- | --- |
| 第二行 | 选翻译或罗马音，需歌曲已提供相应字幕 |
| 动画 | 逐字高亮、淡入淡出、上下滚动或直接切换。没有逐字时间时按行显示 |
| 位置 | 默认距托盘 8 个逻辑像素，宽度上限 300。空位不足时缩短，随后仅留封面或隐藏 |
| 外观 | 跟随系统深浅色、从封面取色或手动配色，支持已安装字体 |
| 时间偏移 | 正数提前，负数延后。播放页不可用时沿用最近一次测得的歌词偏移 |
| 显示器 | 主屏、所有带任务栏的屏幕或指定副屏。副屏需要开启 Windows 任务栏 |

默认鼠标穿透。选择「仅封面接收操作」或「整个组件接收操作」后，单击封面播放或暂停，双击打开 Folia，滚轮每格调整播放器音量 3%，右键切歌或临时隐藏。可在命令面板执行「临时隐藏或显示任务栏歌词」或「恢复任务栏歌词默认设置」。

## 权限和数据

| 清单权限 | 用途 |
| --- | --- |
| `playback.read` | 客户端被节流时读取主进程播放快照，继续同步歌词 |
| `playback.control` | 响应用户启用的播放、切歌和音量操作 |
| `stageLayers` | 获取播放页歌词时钟与封面地址，校准歌词时间，不拦截播放页点击 |

Folium 的主进程入口具有 Node.js 权限。模组从自身目录启动 `AstraLyrics.exe`，通过标准输入输出传递显示设置、当前歌词行、曲目信息、缩略图和控制指令。显示程序使用 UI Automation 和 Win32 读取任务栏控件的位置，用 WPF 绘制透明窗口。它不会注入 Explorer，也不会给系统注册服务。

模组复用 Folia 提供的封面地址，渲染进程可能向对应的图片源加载封面。显示程序不监听网络端口，不记录听歌历史。停止播放或手动隐藏 15 秒后会释放显示进程。停用模组会关闭该进程。

## 兼容性与反馈

在 Windows 11 26H2、Folia 0.8.2 环境下使用本机安装器逻辑校验过 ZIP，并用模拟播放事件测试了单屏底部任务栏的窗口定位、鼠标穿透、歌词切换和进程退出。预览图使用测试歌曲。不同音源的实际播放、多屏混合缩放、Windows 10 和第三方任务栏仍需要更多验证。

显示窗口不会为歌词预留系统空间。若未显示，请检查全屏与暂停隐藏设置、任务栏可用空间和临时隐藏状态。报告问题时请附上 Windows 版本、Folia 版本、屏幕缩放和复现步骤，注意遮挡个人信息。

## 从源码构建

在 Windows x64 下安装 .NET Framework 4.8 和 Node.js 20 或更高版本，在仓库根目录用 PowerShell 运行以下命令。

```powershell
node test.mjs
./build.ps1
node test.mjs --live --idle
```

构建脚本调用系统的 C# 编译器，输出 `astra-taskbar-lyrics/AstraLyrics.exe` 和根目录的模组 ZIP。最后一条命令会短暂显示测试歌词，验证后台接管与进程回收，不连接真实播放器。

- `astra-taskbar-lyrics/` 包含模组清单、客户端、主进程入口、歌词时间处理及资源。
- `Program.cs`、`Shell.cs`、`Overlay.cs` 分别处理进程通信、任务栏定位和窗口绘制。
- [Folium 规范](https://github.com/chthollyphile/folia-major/blob/main/mods/README.md) 提供宿主接口说明。

## 许可证

Copyright © 2026 kyrame。源代码和显示程序采用 [GNU Affero General Public License 第 3 版](LICENSE)（AGPL-3.0-only）发布，不提供担保。
