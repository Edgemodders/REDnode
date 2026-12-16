# Builds the native plugin with the Visual Studio Build Tools.
# No developer shell needed: the Build Tools are found with vswhere.
#
#   .\tools\build-native.ps1            # Release
#   .\tools\build-native.ps1 -Config Debug

param(
    [ValidateSet('Release', 'Debug')]
    [string] $Config = 'Release'
)

$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw 'vswhere not found. Install the Build Tools: see docs/dev-setup.md.' }

$vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw 'No Visual Studio install with the C++ tools. See docs/dev-setup.md.' }

$cmake = (Get-Command cmake -ErrorAction SilentlyContinue).Source
if (-not $cmake) { $cmake = Join-Path $vs 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe' }
if (-not (Test-Path $cmake)) { throw "CMake not found at $cmake" }

# Every part of REDnode shares one version (VERSION); stop if one differs.
node (Join-Path $repo 'tools/version.mjs') --check
if ($LASTEXITCODE) { throw 'The parts of REDnode have different versions: run node tools/version.mjs <version>.' }

$src = Join-Path $repo 'native'
$build = Join-Path $src 'build'

& $cmake -S $src -B $build -G 'Visual Studio 17 2022' -A x64
if ($LASTEXITCODE) { throw 'CMake configure failed.' }

& $cmake --build $build --config $Config
if ($LASTEXITCODE) { throw 'Build failed.' }

& (Join-Path $build "$Config\REDnode_tests.exe")
if ($LASTEXITCODE) { throw 'Unit tests failed.' }
& (Join-Path $build "$Config\REDnode_json_tests.exe")
if ($LASTEXITCODE) { throw 'JSON unit tests failed.' }
& (Join-Path $build "$Config\REDnode_faults_tests.exe")
if ($LASTEXITCODE) { throw 'Fault watch unit tests failed.' }
& (Join-Path $build "$Config\REDnode_opus_tests.exe")
if ($LASTEXITCODE) { throw 'Opus state unit tests failed.' }
& (Join-Path $build "$Config\REDnode_pins_tests.exe")
if ($LASTEXITCODE) { throw 'World pins unit tests failed.' }
& (Join-Path $build "$Config\REDnode_surface_tests.exe")
if ($LASTEXITCODE) { throw 'Surface unit tests failed.' }
& (Join-Path $build "$Config\REDnode_weather_tests.exe")
if ($LASTEXITCODE) { throw 'Weather node unit tests failed.' }
& (Join-Path $build "$Config\REDnode_workspot_tests.exe")
if ($LASTEXITCODE) { throw 'Workspot unit tests failed.' }
& (Join-Path $build "$Config\REDnode_bones_tests.exe")
if ($LASTEXITCODE) { throw 'Bones unit tests failed.' }
& (Join-Path $build "$Config\REDnode_vtable_tests.exe")
if ($LASTEXITCODE) { throw 'Vtable unit tests failed.' }
& (Join-Path $build "$Config\REDnode_raygroups_tests.exe")
if ($LASTEXITCODE) { throw 'Ray group unit tests failed.' }
& (Join-Path $build "$Config\REDnode_gamepad_tests.exe")
if ($LASTEXITCODE) { throw 'Gamepad unit tests failed.' }
& (Join-Path $build "$Config\REDnode_inject_tests.exe")
if ($LASTEXITCODE) { throw 'Input spike unit tests failed.' }
& (Join-Path $build "$Config\REDnode_capture_tests.exe")
if ($LASTEXITCODE) { throw 'Capture unit tests failed.' }
& (Join-Path $build "$Config\REDswap_table_tests.exe")
if ($LASTEXITCODE) { throw 'REDswap file table unit tests failed.' }
& (Join-Path $build "$Config\REDnode_audio_tests.exe")
if ($LASTEXITCODE) { throw 'Audio unit tests failed.' }

Write-Output "Staged plugin: $build\dist\red4ext\plugins\REDnode"
Write-Output "Staged REDswap: $build\dist\red4ext\plugins\REDswap"
