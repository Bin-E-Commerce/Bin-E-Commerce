#requires -Version 7.0
# Sở hữu vòng đời của một stack Forecast demo mới. Đo qua Gateway và chỉ dừng project vừa tạo.
[CmdletBinding()]
param(
    [ValidatePattern('^p0-[a-z0-9][a-z0-9-]{0,27}$')]
    [string] $RunId = ('p0-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)),

    [switch] $SkipBuild
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$demo = Join-Path $PSScriptRoot '..'
$repo = (Resolve-Path -LiteralPath (Join-Path $demo '../..')).Path
$start = Join-Path $demo 'start.ps1'
$runtime = Join-Path $repo "node_modules/.cache/forecast-demo/$RunId"
$envFile = Join-Path $runtime 'local.env'
$node = (Get-Command node -CommandType Application).Source | Select-Object -First 1
$projectLabel = "label=com.docker.compose.project=bin-ecommerce-forecast-demo-$RunId"

# Không tái sử dụng snapshot hoặc dừng bất kỳ project nào đã từng dùng tên này.
if (Test-Path -LiteralPath $runtime) { throw "RunId đã tồn tại: $RunId" }
$existing = & docker ps -aq --filter $projectLabel
if ($LASTEXITCODE -ne 0 -or $existing) { throw "Không xác nhận được project mới cho $RunId." }
$existingVolumes = & docker volume ls -q --filter $projectLabel
if ($LASTEXITCODE -ne 0 -or $existingVolumes) { throw "Volume demo đã tồn tại hoặc không kiểm tra được cho $RunId." }
New-Item -ItemType Directory -Path (Split-Path -Parent $runtime) -Force | Out-Null
# Giữ tên lượt trước khi tạo dotenv để hai lần chạy trùng tên không cùng sở hữu stack.
New-Item -ItemType Directory -Path $runtime | Out-Null

try {
    & $start -RunId $RunId -SkipBuild:$SkipBuild
    & $node (Join-Path $PSScriptRoot 'measure.cjs') $RunId
    if ($LASTEXITCODE -ne 0) { throw "P0 chưa đạt. Xem $(Join-Path $runtime 'p0-local.json')." }
} finally {
    # Giữ JSON và volume để đối chiếu. Cleanup chạy cả khi bài đo ném lỗi hoặc hết thời gian.
    if (Test-Path -LiteralPath $envFile) { & $start -RunId $RunId -Stop }
}
