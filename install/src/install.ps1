<#
.SYNOPSIS
  JamRelay installer for Windows (release @@VERSION@@).
.DESCRIPTION
  Without parameters: installs JamRelay, or updates, repairs or just checks what is there.

  This first stage only finds Node.js or downloads a private copy whose SHA-256 is written
  below. The second stage, embedded in this file, verifies the signed release and installs it.
  Source, documentation and how to verify this file: https://github.com/makkiattooo/JamRelay
.PARAMETER Mode
  auto (default), docker, native, cli-only, repair or offline.
.PARAMETER Channel
  stable (default), beta or nightly.
.PARAMETER Version
  Install this release instead of the newest one.
.PARAMETER ShowVersion
  Show the version of this installer.
.PARAMETER InstallDir
  Program directory. Default: %LOCALAPPDATA%\Programs\JamRelay
.PARAMETER Port
  Server port. Default: 5267
.PARAMETER Offline
  Use signed release files from this directory instead of GitHub.
.PARAMETER Update
  Update an existing installation.
.PARAMETER Rollback
  Return to the release before the last update. -RestoreData also restores its data.
.PARAMETER Repair
  Put program files back. Data and settings are kept.
.PARAMETER Uninstall
  Remove JamRelay and keep the data. -Purge also deletes the data.
.PARAMETER Yes
  Do not ask. Never deletes data.
.PARAMETER ConfirmPurge
  With -Purge -Yes: confirm deleting all data.
.PARAMETER DryRun
  Show what would happen.
.EXAMPLE
  .\install.ps1 -Mode native -Port 5300
#>
[CmdletBinding()]
param(
  [ValidateSet('auto', 'docker', 'native', 'cli-only', 'repair', 'offline')][string]$Mode,
  [ValidateSet('stable', 'beta', 'nightly')][string]$Channel,
  [string]$Version,
  [string]$InstallDir,
  [ValidateRange(0, 65535)][int]$Port,
  [string]$Offline,
  [switch]$Update,
  [switch]$Rollback,
  [switch]$RestoreData,
  [switch]$Repair,
  [switch]$Uninstall,
  [switch]$Purge,
  [switch]$ConfirmPurge,
  [switch]$NoStart,
  [switch]$NoSetup,
  [switch]$NoModifyPath,
  [switch]$Yes,
  [switch]$DryRun,
  [switch]$NoColor,
  [switch]$ShowVersion,
  [switch]$Help
)

$callerPreferences = $ErrorActionPreference, $ProgressPreference
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$action = '@@ACTION@@'
$nodeVersion = '@@NODE_VERSION@@'
$nodeUrl = '@@NODE_URL@@'
$nodeSha256 = @{
@@NODE_SHA_PS@@
}
$environmentKey = '@@ENVIRONMENT_KEY@@'

$bootstrap = @'
@@BOOTSTRAP@@
'@

if ($ShowVersion) { '@@VERSION@@'; return }
if ($Help) { Get-Help $PSCommandPath -Detailed; return }

function Test-Node([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $false }
  $check = 'const [a,b]=process.versions.node.split(String.fromCharCode(46)).map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'
  try { & $Path -e $check 2>$null | Out-Null } catch { return $false }
  return $LASTEXITCODE -eq 0
}

