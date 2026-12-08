<#
.SYNOPSIS
    NicoKara Web Studio + Agent Skill 一键部署脚本（Windows PowerShell）

.DESCRIPTION
    在当前仓库根目录自动完成：
    1. 克隆上游 karaoke-studio（含 StrangeUtaGame 子模块）并应用 patches\karaoke-studio.patch
    2. 创建 Web Studio 主环境（repo\.venv）并安装依赖
    3. 构建 shadcn/ui 前端（web_studio\frontend -> web_studio\static_dist）
    4. 创建独立 AI 虚拟环境（ai_venv，支持 NVIDIA CUDA 12.8 或 CPU）
    5. 下载轻量化 UVR MDX-Net 分离模型与日语逐字强制对齐模型
    6. 可选下载 Lin-K Lyrics Windows Release 与 biliup-rs
    7. 安装 nicokara-studio Agent Skill 并写入用户环境变量 KARAOKE_STUDIO_ROOT

.EXAMPLE
    .\install.ps1
    .\install.ps1 -HfMirror "https://hf-mirror.com"
    .\install.ps1 -SkipModels -SkipApp
    .\install.ps1 -CpuOnly
#>

param(
    [switch]$SkipModels,
    [switch]$SkipApp,
    [switch]$SkipBiliup,
    [switch]$SkipFrontend,
    [switch]$SkipSkill,
    [switch]$CpuOnly,
    [string]$HfMirror = "",
    [string]$SkillTarget = ""
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Split-Path -Parent $MyInvocation.MyCommand.Path)).Path
$UpstreamRepo = "https://github.com/karaoke-studio/karaoke-studio.git"
$UpstreamCommit = "d3945c6d5cdf6796e287b62f0c7c0e3a8bb6ed82"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  NicoKara Web Studio + Agent Skill 一键部署向导" -ForegroundColor Cyan
Write-Host "  安装根目录: $Root" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

function Require-Cmd($name, $hint) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        Write-Host "[缺少依赖] 未检测到 $name —— $hint" -ForegroundColor Red
        exit 1
    }
}

Require-Cmd "git"    "请先安装 Git for Windows (https://git-scm.com/)"
Require-Cmd "python" "请先安装 Python 3.11~3.13 (https://www.python.org/) 并勾选 Add to PATH"

if (-not (Get-Command "ffmpeg" -ErrorAction SilentlyContinue)) {
    Write-Host "[提示] 未检测到全局 ffmpeg，视频转码与无损 FLAC 混流需要 ffmpeg。建议运行: winget install Gyan.FFmpeg" -ForegroundColor Yellow
}
if (-not $SkipFrontend -and -not (Get-Command "npm" -ErrorAction SilentlyContinue)) {
    Write-Host "[缺少依赖] 未检测到 npm（Node.js 20+）。请安装 Node.js (https://nodejs.org/) 或传 -SkipFrontend。" -ForegroundColor Red
    exit 1
}

$HasNvidia = $false
if (-not $CpuOnly -and (Get-Command "nvidia-smi" -ErrorAction SilentlyContinue)) {
    try {
        $gpuInfo = (& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>$null)
        if ($LASTEXITCODE -eq 0 -and $gpuInfo) {
            $HasNvidia = $true
            Write-Host "[GPU] 检测到 NVIDIA 显卡: $gpuInfo" -ForegroundColor Green
        }
    } catch {}
}
if (-not $HasNvidia) {
    Write-Host "[GPU] 未检测到 NVIDIA 显卡或指定了 -CpuOnly，将使用 CPU 模式安装 PyTorch。" -ForegroundColor Yellow
}

