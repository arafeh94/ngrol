# Installs the tunnel command for this user: irm https://frp.ngrol.de/install.ps1 | iex
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
  $b = 'https://frp.ngrol.de/dl'; $d = Join-Path $env:LOCALAPPDATA 'ngrol'
  New-Item -ItemType Directory -Force $d | Out-Null
  $sums = @{}
  (Invoke-RestMethod "$b/SHA256SUMS.txt") -split "`n" | ForEach-Object { if ($_ -match '^(\w{64})  (\S+)') { $sums[$Matches[2]] = $Matches[1] } }
  $files = @(@('frpc-windows-amd64.exe', 'frpc.exe'), @('ca.crt', 'ca.crt'), @('tunnel.ps1', 'tunnel.ps1'), @('tunnel.cmd', 'tunnel.cmd'))
  foreach ($f in $files) {
    $t = Join-Path $d ($f[1] + '.new')
    Invoke-WebRequest -UseBasicParsing "$b/$($f[0])" -OutFile $t
    if ((Get-FileHash $t -Algorithm SHA256).Hash -ne $sums[$f[0]]) { Remove-Item $t; throw "The download of $($f[0]) is damaged. Try again." }
    Move-Item -Force $t (Join-Path $d $f[1])
  }
  $p = [string][Environment]::GetEnvironmentVariable('Path', 'User')
  if (($p -split ';') -notcontains $d) { [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ";$d").TrimStart(';'), 'User') }
  if (($env:Path -split ';') -notcontains $d) { $env:Path += ";$d" }
  'Installed. Next: tunnel login <your token>'
}
