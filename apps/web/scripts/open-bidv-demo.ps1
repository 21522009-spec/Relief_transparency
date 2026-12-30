param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$local = 'http://127.0.0.1:8786/'
function Read-Demo {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri $local
    return $r.StatusCode -eq 200 -and $r.Content.Contains('NT547 | Demo BIDV')
  } catch { return $false }
}
if (!(Read-Demo)) {
  $listen = Get-NetTCPConnection -State Listen -LocalPort 8786 -ErrorAction SilentlyContinue
  if ($listen) { throw 'Cong 8786 dang duoc su dung nhung khong truy cap duoc demo. Khong chuyen tien.' }
  $key = @((Join-Path $HOME 'Downloads/relief-test-vm_key.pem'),(Join-Path $env:TEMP 'relief-test-vm_key.pem')) |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (!$key) { throw 'Khong tim thay khoa SSH Azure. Khong chuyen tien.' }
  $args = @('-N','-T','-i',('"' + $key + '"'),'-o','BatchMode=yes','-o','ConnectTimeout=8',
    '-o','ExitOnForwardFailure=yes','-o','StrictHostKeyChecking=yes','-o','HostKeyAlias=20.24.192.90',
    '-L','127.0.0.1:8786:127.0.0.1:8786','azureuser@100.91.244.26')
  $tunnel = Start-Process -FilePath ssh.exe -ArgumentList $args -PassThru -WindowStyle Hidden
  $up = $false
  for ($i=0; $i -lt 14; $i++) {
    if ($tunnel.HasExited) { break }
    if (Read-Demo) { $up = $true; break }
    Start-Sleep -Milliseconds 300
  }
  if (!$up) {
    if (!$tunnel.HasExited) { Stop-Process -Id $tunnel.Id }
    throw 'Khong mo duoc trang demo. Kiem tra Tailscale hoac nhan Eva. Khong chuyen tien.'
  }
}
if ($CheckOnly) { Write-Output 'Private demo is reachable.' } else { Start-Process $local }