# Prepare runtime directories
$RepoDir    = Join-Path $Root "repo"
$AppDir     = Join-Path $Root "app"
$BinDir     = Join-Path $Root "bin"
$SongsDir   = Join-Path $Root "songs"
$SingersDir = Join-Path $Root "assets\singers"
$AiVenvDir  = Join-Path $Root "ai_venv"
$ModelsDir  = Join-Path $Root "ai_models"
$SepDir     = Join-Path $ModelsDir "audio_separator"
$AlignDir   = Join-Path $ModelsDir "ai_timing"
$CacheDir   = Join-Path $ModelsDir "cache"

foreach ($d in @($SongsDir, $SingersDir, $SepDir, $AlignDir, $CacheDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}

# 1. Clone upstream karaoke-studio & apply 5-file engine patch
if (-not (Test-Path (Join-Path $RepoDir "krok_helper"))) {
    Write-Host "`n[1/7] 正在克隆上游 karaoke-studio（含子模块）..." -ForegroundColor Cyan
    & git clone --recursive $UpstreamRepo $RepoDir
    if ($LASTEXITCODE -ne 0) { throw "git clone 失败，请检查网络连接或代理设置。" }
    Write-Host "[1/7] 切换至已验证基线提交 $UpstreamCommit ..." -ForegroundColor DarkGray
    & git -C $RepoDir checkout $UpstreamCommit
    & git -C $RepoDir submodule update --init --recursive
} else {
    Write-Host "`n[1/7] 已存在 repo 目录，跳过克隆。" -ForegroundColor Green
}

$PatchFile = Join-Path $Root "patches\karaoke-studio.patch"
if (Test-Path $PatchFile) {
    Write-Host "[1/7] 检查并应用底层引擎补丁 (patches\karaoke-studio.patch)..." -ForegroundColor Cyan
    & git -C $RepoDir apply --reverse --check $PatchFile 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[1/7] 补丁已应用，跳过重复打补丁。" -ForegroundColor Green
    } else {
        & git -C $RepoDir apply --check $PatchFile
        if ($LASTEXITCODE -ne 0) {
            throw "补丁校验失败，请确认 repo 处于基线提交 $UpstreamCommit 或手动合并 patches\karaoke-studio.patch。"
        }
        & git -C $RepoDir apply $PatchFile
        Write-Host "[1/7] 已成功应用 5 项引擎补丁（NVENC HQ / 8-worker / 左侧导唱点 / 角色小圆圈）。" -ForegroundColor Green
    }
}

# 2. Create main repo\.venv
$VenvDir = Join-Path $RepoDir ".venv"
$VenvPy  = Join-Path $VenvDir "Scripts\python.exe"
if (-not (Test-Path $VenvPy)) {
    Write-Host "`n[2/7] 正在创建 Web Studio 主虚拟环境 (repo\.venv)..." -ForegroundColor Cyan
    & python -m venv $VenvDir
}
Write-Host "[2/7] 正在安装主环境 Python 依赖..." -ForegroundColor Cyan
& $VenvPy -m pip install --upgrade pip
$RepoReq = Join-Path $RepoDir "requirements.txt"
if (Test-Path $RepoReq) {
    & $VenvPy -m pip install -r $RepoReq
}
$WebReq = Join-Path $Root "requirements-web.txt"
if (Test-Path $WebReq) {
    & $VenvPy -m pip install -r $WebReq
}

# 3. Build React 19 + shadcn/ui frontend
if (-not $SkipFrontend) {
    $FrontendDir = Join-Path $Root "web_studio\frontend"
    Write-Host "`n[3/7] 正在构建 NicoKara Web Studio 前端 (npm ci && npm run build)..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        if (Test-Path (Join-Path $FrontendDir "package-lock.json")) {
            & npm ci
        } else {
            & npm install
        }
        if ($LASTEXITCODE -ne 0) { throw "前端依赖安装失败" }
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
    } finally {
        Pop-Location
    }
    Write-Host "[3/7] 前端构建完成 -> web_studio\static_dist\" -ForegroundColor Green
} else {
    Write-Host "`n[3/7] 已指定 -SkipFrontend，跳过前端构建。" -ForegroundColor Yellow
}