function Install-Node([string]$Name, [string]$Runtimes, [string]$Temporary) {
  $archive = Join-Path $Temporary "$Name.zip"
  if ($Offline) {
    $local = Join-Path $Offline "$Name.zip"
    if (-not (Test-Path -LiteralPath $local)) {
      throw "Offline installation without Node.js needs $Name.zip in $Offline ($nodeUrl/v$nodeVersion/)."
    }
    Copy-Item -LiteralPath $local -Destination $archive
  } else {
    Write-Host "> Downloading Node.js $nodeVersion"
    try { Invoke-WebRequest -UseBasicParsing -Uri "$nodeUrl/v$nodeVersion/$Name.zip" -OutFile $archive }
    catch { throw "Node.js could not be downloaded. Check the network connection. $($_.Exception.Message)" }
  }
  $actual = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $nodeSha256[$Name]) {
    throw 'The Node.js download is damaged (SHA-256 mismatch). Nothing was installed.'
  }
  $partial = Join-Path $Runtimes ".partial-$PID"
  try {
    New-Item -ItemType Directory -Force -Path $partial | Out-Null
    # The tar of Windows 10 and later is many times faster than Expand-Archive.
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    if (Test-Path -LiteralPath $tar) {
      & $tar -xf $archive -C $partial
      if ($LASTEXITCODE -ne 0) { throw 'The Node.js archive could not be unpacked.' }
    } else { Expand-Archive -LiteralPath $archive -DestinationPath $partial }
    $final = Join-Path $Runtimes $Name
    if (-not (Test-Path -LiteralPath $final)) {
      Move-Item -LiteralPath (Join-Path $partial $Name) -Destination $final
    }
  } finally {
    if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

# Edits the PATH of the user. The raw value is kept: entries such as %USERPROFILE%\bin stay as they are.
function Edit-UserPath([string]$Directory, [bool]$Add) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($environmentKey)
  try {
    $raw = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $entries = @($raw -split ';' | Where-Object { $_ })
    $present = @($entries | Where-Object { $_.TrimEnd('\') -eq $Directory }).Count -gt 0
    if ($Add -eq $present) { return }
    $entries = if ($Add) { $entries + $Directory } else { @($entries | Where-Object { $_.TrimEnd('\') -ne $Directory }) }
    $key.SetValue('Path', ($entries -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
  } finally { $key.Close() }
  # Setting any variable through .NET tells running programs that the environment changed.
  if ($environmentKey -eq 'Environment') {
    [Environment]::SetEnvironmentVariable('JAMRELAY_PATH_REFRESH', $null, 'User')
  }
}

$temporary = $null
$exitCode = 1
$saved = @{}
try {
  if ($PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows) {
    throw 'On Linux and macOS use: curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh'
  }
  if ([Environment]::OSVersion.Version.Major -lt 10) { throw 'JamRelay needs Windows 10 or 11.' }
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $machine = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  $architecture = switch ($machine) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { throw "Unsupported architecture: $machine" } }

  if ($Mode -eq 'offline' -and -not $Offline) { $Offline = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).ProviderPath } }
  if ($Offline) { $Offline = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Offline) }
  if ($InstallDir) { $InstallDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($InstallDir) }
  if ($Uninstall) { $action = 'uninstall' }

  # An installation that exists decides where its private Node.js lives.
  $directory = if ($InstallDir) { $InstallDir } else { Join-Path $env:LOCALAPPDATA 'Programs\JamRelay' }
  $receipt = Join-Path $env:APPDATA 'JamRelay\install.json'
  if (Test-Path -LiteralPath $receipt) {
    try {
      $known = (Get-Content -LiteralPath $receipt -Raw -Encoding UTF8 | ConvertFrom-Json).installDir
      if ($known) { $directory = $known }
    } catch { Write-Verbose "The receipt is unreadable: $receipt" }
  }

  $temporary = Join-Path ([IO.Path]::GetTempPath()) ('jamrelay-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $temporary | Out-Null
  $name = "node-v$nodeVersion-win-$architecture"
  $runtimes = Join-Path $directory 'runtime'
  $runtime = $null
  $node = $null
  $older = Get-ChildItem -LiteralPath $runtimes -Directory -Filter 'node-v*' -ErrorAction SilentlyContinue |
    Where-Object { Test-Node (Join-Path $_.FullName 'node.exe') } | Select-Object -Last 1
  $system = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  $npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (Test-Node (Join-Path $runtimes "$name\node.exe")) { $runtime = Join-Path $runtimes $name }
  elseif ($older -and ($DryRun -or $Rollback -or $action -ne 'install')) { $runtime = $older.FullName }
  elseif (-not $older -and $system -and $npm -and (Test-Node $system.Source)) {
    # Its real path: a version manager may change what "node" means later.
    $node = "$(& $system.Source -p process.execPath)".Trim()
    if (-not (Test-Path -LiteralPath $node)) { $node = $system.Source }
  } else {
    if (-not $older) {
      Write-Host 'JamRelay needs Node.js 22.13 or newer with npm, which this computer does not have.'
      Write-Host "A private copy of Node.js $nodeVersion from nodejs.org (about 100 MB) can be placed in"
      Write-Host "  $runtimes"
      Write-Host 'It changes nothing else on the system and needs no administrator rights.'
      Write-Host 'To install it for the whole system instead: winget install -e --id OpenJS.NodeJS.LTS'
      if ($DryRun) {
        Write-Host 'Dry run: nothing was changed. The remaining checks need Node.js.'
        $exitCode = 0
        return
      }
      if (-not $Yes) {
        if ([Console]::IsInputRedirected) { throw 'No terminal to ask on. Run again with -Yes to confirm.' }
        $answer = Read-Host 'Download it? [Y/n]'
        if ($answer -and $answer -notmatch '^[ytjos]') { $exitCode = 130; throw 'Cancelled. Nothing was changed.' }
      }
    }
    if ($action -eq 'uninstall') {
      $runtimes = Join-Path $temporary 'runtime'
      Install-Node $name $runtimes $temporary
      $node = Join-Path $runtimes "$name\node.exe"
    } else {
      Install-Node $name $runtimes $temporary
      $runtime = Join-Path $runtimes $name
    }
  }

  $result = Join-Path $temporary 'result.json'
  $environment = @{
    JAMRELAY_BOOT_ACTION = '@@ACTION@@'
    JAMRELAY_BOOT_SCRIPT_DIR = $(if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).ProviderPath })
    JAMRELAY_BOOT_RESULT = $result
    # Lets Node.js follow HTTPS_PROXY.
    NODE_USE_ENV_PROXY = '1'
  }
  if ($runtime) {
    $node = Join-Path $runtime 'node.exe'
    $environment.JAMRELAY_BOOT_RUNTIME = Split-Path $runtime -Leaf
    $environment.PATH = "$runtime;$env:PATH"
  }
  foreach ($item in $environment.GetEnumerator()) {
    $saved[$item.Key] = [Environment]::GetEnvironmentVariable($item.Key)
    [Environment]::SetEnvironmentVariable($item.Key, $item.Value)
  }

  $arguments = @()
  $values = [ordered]@{ mode = $Mode; channel = $Channel; version = $Version; 'install-dir' = $InstallDir; offline = $Offline }
  if ($Port) { $values.port = "$Port" }
  foreach ($item in $values.GetEnumerator()) { if ($item.Value) { $arguments += "--$($item.Key)=$($item.Value.TrimEnd('\'))" } }
  $switches = [ordered]@{
    update = $Update; rollback = $Rollback; 'restore-data' = $RestoreData; repair = $Repair; uninstall = $Uninstall
    purge = $Purge; 'confirm-purge' = $ConfirmPurge; 'no-start' = $NoStart; 'no-setup' = $NoSetup
    'no-modify-path' = $NoModifyPath; yes = $Yes; 'dry-run' = $DryRun; 'no-color' = $NoColor
    verbose = $PSBoundParameters.ContainsKey('Verbose'); debug = $PSBoundParameters.ContainsKey('Debug')
  }
  foreach ($item in $switches.GetEnumerator()) { if ($item.Value) { $arguments += "--$($item.Key)" } }

  $script = Join-Path $temporary 'bootstrap.mjs'
  [IO.File]::WriteAllText($script, $bootstrap)
  $ErrorActionPreference = 'Continue' # Windows PowerShell turns stderr of programs into errors
  & $node $script @arguments
  $exitCode = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'

  if ($exitCode -eq 0 -and (Test-Path -LiteralPath $result)) {
    $report = Get-Content -LiteralPath $result -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $NoModifyPath) {
      Edit-UserPath $report.bin ($report.action -eq 'add')
      if ($report.action -eq 'add' -and ($env:Path -split ';') -notcontains $report.bin) { $saved['PATH'] = "$($report.bin);$(if ($saved.ContainsKey('PATH')) { $saved['PATH'] } else { $env:Path })" }
    }
    if ($report.action -eq 'remove') {
      # Node.js cannot delete itself while it runs.
      $left = Join-Path $report.directory 'runtime'
      if (Test-Path -LiteralPath $left) { Remove-Item -LiteralPath $left -Recurse -Force -ErrorAction SilentlyContinue }
      if ((Test-Path -LiteralPath $report.directory) -and -not (Get-ChildItem -LiteralPath $report.directory -Force)) {
        Remove-Item -LiteralPath $report.directory -Force
      }
    }
  }
} catch {
  Write-Host "x $($_.Exception.Message)" -ForegroundColor Red
} finally {
  foreach ($item in $saved.GetEnumerator()) { [Environment]::SetEnvironmentVariable($item.Key, $item.Value) }
  if ($temporary -and (Test-Path -LiteralPath $temporary)) {
    Remove-Item -LiteralPath $temporary -Recurse -Force -ErrorAction SilentlyContinue
  }
}
# Piped into Invoke-Expression this runs in the caller's session, which must stay open.
if ($PSCommandPath) { exit $exitCode }
$ErrorActionPreference, $ProgressPreference = $callerPreferences
$global:LASTEXITCODE = $exitCode
