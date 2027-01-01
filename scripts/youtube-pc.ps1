# Lets Co-Bench on your server read YouTube transcripts through this PC.
#
# It keeps one SSH line to your server open while you are signed in to Windows. Through that line the server can reach
# www.youtube.com and nothing else: not this PC, and not your home network.
#
# Run it again to change the server. Run it with -Remove to take everything away.
param([string]$Server, [int]$SshPort = 22, [switch]$Remove)
$ErrorActionPreference = 'Stop'

$port = 47470 # Matches PORT in server/let-pc-in.ts.
$folder = Join-Path $env:LOCALAPPDATA 'Co-Bench'
$key = Join-Path $folder 'youtube_key'
$loop = Join-Path $folder 'youtube-line.ps1'
$startup = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$name = 'Co-Bench YouTube'

function Stop-Line {
  # Only what runs from this folder, so no other SSH connection is touched.
  Get-CimInstance Win32_Process |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($folder) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

if ($Remove) {
  Stop-Line
  Remove-ItemProperty $startup $name -ErrorAction SilentlyContinue
  foreach ($file in $key, "$key.pub", $loop) { Remove-Item $file -ErrorAction SilentlyContinue }
  Write-Host 'Removed from this PC.'
  Write-Host 'On your server, delete the line that ends with co-bench-youtube in ~/.ssh/authorized_keys, and CO_BENCH_PC_PORT in .env.'
  return
}

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  throw 'SSH is missing. Add "OpenSSH Client" under Optional features in the Windows settings, then run this again.'
}
while ($Server -notmatch '^[\w.-]+@[\w.:-]+$') {
  $Server = Read-Host 'How do you sign in to your server? For example you@bench.example.com'
}

New-Item -ItemType Directory -Force $folder | Out-Null
if (-not (Test-Path $key)) {
  # Its own key, without a passphrase, because nobody is there to type one.
  Start-Process ssh-keygen -ArgumentList "-q -t ed25519 -N `"`" -C co-bench-youtube -f `"$key`"" -NoNewWindow -Wait
  if (-not (Test-Path "$key.pub")) { throw 'The key could not be made.' }
}

$public = ((Get-Content "$key.pub" -Raw).Trim() -split '\s+')[0..1] -join ' '
$command = "bun run let-pc-in $public"
Set-Clipboard $command
Write-Host ''
Write-Host "1. Sign in to your server as $(($Server -split '@')[0]) and open the folder of Co-Bench."
Write-Host '2. Run this there. It is on your clipboard already:'
Write-Host ''
Write-Host "   $command" -ForegroundColor Cyan
Write-Host ''
Read-Host '3. Then press Enter here' | Out-Null

$options = @(
  '-n', '-T', '-p', "$SshPort", '-i', $key,
  '-R', "127.0.0.1:$port",
  '-o', 'PermitRemoteOpen=www.youtube.com:443',
  '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3',
  $Server
)

Stop-Line
Write-Host 'Trying the connection...'
$out = Join-Path $folder 'try-out.txt'
$err = Join-Path $folder 'try-err.txt'
$works = $false
# A line from before can still hold the port. The first try ends it, and the second gets the port.
foreach ($try in 1, 2) {
  $quoted = $options | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }
  $ssh = Start-Process ssh -ArgumentList $quoted -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  foreach ($second in 1..25) {
    Start-Sleep 1
    $works = [bool](Select-String -Path $out -Pattern '^open' -Quiet)
    if ($works -or $ssh.HasExited) { break }
  }
  if (-not $ssh.HasExited) { Stop-Process -Id $ssh.Id -Force; $ssh.WaitForExit() }
  if ($works) { break }
  Start-Sleep 2
}
$problem = (Get-Content $err -Raw) -replace '\s+$', ''
Remove-Item $out, $err -ErrorAction SilentlyContinue
if (-not $works -or $problem -match 'forwarding failed') {
  Write-Host 'It did not connect, so nothing starts with Windows yet.' -ForegroundColor Red
  Write-Host $problem
  Write-Host 'Check the address and step 2, then run this again.'
  exit 1
}

$list = ($options | ForEach-Object { "'" + ($_ -replace "'", "''") + "'" }) -join ', '
@"
# Keeps the line for Co-Bench open. Made by youtube-pc.ps1, which also removes it.
`$one = New-Object Threading.Mutex `$false, 'Local\CoBenchYouTube'
try { if (-not `$one.WaitOne(0)) { exit } } catch [Threading.AbandonedMutexException] { }
`$options = $list
`$wait = 15
while (`$true) {
  `$from = Get-Date
  & ssh @options 2>`$null | Out-Null
  # Too many calls in a row can get this PC blocked by the server.
  `$wait = if (((Get-Date) - `$from).TotalMinutes -ge 2) { 15 } else { [Math]::Min(`$wait * 2, 300) }
  Start-Sleep `$wait
}
"@ | Set-Content $loop -Encoding UTF8

# conhost --headless keeps a window from opening at every start.
$arguments = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$loop`""
Set-ItemProperty $startup $name "conhost.exe $arguments"
Start-Process conhost.exe -ArgumentList $arguments
Write-Host 'It works. From now on this PC connects by itself when you sign in to Windows.' -ForegroundColor Green
Write-Host 'Start Co-Bench again on your server. Videos that wait get their transcript one after another.'
