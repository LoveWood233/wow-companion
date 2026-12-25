$ErrorActionPreference = 'Stop'
$repository = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('wow launcher & cmd test ' + [guid]::NewGuid())
$launcherDirectory = Join-Path $fixture 'WOWAddons'
[IO.Directory]::CreateDirectory($launcherDirectory) | Out-Null
$entry = Join-Path $fixture 'Start-WoWCompanion.cmd'
$launcher = Join-Path $launcherDirectory 'Start-WoWCompanion.cmd'
$script = Join-Path $launcherDirectory 'Start-WoWCompanion.ps1'
Copy-Item -LiteralPath (Join-Path $repository 'Start-WoWCompanion.cmd') -Destination $entry
Copy-Item -LiteralPath (Join-Path $repository 'WOWAddons\Start-WoWCompanion.cmd') -Destination $launcher

function Assert-True($Value, [string]$Message) {
    if (-not $Value) { throw $Message }
}

$initialDialogSetting = $env:WOW_COMPANION_NO_ERROR_DIALOG
try {
    # Fixture launchers only print a marker and exit. No app or dialog is started.
    $env:WOW_COMPANION_NO_ERROR_DIALOG = '1'
    [IO.File]::WriteAllText($script, 'param([string]$Marker) Write-Output "Fixture: $Marker"; exit 23')
    $output = & $entry -Marker 'argument with spaces'
    $exitCode = $LASTEXITCODE
    Assert-True ($exitCode -eq 23) 'Both CMD entrypoints must preserve the launcher exit code'
    $latest = Join-Path $launcherDirectory 'logs\latest-launcher-log.txt'
    $log = [IO.File]::ReadAllText($latest).Trim()
    Assert-True (($output -join "`n") -match [regex]::Escape($log)) 'A failed launch must report its log path'
    Assert-True ([IO.File]::ReadAllText($log).Contains('Fixture: argument with spaces')) 'The launcher must log output and preserve a quoted argument'
    $firstLog = $log

    [IO.File]::WriteAllText($script, 'Write-Output "Fixture success"; exit 0')
    $output = & $entry
    $exitCode = $LASTEXITCODE
    Assert-True ($exitCode -eq 0 -and $output.Count -eq 0) 'A successful launch must exit silently with code zero'
    $log = [IO.File]::ReadAllText($latest).Trim()
    Assert-True ($firstLog -ne $log) 'Two launches must write to different log files'
    Assert-True ([IO.File]::ReadAllText($log).Contains('Fixture success')) 'A successful launch must retain its diagnostic log'

    Remove-Item -LiteralPath $script
    $output = & $entry
    $exitCode = $LASTEXITCODE
    Assert-True ($exitCode -eq 1 -and ($output -join "`n") -match 'launcher was not found') 'A missing launcher must fail with a visible explanation'
    Assert-True ([IO.File]::ReadAllText($launcher) -notmatch '[^\x00-\x7F]') 'The CMD launcher must remain ASCII'
    Write-Output 'PASS: 3 isolated CMD scenarios. No real app process or error dialog was started.'
}
finally {
    $env:WOW_COMPANION_NO_ERROR_DIALOG = $initialDialogSetting
    if ((Test-Path -LiteralPath $fixture) -and (Resolve-Path -LiteralPath $fixture).Path -eq $fixture) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}
