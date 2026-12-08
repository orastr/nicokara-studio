# NicoKara Studio (Web Studio + AI Agent Skill)

面向日系 **NicoKara（ニコカラ / 卡拉 OK 字幕视频）** 制作的一站式本地工作台与 AI Agent Skill。  
基于开源项目 [karaoke-studio](https://github.com/karaoke-studio/karaoke-studio)（Lin-K Lyrics + StrangeUtaGame）构建，提供 **React 19 + shadcn/ui Web Studio**、**YouTube 官方 `srv3` 彩色/注音字幕自动解析**、**多人分唱实时标注与角色小圆圈一键裁圆**、**波形级逐字轴质检脚本**、**8 Worker 多进程 + NVENC HQ 无损 FLAC 封装**，以及可选的 **B 站扫码投稿**能力。

---

## 核心特性

- **高速导入与官方 `srv3` 字幕自动解析**：
  - `yt-dlp` 自动启用 `--http-chunk-size 2M` 规避 DASH 限速，并拉取官方日语 `ja.srv3` 字幕。
  - 若存在官方彩色/注音 `srv3` 字幕，自动提取 0ms 偏移 LRC、用官方注音覆盖 WinRT 误读汉字，并按字幕主色自动预填多人分唱与匹配全局角色素材库。
- **3 轨无损人声分离 + 日语逐字强制对齐**：
  - 默认 `fast_mdx`（`UVR-MDX-NET-Voc_FT` + `UVR_MDXNET_KARA_2`，4GB 显存友好）一键分离 `vocals`、`lead_vocal`、`instrumental`（纯伴奏）与 `harmony_inst`（含和声伴奏）48kHz FLAC。
  - 集成 `NextFire/mms-300m-ForcedAligner-karaoke-ja-Latn` 逐字对齐，并在对齐后自动修复拗音小假名坍缩（`YOON_COLLAPSE`）、清理 `^pause^` 残留注音与 ASCII 数字/英文临时注音。
- **多人分唱 Web Studio（`http://127.0.0.1:8765`）**：
  - 16:9 实时 60fps Canvas 舞台，支持 MV 画面与纯人声（Vocals）音轨锁步试听、音量调节与成品视频内嵌预览。
  - `1~9` 快捷键单人标注、`Shift+数字` 多人合唱渐变配色、`Space` 播停、`↑/↓` 切句、弹窗句内拆句。
  - **角色小圆圈 + 拖图一键裁圆**：将任意角色立绘/截图直接拖到角色标签上即可 4× 超采样双环裁圆、自动存入全局素材库（`assets/singers/`），连续同角色自动去重，长间奏（≥4 秒）后重新提示。
- **广播级 1080p60 Hi-Res FLAC 交付**：
  - 默认 `Zen Maru Gothic` 圆体 + 左侧 `34px` 从左向右递减导唱圆点（不遮挡振假名）+ 左上角常驻曲目/歌手/词曲编信息。
  - 补丁优化 Windows 多进程至 8 Worker 并发与 NVENC HQ VBR（8M 限速），输出 1080p60 H.264/HEVC + 48kHz 24-bit 无损 FLAC MKV（`on vocal` / `off vocal` / `off vocal 含和声`）以及 `.sug` / `.yurika` / `.lrc` / `.ass` / `.srt`。
- **完整 AI Agent Skill（`skills/nicokara-studio/`）**：
  - 包含 8 阶段标准制片 SOP、避坑排查手册以及独立波形审计脚本 `audit_sug_timing.py`、`fix_yoon_collapse.py`。

---

## 目录结构

```text
nicokara-studio/
├── install.ps1                    # Windows PowerShell 一键部署脚本
├── start-studio.bat               # 本地 Web Studio 启动器
├── requirements-web.txt           # Web Studio 额外 Python 依赖
├── patches/
│   ├── karaoke-studio.patch       # 对上游 karaoke-studio 的 5 项引擎补丁
│   └── UPSTREAM_COMMIT.txt        # 上游仓库地址与基线提交记录
├── skills/
│   └── nicokara-studio/           # 可直接安装到 AI Agent 的完整 Skill
│       ├── SKILL.md
│       ├── references/
│       └── scripts/               # audit_sug_timing.py / fix_yoon_collapse.py
├── web_studio/
│   ├── server.py                  # FastAPI 后端
│   ├── engine_bridge.py           # Qt 预览、封面合成、双环裁圆与全局角色库、SUG/Yurika 桥接
│   ├── srv3_parser.py             # YouTube 官方 srv3 字幕解析器
│   ├── task_runner.py             # AI 分离对齐、多格式导出与投稿子进程
│   ├── bilibili_publisher.py      # B站 TV 扫码登录、草稿生成与 biliup-rs 调用
│   └── frontend/                  # React 19 + Vite + TypeScript + Tailwind v4 + shadcn/ui
├── assets/singers/                # 全局可复用角色头像库（运行时自动生成，默认空）
└── songs/                         # 歌曲工程工作目录（默认空，不纳入 Git）
```

---

## 系统要求

- **操作系统**：Windows 10 / 11（WinRT 日语注音与预编译渲染器依赖 Windows 环境）
- **基础软件**：
  - [Git for Windows](https://git-scm.com/)
  - [Python 3.11 – 3.13](https://www.python.org/)
  - [Node.js 20+](https://nodejs.org/)（用于构建前端及 `yt-dlp` JS runtime）
  - [FFmpeg](https://www.gyan.dev/ffmpeg/builds/)（建议 `winget install Gyan.FFmpeg`）
- **硬件建议**：NVIDIA GPU（4GB 显存即可运行 `fast_mdx` + CUDA 对齐 + NVENC 硬编；无独显也可加 `-CpuOnly` 参数运行）
- **推荐字体**：建议安装 [Zen Maru Gothic](https://fonts.google.com/specimen/Zen+Maru+Gothic)（Bold / Black）以获得最佳圆体字幕效果。

---

## 快速开始

### 1. 克隆并一键部署

```powershell
git clone https://github.com/orastr/nicokara-studio.git
cd nicokara-studio
.\install.ps1
```

可选参数：
- 国内网络可加速 HuggingFace 模型下载：`.\install.ps1 -HfMirror "https://hf-mirror.com"`
- 无 NVIDIA 独显：`.\install.ps1 -CpuOnly`
- 跳过 AI 模型或桌面端下载（仅装 Web 标注端）：`.\install.ps1 -SkipModels -SkipApp`
- 指定 Skill 安装路径：`.\install.ps1 -SkillTarget "$env:USERPROFILE\.claude\skills\nicokara-studio"`

### 2. 启动 NicoKara Web Studio

双击根目录下的 **`start-studio.bat`**，或在 PowerShell 运行：

```powershell
& ".\repo\.venv\Scripts\python.exe" ".\web_studio\server.py"
```

浏览器访问 `http://127.0.0.1:8765`。

### 3. 在 AI Agent 中使用 Skill

`install.ps1` 会默认把 `skills\nicokara-studio` 复制到 `%USERPROFILE%\.gemini\config\skills\nicokara-studio` 并设置用户环境变量 `KARAOKE_STUDIO_ROOT`。  
你也可以手动将 `skills/nicokara-studio` 目录复制到任何兼容 Agent Skills 规范的工具目录中，直接向 Agent 发送：
- 「帮我做一下《歌名》的ニコカラ」
- 「把《歌名》做成多人分唱的ニコカラ」
- 「打开 NicoKara Web Studio」

---

## 对上游 `karaoke-studio` 的引擎补丁说明

`patches/karaoke-studio.patch`（基于上游提交 `d3945c6`）包含 5 个文件的增强，由 `install.ps1` 自动应用：

1. `encoder_select.py`：优化 NVENC HQ VBR 码率参数（`p6 / hq / multipass qres / lookahead 32 / AQ / maxrate 8M`）并兼容 `h265` 别名。
2. `parallel_schedule.py`：优化 ≥12 GiB Windows 主机的 Standby 内存判定与 chunk 尺寸，释放 8 Worker 多进程渲染并发。
3. `painter.py`：支持在歌词首字/分段下方绘制角色小圆圈头像，自动合并连续同角色提示并扩展安全垂直渲染边界。
4. `renderer.py`：在 Windows `spawn` 多进程中透传角色头像配置至各子进程。
5. `signal.py`：左侧导唱圆点按从左向右顺序依次递减。

---

## 开源协议与免责声明

- 本项目遵循 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源协议，与上游 [karaoke-studio](https://github.com/karaoke-studio/karaoke-studio) 保持一致。
- 本仓库**不包含**任何受版权保护的音视频、歌词、角色立绘素材或第三方账号登录凭据；`bilibili_cookies.json`、`songs/`、`assets/singers/` 均已在 `.gitignore` 中排除。
- 请在遵守相关版权法律法规及平台条款的前提下使用本工具。
