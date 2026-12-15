# 弹珠风暴 —— 一键推送到 GitHub（在 PowerShell 中运行）
#
# 前置：先在 https://github.com/new 创建一个【空仓库】
#   仓库名填 marble-storm，不要勾选 README / .gitignore / License
#   创建后复制仓库地址（形如 https://github.com/你的用户名/marble-storm.git）
#
# 用法：在本文件所在目录打开 PowerShell，运行：
#   .\deploy-to-github.ps1 "https://github.com/你的用户名/marble-storm.git"
#
# 推送后：进入仓库 Settings → Pages → Source 选 "GitHub Actions"。
# 仓库内已内置 .github/workflows/deploy.yml，推送后会自动发布 Pages。

param(
    [Parameter(Mandatory = $true)]
    [string]$RepoUrl
)

$ErrorActionPreference = "Stop"

Write-Host "==> 初始化 Git 仓库"
if (-not (Test-Path ".git")) { git init }

Write-Host "==> 配置提交身份"
git config user.name "zzh"
git config user.email "zouzhenghao2011@qq.com"

Write-Host "==> 添加全部文件"
git add -A

Write-Host "==> 创建提交"
git commit -m "feat: 弹珠风暴 Marble Storm 完整游戏实现"

Write-Host "==> 设置远程并被推送到 main 分支"
$existing = git remote get-url origin 2>$null
if ($existing) { git remote set-url origin $RepoUrl } else { git remote add origin $RepoUrl }
git branch -M main
git push -u origin main --force

Write-Host ""
Write-Host "推送完成！" -ForegroundColor Green
Write-Host "接下来：打开 GitHub 仓库 → Settings → Pages → Source 选择 GitHub Actions" -ForegroundColor Yellow
Write-Host "等待约 1 分钟，即可通过 https://你的用户名.github.io/marble-storm/ 在线游玩" -ForegroundColor Yellow