# 4. Create isolated AI environment (ai_venv)
$AiPy = Join-Path $AiVenvDir "Scripts\python.exe"
if (-not (Test-Path $AiPy)) {
    Write-Host "`n[4/7] 正在创建独立 AI 虚拟环境 (ai_venv)..." -ForegroundColor Cyan
    & python -m venv $AiVenvDir
}
Write-Host "[4/7] 正在安装 AI 分离与对齐依赖 (audio-separator / transformers / librosa / soundfile)..." -ForegroundColor Cyan
& $AiPy -m pip install --upgrade pip
& $AiPy -m pip install audio-separator transformers librosa soundfile huggingface_hub
if ($HasNvidia) {
    Write-Host "[4/7] 正在覆盖安装 CUDA 12.8 PyTorch（防止被 audio-separator 降级为 CPU 版）..." -ForegroundColor Cyan
    & $AiPy -m pip install --no-deps --force-reinstall torch torchaudio torchvision --index-url "https://download.pytorch.org/whl/cu128"
}

# 5. Download lightweight AI models
if (-not $SkipModels) {
    Write-Host "`n[5/7] 正在下载轻量化人声分离模型 (UVR MDX-Net) 与日语逐字对齐模型..." -ForegroundColor Cyan
    if ($HfMirror) {
        $env:HF_ENDPOINT = $HfMirror
        Write-Host "      使用 HuggingFace 镜像: $HfMirror" -ForegroundColor DarkGray
    }
    $dlCode = @"
from pathlib import Path
from huggingface_hub import snapshot_download
from audio_separator.separator import Separator

sep_dir = Path(r"$SepDir")
align_dir = Path(r"$AlignDir") / "NextFire__mms-300m-ForcedAligner-karaoke-ja-Latn"
sep_dir.mkdir(parents=True, exist_ok=True)
align_dir.mkdir(parents=True, exist_ok=True)

for model_name in ("UVR-MDX-NET-Voc_FT.onnx", "UVR_MDXNET_KARA_2.onnx"):
    print(f"Downloading {model_name} ...")
    sep = Separator(model_file_dir=str(sep_dir), output_dir=str(sep_dir))
    sep.load_model(model_filename=model_name)

print("Downloading NextFire/mms-300m-ForcedAligner-karaoke-ja-Latn ...")
snapshot_download(
    repo_id="NextFire/mms-300m-ForcedAligner-karaoke-ja-Latn",
    local_dir=str(align_dir),
)
print("All AI models ready!")
"@
    & $AiPy -c $dlCode
} else {
    Write-Host "`n[5/7] 已指定 -SkipModels，跳过模型下载。" -ForegroundColor Yellow
}

# 6. Optional: download Lin-K Lyrics Windows Release & biliup-rs
if (-not $SkipApp) {
    $LinKExe = Join-Path $AppDir "Lin-K Lyrics\Lin-K Lyrics.exe"
    if (-not (Test-Path $LinKExe)) {
        Write-Host "`n[6/7] 正在获取 Lin-K Lyrics Windows Release（解锁桌面 GUI 与 Skia GPU 渲染器）..." -ForegroundColor Cyan
        try {
            $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/karaoke-studio/karaoke-studio/releases/latest" -Headers @{ "User-Agent" = "NicoKara-Installer" } -TimeoutSec 20
            $asset = $rel.assets | Where-Object { $_.name -match "windows.*\.zip$" } | Select-Object -First 1
            if ($asset) {
                $zipPath = Join-Path $Root $asset.name
                Write-Host "      下载 $($asset.name) ($([math]::Round($asset.size / 1MB, 1)) MB)..." -ForegroundColor DarkGray
                Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zipPath
                New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
                Expand-Archive -Path $zipPath -DestinationPath $AppDir -Force
                Remove-Item $zipPath -Force
                Write-Host "[6/7] Lin-K Lyrics 已解压至 $AppDir" -ForegroundColor Green
            }
        } catch {
            Write-Host "[6/7] 自动下载 Lin-K Lyrics 失败（不影响 Web Studio 使用）: $_" -ForegroundColor Yellow
        }
    } else {
        Write-Host "`n[6/7] 已存在 Lin-K Lyrics，跳过下载。" -ForegroundColor Green
    }
}

