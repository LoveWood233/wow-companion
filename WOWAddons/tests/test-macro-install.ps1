$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$root = Join-Path ([IO.Path]::GetTempPath()) ('wow-macro-test-' + [guid]::NewGuid())
$installer = Join-Path $root 'Install-WoWMacroImport.ps1'

function Assert-RejectedInstall([string]$Game, [string]$Path) {
    try {
        & $installer -Game $Game -AddOnsPath $Path -CheckOnly | Out-Null
    } catch {
        if ($_.Exception.Message -match 'does not match|Missing addon') { return }
        throw
    }
    throw "Expected installation to fail for $Game at $Path"
}

try {
    New-Item -ItemType Directory -Path $root | Out-Null
    Copy-Item -LiteralPath (Join-Path $source 'Install-WoWMacroImport.ps1') -Destination $installer
    try {
        & $installer -Game forever -CheckOnly | Out-Null
        throw 'Forever must not default to the retail directory'
    } catch {
        if ($_.Exception.Message -notmatch 'Specify -AddOnsPath') { throw }
    }
    foreach ($name in 'WoWMacroImport', 'WoWMapCompanion', 'WoWForeverCompanion') {
        $target = New-Item -ItemType Directory -Path (Join-Path $root $name)
        Get-ChildItem -LiteralPath (Join-Path $source $name) -File |
            Where-Object { $_.Extension -in '.lua', '.toc' } |
            Copy-Item -Destination $target.FullName
    }
    $classic = (New-Item -ItemType Directory -Path (Join-Path $root '_classic_\Interface\AddOns')).FullName
    foreach ($game in 'retail', 'forever') {
        Assert-RejectedInstall $game $classic
        $addons = (New-Item -ItemType Directory -Path (Join-Path $root "_${game}_\Interface\AddOns")).FullName
        $telemetry = if ($game -eq 'retail') { 'WoWMapCompanion' } else { 'WoWForeverCompanion' }
        $other = if ($game -eq 'retail') { 'forever' } else { 'retail' }
        Assert-RejectedInstall $other $addons
        & $installer -Game $game -AddOnsPath $addons -CheckOnly | Out-Null
        if (Get-ChildItem -LiteralPath $addons) { throw 'CheckOnly installed files' }
        & $installer -Game $game -AddOnsPath $addons | Out-Null
        foreach ($name in 'WoWMacroImport', $telemetry) {
            $dir = Join-Path $addons $name
            $toc = Join-Path $dir "$name.toc"
            foreach ($file in Get-Content -LiteralPath $toc -Encoding utf8) {
                if ($file -match '\.lua$' -and -not (Test-Path -LiteralPath (Join-Path $dir $file) -PathType Leaf)) {
                    throw "Missing installed file $file"
                }
            }
        }
        if ($game -eq 'forever' -and -not (Test-Path -LiteralPath (Join-Path $dir 'WoWForeverCompanion_Camelot.toc'))) {
            throw 'Missing Camelot manifest'
        }
        $macro = Join-Path $addons 'WoWMacroImport\MacroImport.lua'
        Set-Content -LiteralPath $macro -Value $game
        & $installer -Game $game -AddOnsPath $addons | Out-Null
        $saved = Get-ChildItem -LiteralPath (Join-Path $root 'backups') -Filter 'MacroImport.lua' -Recurse |
            Where-Object { (Get-Content -LiteralPath $_.FullName -Raw).Trim() -eq $game }
        if (-not $saved -or (Get-Content -LiteralPath $macro -Raw).Trim() -eq $game) {
            throw 'Update did not back up and replace the old macro'
        }
        Remove-Item -LiteralPath (Join-Path $root "$telemetry\Protocol.lua")
        Assert-RejectedInstall $game $addons
    }
    Write-Output 'Macro installation, backup, client and file checks passed.'
} finally {
    if ((Test-Path -LiteralPath $root) -and (Resolve-Path -LiteralPath $root).Path -eq $root) {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
