# スマホで開くための QR ページを、PC のブラウザで開く。
# 使い方(プロジェクトのフォルダで): powershell -ExecutionPolicy Bypass -File tools\show-qr.ps1
# サーバー(python -m http.server 8123)が動いていなければ、新しい窓で起動する。
param([int]$Port = 8123)

$root = Split-Path -Parent $PSScriptRoot

# 既定のゲートウェイがあるアダプターの IPv4(= Wi-Fi や有線の LAN のアドレス)
$ip = Get-NetIPConfiguration |
  Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
  ForEach-Object { $_.IPv4Address.IPAddress } |
  Select-Object -First 1
if (-not $ip) {
  Write-Host 'LAN の IP が見つかりませんでした。ipconfig の「IPv4 アドレス」を QR ページに手で入れてください。'
  $ip = 'localhost'
}

$listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Write-Host "サーバーを起動します(ポート $Port)"
  Start-Process -FilePath python -ArgumentList '-m', 'http.server', "$Port" -WorkingDirectory $root
  Start-Sleep -Seconds 1
}

$url = "http://${ip}:${Port}/tools/qr.html"
Write-Host "QR ページ: $url"
Write-Host "スマホで開くアドレス: http://${ip}:${Port}/?mute=1"
Start-Process $url
