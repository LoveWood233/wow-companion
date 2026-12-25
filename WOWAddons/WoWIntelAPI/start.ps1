param([ValidateRange(0, 65535)][int]$Port = 8765)
$ErrorActionPreference = 'Stop'
python (Join-Path $PSScriptRoot 'server.py') --port $Port
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
