# Short Video Clipper's helper on Windows. Chrome starts it through host.bat; it saves YouTube and
# Bilibili videos with yt-dlp and ffmpeg, which the installer puts in the same folder. The messages are
# those of host.pl: info {url} -> formats; save {url, format, ext, name} -> progress ... done |
# error, cancel while saving; reveal {file}.
$ErrorActionPreference = 'Stop'
$Version = 2
$Dir = $PSScriptRoot
# The SVC_ variables are for tests.
$YtDlp = if ($env:SVC_YTDLP) { $env:SVC_YTDLP } else { Join-Path $Dir 'yt-dlp.exe' }
$Ffmpeg = if ($env:SVC_FFMPEG) { $env:SVC_FFMPEG } else { $Dir }
$Downloads = if ($env:SVC_DOWNLOADS) { $env:SVC_DOWNLOADS } else {
  try { (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path } catch { Join-Path $env:USERPROFILE 'Downloads' }
}
$Stamp = Join-Path $Dir 'last-update'
$Base = @('--no-config', '--no-update', '--no-playlist', '--encoding', 'utf-8', '--ffmpeg-location', $Ffmpeg)
$Utf8 = New-Object Text.UTF8Encoding $false
$In = [Console]::OpenStandardInput()
$Out = [Console]::OpenStandardOutput()
$Lasting = 'private video|video unavailable|confirm your age|members|live event|premiere|not a bot|no space left|operation not permitted|permission denied|access is denied|unsupported url|is not a valid url'

function Send-Json([string]$json) {
  $bytes = $Utf8.GetBytes($json)
  $Out.Write([BitConverter]::GetBytes([int32]$bytes.Length), 0, 4)
  $Out.Write($bytes, 0, $bytes.Length)
  $Out.Flush()
}
function Send($fields) { $fields.version = $Version; Send-Json (ConvertTo-Json -InputObject $fields -Compress -Depth 5) }

function Read-Exact([int]$size) {
  $buffer = New-Object byte[] $size
  $got = 0
  while ($got -lt $size) {
    $n = $In.Read($buffer, $got, $size - $got)
    if ($n -le 0) { return $null }
    $got += $n
  }
  return ,$buffer
}
function Read-Body([byte[]]$head) {
  $body = Read-Exact ([BitConverter]::ToInt32($head, 0))
  if ($null -eq $body) { return $null }
  return $Utf8.GetString($body) | ConvertFrom-Json
}

# Windows rebuilds the argument list from one command line.
function Quote([string]$arg) {
  if ($arg -ne '' -and $arg -notmatch '[\s"]') { return $arg }
  return '"' + ($arg -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}
function Start-Tool([string[]]$arguments) {
  $info = New-Object Diagnostics.ProcessStartInfo $YtDlp
  $info.Arguments = ($arguments | ForEach-Object { Quote $_ }) -join ' '
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.StandardOutputEncoding = $Utf8
  $info.StandardErrorEncoding = $Utf8
  $info.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Close()
  return $process
}
# yt-dlp.exe unpacks itself and runs as a child, which runs ffmpeg: stop the whole tree.
function Stop-Tool($process) {
  Start-Process taskkill.exe -ArgumentList "/PID $($process.Id) /T /F" -WindowStyle Hidden -Wait
  $process.WaitForExit()
}

# Hands each output line to $onLine until yt-dlp ends or $limit seconds pass. With $listen, a
# cancel message, or Chrome closing the port, stops it; then the result is $true.
function Watch-Tool($process, [scriptblock]$onLine, [bool]$listen, [int]$limit) {
  $streams = @{out = $process.StandardOutput; err = $process.StandardError}
  $reads = @{out = $streams.out.ReadLineAsync(); err = $streams.err.ReadLineAsync()}
  $head = New-Object byte[] 4
  $listener = if ($listen) { $In.ReadAsync($head, 0, 4) } else { $null }
  $until = if ($limit) { (Get-Date).AddSeconds($limit) } else { [DateTime]::MaxValue }
  while ($reads.Count) {
    if ((Get-Date) -gt $until) { Stop-Tool $process; return $false }
    $waiting = [Threading.Tasks.Task[]](@($reads.Values) + @($listener | Where-Object { $_ }))
    [void][Threading.Tasks.Task]::WaitAny($waiting, 1000)
    foreach ($name in @($reads.Keys)) {
      if (-not $reads[$name].IsCompleted) { continue }
      $line = $reads[$name].Result
      if ($null -eq $line) { $reads.Remove($name); continue }
      & $onLine $line | Out-Null
      $reads[$name] = $streams[$name].ReadLineAsync()
    }
    if ($listener -and $listener.IsCompleted) {
      $message = if ($listener.Result -eq 4) { Read-Body $head } else { $null }
      if (-not $message -or $message.cmd -eq 'cancel') { Stop-Tool $process; return $true }
      $listener = $In.ReadAsync($head, 0, 4)
    }
  }
  $process.WaitForExit()
  return $false
}

function Last-Error($lines) {
  $errors = @($lines | Where-Object { $_ -like 'ERROR:*' })
  if ($errors.Count) { return $errors[-1] }
  $any = @($lines | Where-Object { $_ -match '\S' })
  if ($any.Count) { return $any[-1] }
  return 'yt-dlp stopped'
}

# The yt-dlp the installer put here is updated at most once per $age seconds.
function Test-Due([int]$age) {
  if ($env:SVC_YTDLP -or -not (Test-Path -LiteralPath $YtDlp)) { return $false }
  return -not ((Test-Path -LiteralPath $Stamp) -and ((Get-Date) - (Get-Item -LiteralPath $Stamp).LastWriteTime).TotalSeconds -lt $age)
}
# True if yt-dlp changed.
function Update-Tool([int]$age) {
  if (-not (Test-Due $age)) { return $false }
  Set-Content -LiteralPath $Stamp '' # the time of this attempt
  $script:updated = $false
  Watch-Tool (Start-Tool @('-U')) { param($line) if ($line -like 'Updated yt-dlp to*') { $script:updated = $true } } $false 300 | Out-Null
  return $script:updated
}
# The daily update runs on its own, after this helper has answered.
function Update-Later {
  if (-not (Test-Due 86400)) { return }
  Set-Content -LiteralPath $Stamp ''
  Start-Process -FilePath $YtDlp -ArgumentList '-U' -WindowStyle Hidden
}

# A JSON reply: yt-dlp prints the title and formats as JSON, which go out as they are.
function Get-Info([string]$url) {
  if ($url -notmatch '^https?://') { return @{ok = $false; error = 'bad request'} }
  $script:lines = New-Object Collections.Generic.List[string]
  $process = Start-Tool ($Base + @('--simulate', '-O', '%(.{id,title,duration,live_status})j',
    '-O', '%(formats.:.{format_id,ext,vcodec,acodec,width,height,fps,tbr,filesize,filesize_approx,protocol,audio_channels,language_preference})j', $url))
  Watch-Tool $process { param($line) $script:lines.Add($line) } $false 120 | Out-Null
  $meta = $script:lines | Where-Object { $_.StartsWith('{') } | Select-Object -First 1
  $formats = $script:lines | Where-Object { $_.StartsWith('[') } | Select-Object -First 1
  if ($process.ExitCode -eq 0 -and $meta -and $formats) { return "{`"ok`":true,`"version`":$Version,`"info`":$meta,`"formats`":$formats}" }
  return @{ok = $false; error = (Last-Error $script:lines)}
}

# A file name that is free in the downloads folder, escaped for yt-dlp's template.
function Get-FreeName([string]$name, [string]$ext) {
  $name = ($name -replace '[\\/:*?"<>|\x00-\x1f\x7f]', '-') -replace '^[.\s]+|[.\s]+$', ''
  if ($name.Length -gt 100) { $name = $name.Substring(0, 100) }
  if (-not $name) { $name = 'video' }
  if ($name -match '^(con|prn|aux|nul|com\d|lpt\d)$') { $name = '_' + $name }
  $candidate = $name
  for ($n = 1; Test-Path -LiteralPath (Join-Path $Downloads "$candidate.$ext"); $n++) { $candidate = "$name ($n)" }
  return $candidate -replace '%', '%%'
}

# One attempt: yt-dlp downloads into a temporary folder and moves the finished file to Downloads.
function Save-Once($request) {
  $ext = if ($request.ext -match '^(mp4|m4a|webm)$') { $request.ext } else { 'mp4' }
  $temp = Join-Path ([IO.Path]::GetTempPath()) ('svc-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory $temp | Out-Null
  $script:file = ''
  $script:sent = [DateTime]::MinValue
  $script:lines = New-Object Collections.Generic.List[string]
  $process = Start-Tool ($Base + @('--newline', '--no-mtime', '--progress', '--no-simulate', '-f', $request.format,
    '--merge-output-format', 'mp4', '-P', "home:$Downloads", '-P', "temp:$temp", '-o', ((Get-FreeName $request.name $ext) + '.%(ext)s'),
    '--progress-template', 'download:SVC %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s',
    '--print', 'after_move:SVCFILE %(filepath)s', $request.url))
  $cancelled = Watch-Tool $process {
    param($line)
    if ($line -match '^SVC (\S+) (\d+) (\S+)') {
      # Taken before the next -match, which replaces $Matches.
      $format, $done, $total = $Matches[1], [int64]$Matches[2], $Matches[3]
      $total = if ($total -match '^\d+$') { [int64]$total } else { 0 }
      if (((Get-Date) - $script:sent).TotalSeconds -lt 0.3 -and $done -lt $total) { return }
      $script:sent = Get-Date
      Send @{type = 'progress'; format = $format; downloaded = $done; total = $total}
    } elseif ($line -match '^SVCFILE (.+)') {
      $script:file = $Matches[1]
    } else {
      $script:lines.Add($line)
    }
  } $true 0
  Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
  if ($cancelled) { return @{type = 'error'; code = 'cancelled'; error = ''} }
  if ($process.ExitCode -eq 0 -and $script:file) { return @{type = 'done'; file = $script:file} }
  return @{type = 'error'; error = (Last-Error $script:lines)}
}

function Save($request) {
  if ($request.url -notmatch '^https?://' -or $request.format -notmatch '^\w[\w.+\-/\[\]<=>^*:,]*$') { return @{type = 'error'; error = 'bad request'} }
  $result = Save-Once $request
  if ($result.type -eq 'error' -and -not $result.code -and $result.error -notmatch $Lasting -and (Test-Due 600)) {
    Send @{type = 'stage'; stage = 'update'}
    if (Update-Tool 600) { $result = Save-Once $request }
  }
  return $result
}

function Show-File([string]$file) {
  if (-not $file -or -not (Test-Path -LiteralPath $file)) { return @{ok = $false; error = 'file not found'} }
  if (-not $env:SVC_NO_REVEAL) { Start-Process explorer.exe -ArgumentList "/select,`"$file`"" }
  return @{ok = $true}
}

$head = Read-Exact 4
if ($null -eq $head) { exit 0 }
$request = Read-Body $head
switch ($request.cmd) {
  'info' {
    $result = Get-Info $request.url
    if ($result -is [hashtable] -and $result.error -notmatch $Lasting -and (Update-Tool 600)) { $result = Get-Info $request.url }
    if ($result -is [hashtable]) { Send $result } else { Send-Json $result; Update-Later }
  }
  'save' { Send (Save $request) }
  'reveal' { Send (Show-File $request.file) }
  default { Send @{ok = $false; error = "unknown command: $($request.cmd)"} }
}
