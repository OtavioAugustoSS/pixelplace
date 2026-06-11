# PixelPlace — sobe o servidor + túnel Cloudflare e mostra o link público.
# Uso: clique direito > "Executar com PowerShell"
#  ou: powershell -ExecutionPolicy Bypass -File share.ps1
# Ctrl+C encerra o túnel e o servidor.

$port = 4000
Set-Location $PSScriptRoot
$env:PORT = "$port"

Write-Host "Subindo o PixelPlace na porta $port..." -ForegroundColor Cyan
$server = Start-Process node -ArgumentList "server/server.js" -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2

Write-Host "Abrindo o tunel Cloudflare (a URL https aparece abaixo)..." -ForegroundColor Cyan
Write-Host "Compartilhe a URL *.trycloudflare.com com seus amigos. Ctrl+C encerra." -ForegroundColor Yellow
try {
  cloudflared tunnel --url "http://localhost:$port"
} finally {
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
  Write-Host "Servidor encerrado." -ForegroundColor Cyan
}
