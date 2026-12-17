[CmdletBinding()]
param(
    [switch]$Test
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    throw 'The 64-bit .NET Framework C# compiler was not found. Install the .NET Framework build tools.'
}

$sources = @(
    (Join-Path $PSScriptRoot 'Engine.cs')
    (Join-Path $PSScriptRoot 'dwoct.cs')
)
$references = @('/r:System.Windows.Forms.dll', '/r:System.Drawing.dll')
$manifest = Join-Path $PSScriptRoot 'app.manifest'
$output = Join-Path $PSScriptRoot 'dwoct.exe'

& $compiler /nologo /optimize+ /platform:x64 /target:winexe @references "/win32manifest:$manifest" "/out:$output" @sources
if ($LASTEXITCODE -ne 0) {
    throw "dwoct compilation failed (exit code $LASTEXITCODE)."
}

if ($Test) {
    $tests = Join-Path $PSScriptRoot 'trainer-tests.exe'
    $testSource = Join-Path $PSScriptRoot 'Engine.Tests.cs'
    & $compiler /nologo /optimize+ /platform:x64 /target:exe /nowin32manifest @references /main:Dwoct.TrainerTests "/out:$tests" @sources $testSource
    if ($LASTEXITCODE -ne 0) {
        throw "Test compilation failed (exit code $LASTEXITCODE)."
    }
    & $tests
    if ($LASTEXITCODE -ne 0) {
        throw "Trainer tests failed (exit code $LASTEXITCODE)."
    }
}

Write-Host "Built $output"
