# Installs the ngroq command for this user: irm https://frpc.ngroq.de/install.ps1 | iex
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
  $b = 'https://frpc.ngroq.de/dl'; $d = Join-Path $env:LOCALAPPDATA 'ngrol'
  New-Item -ItemType Directory -Force $d | Out-Null
  $sums = @{}
  (Invoke-RestMethod "$b/SHA256SUMS.txt") -split "`n" | ForEach-Object { if ($_ -match '^(\w{64})  (\S+)') { $sums[$Matches[2]] = $Matches[1] } }
  $files = @(@('frpc-windows-amd64.exe', 'frpc.exe'), @('ca.crt', 'ca.crt'), @('ngrol-run.ps1', 'ngrol-run.ps1'), @('ngroq.cmd', 'ngroq.cmd'))
  foreach ($f in $files) {
    $t = Join-Path $d ($f[1] + '.new')
    Invoke-WebRequest -UseBasicParsing "$b/$($f[0])" -OutFile $t
    if ((Get-FileHash $t -Algorithm SHA256).Hash -ne $sums[$f[0]]) { Remove-Item $t; throw "The download of $($f[0]) is damaged. Try again." }
    $to = Join-Path $d $f[1]   # a running tunnel keeps its file; Windows lets us move that one aside
    if (Test-Path $to) { Move-Item $to "$to.$([guid]::NewGuid().ToString('N')).old" }
    Move-Item $t $to
  }
  Get-ChildItem $d -Filter '*.old' | Remove-Item -Force -ErrorAction SilentlyContinue
  # Older names. No ngrol.ps1: PowerShell would start it instead of the command, and most PCs don't allow scripts.
  Remove-Item "$d\tunnel.cmd", "$d\tunnel.ps1", "$d\ngrol.ps1", "$d\ngrol.cmd" -ErrorAction SilentlyContinue
  $p = [string][Environment]::GetEnvironmentVariable('Path', 'User')
  if (($p -split ';') -notcontains $d) { [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ";$d").TrimStart(';'), 'User') }
  if (($env:Path -split ';') -notcontains $d) { $env:Path += ";$d" }
  'Installed. Next: ngroq login <your token>'
}
