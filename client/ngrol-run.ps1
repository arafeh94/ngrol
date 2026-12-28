# ngrol: a public address for a program on this computer.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$HomeUrl = 'https://frpc.ngrol.de'
$Dir = if ($env:NGROL_DIR) { $env:NGROL_DIR } else { Join-Path $env:LOCALAPPDATA 'ngrol' }

$Here = $PSScriptRoot   # the programs are beside this file; the token and the settings are in $Dir

function Stop-With($t) { [Console]::Error.WriteLine($t); exit 1 }
function Show-Usage {
  'ngrol login <token>           sign in on this computer (once)'
  'ngrol 3000                    public https address for localhost:3000'
  'ngrol tcp 22                  public TCP address for port 22'
  'ngrol logout                  forget the token on this computer'
  ''
  '  --password                  ask visitors for a password (web only)'
  '  --allow-servers             also let in servers, such as webhooks; most bots are servers (web only)'
  '  --name <name>               another name, if your account allows it (web only)'
  '  --host <host>               the host name your program expects, such as localhost:3000 (web only)'
}
function Stop-Tunnel { Get-CimInstance Win32_Process -Filter "ParentProcessId = $PID AND Name = 'frpc.exe'" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force } }
# The token is kept encrypted for this Windows user.
function Read-Token {
  if (-not (Test-Path "$Dir\token")) { Stop-With 'Sign in first: ngrol login <token>' }
  $s = (Get-Content -Raw "$Dir\token").Trim() | ConvertTo-SecureString
  (New-Object Net.NetworkCredential('', $s)).Password
}
function Get-Account($token) {
  try { Invoke-RestMethod -Method Post -Uri "$HomeUrl/cli/login" -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 20 }
  catch {
    $e = $null
    try { $e = ($_.ErrorDetails.Message | ConvertFrom-Json).error } catch {}
    if (-not $e -and $_.Exception.Response) { try { $e = ((New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() | ConvertFrom-Json).error } catch {} }
    if ($e) { Stop-With $e } else { Stop-With "Can't reach $HomeUrl." }
  }
}

$a = @($args)
if ($a.Count -eq 1 -and $a[0] -eq '--ask') {   # opened from the Start menu or My Apps: ask instead of explaining
  if (-not (Test-Path "$Dir\token")) {
    "Your token is on $HomeUrl"
    $t = (Read-Host 'Token').Trim() -replace '^ngrol login\s+'
    if (-not $t) { exit 1 }
    & "$Here\ngrol-run.ps1" login $t; if ($LASTEXITCODE) { exit 1 }
  }
  $a = @((Read-Host 'Port of your program, such as 3000').Trim() -split '\s+' | Where-Object { $_ })
  if (-not $a.Count) { exit 1 }
}
if (-not $a.Count) { Show-Usage; exit 0 }
New-Item -ItemType Directory -Force $Dir | Out-Null
switch ($a[0]) {
  'login' {
    if ($a.Count -ne 2 -or $a[1] -notmatch '^[\w-]+$') { Stop-With 'Use: ngrol login <token>' }
    $me = Get-Account $a[1]
    ConvertTo-SecureString $a[1] -AsPlainText -Force | ConvertFrom-SecureString | Set-Content "$Dir\token"
    if (-not (Test-Path "$Dir\machine")) { [guid]::NewGuid().ToString('N') | Set-Content "$Dir\machine" }
    "Signed in as $($me.name)."; exit 0
  }
  'logout' { Remove-Item "$Dir\token" -ErrorAction SilentlyContinue; 'Signed out.'; exit 0 }
  { $_ -in 'help', '-h', '--help' } { Show-Usage; exit 0 }
}

$kind = 'http'
if ($a[0] -in 'tcp', 'http') { $kind = [string]$a[0]; $a = @($a | Select-Object -Skip 1) }
if (-not $a.Count -or $a[0] -notmatch '^\d{1,5}$' -or [int]$a[0] -lt 1 -or [int]$a[0] -gt 65535) { Show-Usage; exit 1 }
$local = [int]$a[0]; $name = ''; $expects = ''; $servers = $false; $env:NGROL_PASSWORD = ''
for ($i = 1; $i -lt $a.Count; $i++) {
  switch ($a[$i]) {
    '--name' { $i++; $name = [string]$a[$i]; if ($name -cnotmatch '^[a-z0-9-]+$') { Stop-With 'A name uses small letters, digits and dashes.' } }
    '--host' { $i++; $expects = [string]$a[$i]; if ($expects -notmatch '^[A-Za-z0-9.:-]+$') { Stop-With 'That host is not valid.' } }
    '--allow-servers' { $servers = $true }
    '--password' {
      $env:NGROL_PASSWORD = (New-Object Net.NetworkCredential('', (Read-Host 'Password for visitors' -AsSecureString))).Password
      if (-not $env:NGROL_PASSWORD) { Stop-With 'The password is empty.' }
      if ($env:NGROL_PASSWORD -match '["\\]') { Stop-With 'The password can''t contain " or \.' }
    }
    default { Stop-With "Unknown option: $_" }
  }
}
if ($kind -eq 'tcp' -and ($name -or $expects -or $servers -or $env:NGROL_PASSWORD)) { Stop-With 'Those options are for web addresses only.' }

$env:NGROL_TOKEN = Read-Token
$me = Get-Account $env:NGROL_TOKEN
$web = if ($name) { $name } else { $me.name }
$zone = $me.url.Substring($me.url.IndexOf('.') + 1)
$address = if ($kind -eq 'http') { "https://$web.$zone" } else { $me.tcp }
$lines = @(
  "user = `"$($me.name)`""
  "serverAddr = `"$($me.server)`""
  "serverPort = $($me.port)"
  'loginFailExit = true'
  'log.disablePrintColor = true'
  "transport.tls.serverName = `"$($me.server)`""
  "transport.tls.trustedCaFile = `"$("$Here\ca.crt" -replace '\\', '/')`""
  'metadatas.token = "{{ .Envs.NGROL_TOKEN }}"'
  "metadatas.machine = `"$((Get-Content "$Dir\machine").Trim())`""
  '[[proxies]]'
  "name = `"$kind-$(if ($kind -eq 'http') { $web } else { $local })`""
  "type = `"$kind`""
  'localIP = "localhost"'   # some programs answer only on ::1, others only on 127.0.0.1
  "localPort = $local"
)
if ($kind -eq 'http') { $lines += "subdomain = `"$web`""; $lines += "hostHeaderRewrite = `"$expects`"" } else { $lines += 'remotePort = 0' }
if ($servers) { $lines += 'metadatas.servers = "yes"' }
if ($env:NGROL_PASSWORD) { $lines += 'metadatas.password = "{{ .Envs.NGROL_PASSWORD }}"' }
# settings files left behind by a window that was closed the hard way
Get-ChildItem $Dir -Filter 'run-*.toml' | Where-Object { $_.BaseName -match '^run-(\d+)$' -and -not (Get-Process -Id $Matches[1] -ErrorAction SilentlyContinue) } | Remove-Item -ErrorAction SilentlyContinue
$file = Join-Path $Dir "run-$PID.toml"
[IO.File]::WriteAllText($file, ($lines -join "`n"))
$failed = $false; $shown = $false
try {
  & "$Here\frpc.exe" -c $file | ForEach-Object {
    $line = "$_"
    if ($failed) { return }
    if ($line -match 'ngrol: (.+)$') { [Console]::Error.WriteLine(($Matches[1] -replace '\.?\. With loginFailExit.*', '.')); $failed = $true; Stop-Tunnel }
    elseif ($line -like '*start proxy success*') { if ($shown) { 'Connected again.' } else { $shown = $true; "$address  ->  localhost:$local"; 'Press Ctrl+C to stop.' } }
    elseif ($line -match 'start error: (.+)$') {
      [Console]::Error.WriteLine(($Matches[1] -replace '^new proxy \[[^\]]*\] error: ')); $failed = $true; Stop-Tunnel
    }
    elseif ($line -match 'server failed: (.+)$') { [Console]::Error.WriteLine(($Matches[1] -replace '^register control error: ' -replace '\.?\. With loginFailExit.*', '.')); $failed = $true }
    elseif ($line -like '*connect to local service*') { [Console]::Error.WriteLine("Nothing answers on localhost:$local.") }
    elseif ($line -like '*connect to server error*' -or $line -like '*pool is full*') { }   # the second: frp had more spare connections than it needs
    elseif ($line -match '\[[WE]\]\s*(?:\[[^\]]*\]\s*)*(.+)$') { [Console]::Error.WriteLine($Matches[1]) }
  }
} finally { Remove-Item $file -ErrorAction SilentlyContinue }
if ($failed) { exit 1 }