if (-not $SkipBiliup) {
    $BiliupExe = Join-Path $BinDir "biliup.exe"
    if (-not (Test-Path $BiliupExe)) {
        Write-Host "[6/7] 正在获取 biliup-rs（用于可选 B站投稿功能）..." -ForegroundColor Cyan
        try {
            New-Item -ItemType Directory -Path $BinDir -Force | Out-Null
            $bRel = Invoke-RestMethod -Uri "https://api.github.com/repos/biliup/biliup/releases/latest" -Headers @{ "User-Agent" = "NicoKara-Installer" } -TimeoutSec 20
            $bAsset = $bRel.assets | Where-Object { $_.name -match "windows.*\.zip$" } | Select-Object -First 1
            if ($bAsset) {
                $bZip = Join-Path $BinDir $bAsset.name
                Invoke-WebRequest -Uri $bAsset.browser_download_url -OutFile $bZip
                Expand-Archive -Path $bZip -DestinationPath $BinDir -Force
                Remove-Item $bZip -Force
                $foundExe = Get-ChildItem $BinDir -Recurse -Filter "biliup.exe" | Select-Object -First 1
                if ($foundExe) { Copy-Item $foundExe.FullName $BiliupExe -Force }
                Write-Host "[6/7] biliup.exe 已就绪。" -ForegroundColor Green
            }
        } catch {
            Write-Host "[6/7] 自动下载 biliup-rs 失败（不影响制片，可稍后手动放入 bin\biliup.exe）: $_" -ForegroundColor Yellow
        }
    }
}

# 7. Install nicokara-studio Agent Skill & set KARAOKE_STUDIO_ROOT
if (-not $SkipSkill) {
    Write-Host "`n[7/7] 正在安装 Agent Skill (nicokara-studio) 并设置环境变量 KARAOKE_STUDIO_ROOT..." -ForegroundColor Cyan
    $SkillSrc = Join-Path $Root "skills\nicokara-studio"
    $SkillDst = if ($SkillTarget) { $SkillTarget } else { Join-Path $env:USERPROFILE ".gemini\config\skills\nicokara-studio" }
    if (Test-Path $SkillSrc) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $SkillDst) -Force | Out-Null
        if (Test-Path $SkillDst) { Remove-Item $SkillDst -Recurse -Force }
        Copy-Item $SkillSrc -Destination $SkillDst -Recurse -Force
        Write-Host "      Skill 已安装到: $SkillDst" -ForegroundColor Green
    }
    [Environment]::SetEnvironmentVariable("KARAOKE_STUDIO_ROOT", $Root, "User")
    $env:KARAOKE_STUDIO_ROOT = $Root
    Write-Host "      已设置用户环境变量 KARAOKE_STUDIO_ROOT = $Root" -ForegroundColor Green
} else {
    Write-Host "`n[7/7] 已指定 -SkipSkill，跳过 Skill 安装。" -ForegroundColor Yellow
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  部署完成！" -ForegroundColor Green
Write-Host "  1. 推荐安装日语圆体字体: Zen Maru Gothic (Google Fonts)" -ForegroundColor Green
Write-Host "  2. 双击根目录下的 start-studio.bat 启动 Web Studio" -ForegroundColor Green
Write-Host "  3. 浏览器访问 http://127.0.0.1:8765" -ForegroundColor Green
Write-Host "  4. 在支持 Skill 的 AI Agent 中说「帮我做《歌名》的ニコカラ」即可触发" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
