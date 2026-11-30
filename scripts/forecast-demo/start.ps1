#requires -Version 7.0
# Khởi động bộ Forecast trên hạ tầng Docker local của một lượt demo.
# Tên project và volume riêng theo RunId, tài khoản và mật khẩu chỉ sinh trong cache Git bỏ qua.
[CmdletBinding()]
param(
    [ValidatePattern('^[a-z0-9][a-z0-9-]{0,31}$')]
    [string] $RunId,

    [switch] $SkipBuild,

    [switch] $Stop
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$today = [DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(7))
$cutoff = $today.ToString('yyyy-MM-dd')
if (!$RunId) { $RunId = $today.ToString('yyyyMMdd') }
$runtime = Join-Path $repo "node_modules/.cache/forecast-demo/$RunId"
$envFile = Join-Path $runtime 'local.env'
$realmFile = Join-Path $runtime 'realm.json'
$composeArgs = @(
    '--env-file', $envFile,
    '-f', (Join-Path $PSScriptRoot 'compose.yml'),
    '-p', "bin-ecommerce-forecast-demo-$RunId"
)

# Docker nhận mọi đối số dưới dạng mảng để tên project và đường dẫn luôn giữ nguyên.
function Invoke-DemoCompose([string[]] $Arguments) {
    & docker compose @composeArgs @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose thất bại ở bước $($Arguments[0])." }
}

# Các lần kiểm tra health có giới hạn, trả lỗi rõ tên thành phần nếu container chạy nhưng chưa phục vụ.
function Wait-DemoService([string] $Name, [scriptblock] $Probe) {
    $deadline = [DateTime]::UtcNow.AddMinutes(2)
    do {
        if (& $Probe) { return }
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $deadline)

    throw "Dịch vụ $Name chưa sẵn sàng. Xem log của project bin-ecommerce-forecast-demo-$RunId."
}

if ($Stop) {
    if (!(Test-Path -LiteralPath $envFile)) { throw "Chưa có lượt demo $RunId." }
    Invoke-DemoCompose @('stop')
    return
}

$accounts = @(
    @{
        subject = '10000000-0000-4000-8000-000000000001'
        owner = '30000000-0000-4000-8000-000000000001'
        application = '40000000-0000-4000-8000-000000000001'
        shop = '9fa7ac87-eb82-47aa-8299-f2525100eff5'
        email = 'forecast-shop-a@example.test'
        name = 'Forecast Demo A'
    }
    @{
        subject = '10000000-0000-4000-8000-000000000002'
        owner = '30000000-0000-4000-8000-000000000002'
        application = '40000000-0000-4000-8000-000000000002'
        shop = '50000000-0000-4000-8000-000000000002'
        email = 'forecast-shop-b@example.test'
        name = 'Forecast Demo B'
    }
)

if (!(Test-Path -LiteralPath $envFile)) {
    # Một lượt dùng credential riêng. Compose đọc đúng file này và không dùng .env của stack ứng dụng.
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    $clientSecret = [Guid]::NewGuid().ToString('N')
    @{
        realm = 'bin-ecommerce'
        enabled = $true
        sslRequired = 'none'
        loginWithEmailAllowed = $true
        roles = @{ realm = @(@{ name = 'SELLER' }) }
        clients = @(
            @{
                clientId = 'auth-service'
                enabled = $true
                publicClient = $false
                secret = $clientSecret
                directAccessGrantsEnabled = $true
                standardFlowEnabled = $false
            }
        )
        users = @(
            foreach ($account in $accounts) {
                @{
                    id = $account.subject
                    username = $account.email
                    email = $account.email
                    enabled = $true
                    emailVerified = $true
                    firstName = 'Forecast'
                    lastName = $account.name[-1].ToString()
                    realmRoles = @('SELLER')
                    credentials = @(@{ type = 'password'; value = "Demo!$([Guid]::NewGuid().ToString('N'))"; temporary = $false })
                }
            }
        )
    } | ConvertTo-Json -Depth 9 | Set-Content -LiteralPath $realmFile -Encoding utf8NoBOM
    @(
        "FORECAST_DEMO_CUTOFF=$cutoff"
        "FORECAST_DEMO_REALM_FILE=$($realmFile.Replace('\', '/'))"
        "FORECAST_DEMO_DB_PASSWORD=$([Guid]::NewGuid().ToString('N'))"
        "FORECAST_DEMO_INTERNAL_TOKEN=$([Guid]::NewGuid().ToString('N'))"
        "FORECAST_DEMO_KEYCLOAK_SECRET=$clientSecret"
    ) | Set-Content -LiteralPath $envFile -Encoding utf8NoBOM
}
$config = Get-Content -LiteralPath $envFile -Raw | ConvertFrom-StringData

# Dữ liệu có fingerprint theo kỳ. Khi qua ngày, dùng project khác để không trộn đơn hoặc snapshot cũ.
if ($config.FORECAST_DEMO_CUTOFF -ne $cutoff) {
    throw "Lượt $RunId thuộc ngày $($config.FORECAST_DEMO_CUTOFF). Hãy dừng lượt đó và dùng RunId mới cho hôm nay."
}

Invoke-DemoCompose @('config', '--quiet')
if (!$SkipBuild) {
    Invoke-DemoCompose @('build')
}

Invoke-DemoCompose @('up', '-d', '--no-build', 'postgres', 'redis', 'forecast-redis', 'kafka', 'keycloak')
Wait-DemoService 'PostgreSQL' {
    & docker compose @composeArgs exec -T postgres pg_isready -h 127.0.0.1 -U forecast -d bin_ecommerce_order_forecast_demo *> $null
    $LASTEXITCODE -eq 0
}
# Gateway dùng Redis chung cho quyền và giới hạn lưu lượng. Forecast Redis chỉ do AI sử dụng.
foreach ($cache in 'redis', 'forecast-redis') {
    Wait-DemoService "Redis $cache" {
        $reply = & docker compose @composeArgs exec -T $cache redis-cli PING 2>$null
        $LASTEXITCODE -eq 0 -and $reply -eq 'PONG'
    }
}
Wait-DemoService 'Kafka' {
    & docker compose @composeArgs exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --list *> $null
    $LASTEXITCODE -eq 0
}
Wait-DemoService 'Keycloak' {
    try {
        $response = Invoke-WebRequest -TimeoutSec 4 -Uri 'http://127.0.0.1:4301/realms/bin-ecommerce/.well-known/openid-configuration'
        $response.StatusCode -eq 200
    } catch { $false }
}

# Auth cần topic có sẵn và Seller/Product cần schema cơ sở trước khi chạy tiến trình thật.
Invoke-DemoCompose @('exec', '-T', 'kafka', '/opt/kafka/bin/kafka-topics.sh', '--bootstrap-server', 'kafka:9092', '--create', '--if-not-exists', '--topic', 'seller.application-approved', '--partitions', '1', '--replication-factor', '1')
foreach ($service in 'seller-service', 'product-service') {
    Invoke-DemoCompose @('run', '--rm', '--no-deps', '-T', '--entrypoint', 'node', $service, '/app/prepare-schema.cjs')
}
Invoke-DemoCompose @('up', '-d', '--no-build', 'auth-service', 'seller-service', 'order-service', 'product-service', 'ai-service', 'api-gateway')

$healthPorts = @{
    'auth-service' = 3001
    'seller-service' = 3007
    'order-service' = 3011
    'product-service' = 3008
    'api-gateway' = 3000
}
foreach ($service in $healthPorts.Keys) {
    Wait-DemoService $service {
        $port = $healthPorts[$service]
        & docker compose @composeArgs exec -T $service wget -qO- "http://127.0.0.1:$port/api/v1/health" *> $null
        $LASTEXITCODE -eq 0
    }
}
Wait-DemoService 'AI' {
    & docker compose @composeArgs exec -T ai-service python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:3009/api/health', timeout=3).close()" *> $null
    $LASTEXITCODE -eq 0
}

# Auth đã đồng bộ schema và policy. Dựng Seller cùng owner ID để API thật tự áp quyền.
foreach ($index in 0..1) {
    $account = $accounts[$index]
    $slug = "forecast-demo-$index"
    $created = if ($index -eq 0) { $today.AddDays(-181) } else { $today.AddDays(-4) }
    $createdDate = $created.ToString('yyyy-MM-dd') + 'T00:00:00+07:00'
    $authSql = "INSERT INTO users(id,email,name,keycloak_id,role,status) VALUES ('$($account.owner)','$($account.email)','$($account.name)','$($account.subject)','SELLER','ACTIVE') ON CONFLICT (id) DO NOTHING;"
    $authSql | & docker compose @composeArgs exec -T postgres psql -v ON_ERROR_STOP=1 -U forecast -d forecast_auth
    if ($LASTEXITCODE -ne 0) { throw 'Không thể tạo danh tính demo.' }
    $sellerSql = @"
BEGIN;
INSERT INTO seller_applications(id,user_id,user_email,status,shop_name,shop_slug)
VALUES ('$($account.application)','$($account.owner)','$($account.email)','approved','$($account.name)','$slug')
ON CONFLICT (id) DO NOTHING;
INSERT INTO shops(id,owner_user_id,seller_application_id,name,slug,logo_url,main_category_id,business_model,contact_email,contact_phone,status,verified_at,created_at)
VALUES ('$($account.shop)','$($account.owner)','$($account.application)','$($account.name)','$slug','/favicon.ico','60000000-0000-4000-8000-000000000001','retail','$($account.email)','0900000000','active','$createdDate','$createdDate')
ON CONFLICT (id) DO NOTHING;
COMMIT;
"@
    $sellerSql | & docker compose @composeArgs exec -T postgres psql -v ON_ERROR_STOP=1 -U forecast -d forecast_seller
    if ($LASTEXITCODE -ne 0) { throw 'Không thể tạo shop demo.' }
}

# Script seed chỉ chấp nhận PostgreSQL loopback với đúng tên database và xác nhận fingerprint trước khi ghi.
$oldSeedDatabase = $env:FORECAST_DEMO_DATABASE_URL
try {
    $env:FORECAST_DEMO_DATABASE_URL = "postgres://forecast:$($config.FORECAST_DEMO_DB_PASSWORD)@127.0.0.1:55435/bin_ecommerce_order_forecast_demo"
    $seedScript = Join-Path $repo 'services/order-service/scripts/seed-forecast-demo.cjs'
    $reportJson = & node $seedScript --apply "--cutoff=$cutoff" "--shop-id=$($accounts[0].shop)"
    if ($LASTEXITCODE -ne 0) { throw 'Seed Forecast thất bại. Kiểm tra dependency pg và log của Order.' }
    $report = $reportJson | ConvertFrom-Json
    Write-Output "Đã seed $($report.orderCount) đơn giả lập cho ngày cắt $cutoff."
} finally {
    $env:FORECAST_DEMO_DATABASE_URL = $oldSeedDatabase
}

Invoke-DemoCompose @('run', '--rm', '--no-deps', '-T', '--entrypoint', 'node', 'order-service', '/app/check-revenue.cjs')
Write-Output "Gateway: http://localhost:4300. Web demo dùng cổng 4314. Tài khoản local nằm trong $realmFile."
