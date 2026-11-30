// Kiểm chứng job Forecast bằng image Seller, Order, AI, PostgreSQL và Redis của project demo riêng.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const runId = process.argv[2];
assert(
    /^p1-[a-z0-9][a-z0-9-]{0,27}$/u.test(runId),
    'Cần RunId demo có dạng p1-...',
);
const root = path.resolve(__dirname, '../../..');
const project = `bin-ecommerce-forecast-demo-${runId}`;
const runtime = path.join(root, 'node_modules/.cache/forecast-demo', runId);
const envPath = path.join(runtime, 'local.env');
const cutoff = fs
    .readFileSync(envPath, 'utf8')
    .match(/^FORECAST_DEMO_CUTOFF=(\d{4}-\d{2}-\d{2})$/mu)?.[1];
assert(cutoff, 'Thiếu ngày cắt của fixture demo.');
const composeArgs = [
    'compose',
    '--env-file',
    envPath,
    '-f',
    path.join(root, 'scripts/forecast-demo/compose.yml'),
    '-p',
    project,
];
const shopA = '9fa7ac87-eb82-47aa-8299-f2525100eff5';
const shopB = '50000000-0000-4000-8000-000000000002';
const jobFile =
    'dist/services/seller-service/src/scripts/run-seller-daily-forecast.js';
const fixtureName = `forecast-order-fault-${runId}`;
const evidence = {
    project,
    cutoffDate: cutoff,
    checks: [],
    runs: {},
    snapshots: {},
};

// Chỉ kiểm exit code. Không đưa stderr của tool vào evidence vì có thể kèm cấu hình kết nối.
function docker(args, status = 0) {
    const output = spawnSync('docker', args, {
        encoding: 'utf8',
        timeout: 90_000,
        windowsHide: true,
    });
    assert.equal(
        output.status,
        status,
        `Docker ${args[0]} ${args[0] === 'compose' ? args[7] : ''} trả ${output.status} thay vì ${status}`,
    );
    return output;
}

// Tất cả thao tác Compose chỉ dùng env và project mở bởi runner demo.
function compose(args, status) {
    return docker([...composeArgs, ...args], status);
}

// Chỉ giữ sự kiện Forecast hoặc request của proxy dưới dạng JSON; không lưu toàn bộ log container.
function jsonLines(output) {
    return output
        .split(/\r?\n/u)
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line));
}

// Chạy entrypoint trong image release, tắt cờ tạo thủ công để chứng minh job không phụ thuộc đường HTTP của seller.
function runJob(label, expectedExit, args = [`--cutoff=${cutoff}`]) {
    const command = [
        'run',
        '--rm',
        '-T',
        '--no-deps',
        '--entrypoint',
        'node',
        '-e',
        'SELLER_FORECAST_MANUAL_ENABLED=false',
        '-e',
        `ORDER_SERVICE_URL=http://${fixtureName}:3993`,
        'seller-service',
        jobFile,
        ...args,
    ];
    const output = compose(command, expectedExit);
    const events = jsonLines(output.stdout + '\n' + output.stderr).filter(
        (row) => row.event?.startsWith('forecast.job.'),
    );
    const summary = events.find(
        (row) => row.event === 'forecast.job.completed',
    );
    evidence.runs[label] = { exitCode: output.status, summary, events };
    return { summary, events };
}

// Dùng Redis Forecast của project demo để đọc snapshot và đặt lease trong ca phục hồi.
function forecastRedis(...args) {
    return compose([
        'exec',
        '-T',
        'forecast-redis',
        'redis-cli',
        '--raw',
        ...args,
    ]).stdout.trim();
}

// Dùng đúng khóa mà AI tạo cho shop và ngày cắt của fixture.
function snapshotKey(shopId) {
    return `revenue-forecast:v1:ridge-v1:${shopId}:${cutoff}`;
}

// Hash và generatedAt xác nhận từng byte của snapshot qua các lần chạy lại.
function readSnapshot(shopId) {
    const raw = forecastRedis('GET', snapshotKey(shopId));
    if (!raw) return null;
    const payload = JSON.parse(raw);
    return {
        status: payload.status,
        cutoffDate: payload.cutoffDate,
        generatedAt: payload.generatedAt,
        points: payload.forecast.length,
        sha256: createHash('sha256').update(raw).digest('hex'),
    };
}

// Sau các ca replay, mô phỏng AI dừng trước publish bằng lease Redis thật 15 giây của shop B.
// Chính lượt retry đó phải tạo được snapshot khi khóa hết hạn. Bản gốc được giữ riêng trong project demo.
function verifyOrphanLease(shopASnapshot, shopBSnapshot) {
    const key = snapshotKey(shopB);
    const archived = `${key}:p1-before-orphan-lease`;
    assert.equal(forecastRedis('RENAMENX', key, archived), '1');
    try {
        assert.equal(
            forecastRedis(
                'SET',
                `${key}:lease`,
                'p1-interrupted-writer',
                'PX',
                '15000',
                'NX',
            ),
            'OK',
        );
        const recovered = runJob('retryAfterOrphanLease', 0, [
            `--cutoff=${cutoff}`,
            `--shop-id=${shopB}`,
        ]);
        const retries = recovered.events.filter(
            (row) => row.event === 'forecast.job.shop.retry',
        );
        assert.deepEqual(
            retries.map((row) => [
                row.shopId,
                row.statusCode,
                row.attempt,
                row.retryWait,
            ]),
            [[shopB, '409', '1', '15000']],
        );
        const completed = recovered.events.filter(
            (row) => row.event === 'forecast.job.shop.completed',
        );
        assert.deepEqual(
            completed.map((row) => [row.shopId, row.attempt, row.outcome]),
            [[shopB, '2', 'created']],
        );
        const snapshot = readSnapshot(shopB);
        assert.equal(recovered.summary.failed, '0');
        assert.equal(snapshot?.generatedAt, completed[0].generatedAt);
        assert.notEqual(snapshot?.sha256, shopBSnapshot.sha256);
        assert.deepEqual(readSnapshot(shopA), shopASnapshot);
        evidence.orphanLease = {
            ttlMs: 15000,
            retryWaitMs: Number(retries[0].retryWait),
            snapshot,
        };
        passed(
            'A shop with a 15s orphaned Redis lease recovers in the same job after one 409 retry.',
        );
    } finally {
        assert.equal(forecastRedis('RENAME', archived, key), 'OK');
    }
}

// Lưu tên điều kiện ngay khi đạt để evidence cho biết các bước đã chạy trước lỗi nếu có.
function passed(name) {
    evidence.checks.push(name);
}

// Đổi trạng thái đúng shop fixture để xác minh tiêu chí SQL và phạm vi retry riêng.
function setDemoShopLock(locked) {
    const sql = `UPDATE shops SET finance_locked = ${locked ? 'TRUE' : 'FALSE'} WHERE id = '${shopB}'`;
    const result = compose([
        'exec',
        '-T',
        'postgres',
        'psql',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'forecast',
        '-d',
        'forecast_seller',
        '-c',
        sql,
    ]);
    assert.match(result.stdout, /UPDATE 1/u);
}

// Dùng tài khoản fixture để đọc qua Gateway và xác nhận bản do job tạo xuất hiện ở đường đọc của Web.
async function verifyGatewaySnapshot(expected) {
    const { users } = JSON.parse(
        fs.readFileSync(path.join(runtime, 'realm.json'), 'utf8'),
    );
    const [account] = users;
    const api = 'http://127.0.0.1:4300/api/v1';
    const login = await fetch(`${api}/auth/login`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-requested-with': 'XMLHttpRequest',
        },
        body: JSON.stringify({
            email: account.email,
            password: account.credentials[0].value,
        }),
        signal: AbortSignal.timeout(12_000),
    });
    assert.equal(login.status, 200);
    const { data } = await login.json();
    assert(data?.accessToken, 'Thiếu token của shop demo.');
    const response = await fetch(`${api}/seller/dashboard/revenue-forecast`, {
        headers: { authorization: `Bearer ${data.accessToken}` },
        signal: AbortSignal.timeout(12_000),
    });
    assert.equal(response.status, 200);
    const snapshot = await response.json();
    assert.equal(snapshot.cutoffDate, expected.cutoffDate);
    assert.equal(snapshot.generatedAt, expected.generatedAt);
    assert.equal(snapshot.forecast.length, expected.points);
    assert.equal(snapshot.status, 'ready');
    evidence.gatewayRead = {
        httpStatus: response.status,
        requestId: response.headers.get('x-request-id'),
    };
    passed('Gateway GET returns the exact generation produced by the job.');
}

// Proxy trả đúng ba lỗi của B. Các lần tiếp theo dùng Order thật để giữ nguyên toàn bộ pipeline.
async function verify(container) {
    assert.equal(readSnapshot(shopA), null);
    assert.equal(readSnapshot(shopB), null);
    const failedBatch = runJob('dailyWithShopBFault', 1);
    assert.equal(failedBatch.summary.cutoffDate, cutoff);
    assert.equal(failedBatch.summary.created, '1');
    assert.equal(failedBatch.summary.failed, '1');
    const retries = failedBatch.events.filter(
        (row) => row.event === 'forecast.job.shop.retry',
    );
    assert.deepEqual(
        retries.map((row) => [row.shopId, row.attempt]),
        [
            [shopB, '1'],
            [shopB, '2'],
        ],
    );
    const terminal = failedBatch.events.filter(
        (row) => row.event === 'forecast.job.shop.failed',
    );
    assert.deepEqual(
        terminal.map((row) => [row.shopId, row.statusCode, row.attempt]),
        [[shopB, '503', '3']],
    );
    const firstA = readSnapshot(shopA);
    assert.equal(firstA?.status, 'ready');
    assert.equal(firstA.cutoffDate, cutoff);
    assert.equal(firstA.points, 7);
    assert.equal(readSnapshot(shopB), null);
    evidence.snapshots.firstBatch = { shopA: firstA, shopB: null };
    passed(
        'Daily job publishes A while retrying only B twice and reporting its failure.',
    );

    const single = runJob('retryOnlyShopB', 0, [
        `--cutoff=${cutoff}`,
        `--shop-id=${shopB}`,
    ]);
    assert.equal(single.summary.scope, 'single_shop');
    assert.equal(single.summary.shopId, shopB);
    assert.equal(single.summary.created, '1');
    assert.equal(single.summary.insufficientHistory, '1');
    assert.deepEqual(
        single.events
            .filter((row) => row.event === 'forecast.job.shop.completed')
            .map((row) => row.shopId),
        [shopB],
    );
    const firstB = readSnapshot(shopB);
    assert.equal(firstB?.status, 'insufficient_history');
    assert.equal(firstB.cutoffDate, cutoff);
    assert.deepEqual(readSnapshot(shopA), firstA);
    evidence.snapshots.afterRetry = { shopA: firstA, shopB: firstB };
    passed('Targeted retry publishes only B and keeps A byte-for-byte intact.');

    const replay = runJob('dailySameCutoffReplay', 0);
    assert.equal(replay.summary.created, '0');
    assert.equal(replay.summary.reused, '2');
    const final = { shopA: readSnapshot(shopA), shopB: readSnapshot(shopB) };
    assert.deepEqual(final, { shopA: firstA, shopB: firstB });
    evidence.snapshots.afterReplay = final;
    passed('Daily replay reuses both exact snapshots, including generatedAt.');

    const wrongCutoff = runJob('rejectOldCutoff', 2, [
        '--cutoff=1970-01-01',
        `--shop-id=${shopB}`,
    ]);
    assert(
        wrongCutoff.events.some(
            (row) => row.event === 'forecast.job.arguments_rejected',
        ),
    );
    passed(
        'A targeted retry for an old cutoff is rejected before booting the job.',
    );

    setDemoShopLock(true);
    try {
        const locked = runJob('rejectLockedShop', 1, [
            `--cutoff=${cutoff}`,
            `--shop-id=${shopB}`,
        ]);
        assert.equal(locked.summary.skipped, '1');
        assert(
            !locked.events.some(
                (row) => row.event === 'forecast.job.shop.completed',
            ),
        );
        assert.deepEqual(readSnapshot(shopB), firstB);
        const active = runJob('dailyWhileShopBLocked', 0);
        assert.deepEqual(
            active.events
                .filter((row) => row.event === 'forecast.job.shop.completed')
                .map((row) => row.shopId),
            [shopA],
        );
        passed('Both targeted and daily jobs skip a finance-locked shop.');
    } finally {
        setDemoShopLock(false);
    }

    const requests = jsonLines(docker(['logs', container]).stdout);
    evidence.orderRequests = requests;
    assert.equal(
        requests.filter((entry) => entry.shopId === shopA && !entry.injected)
            .length,
        1,
    );
    assert.deepEqual(
        requests
            .filter((entry) => entry.shopId === shopB)
            .map((entry) => entry.injected),
        [true, true, true, false],
    );
    assert.equal(requests.length, 5);
    passed(
        'Order sees one A request and three failed B requests plus one targeted B request, with no replay calls.',
    );
    await verifyGatewaySnapshot(firstA);
    verifyOrphanLease(firstA, firstB);
}

// Khởi chạy proxy nội bộ trong project demo, chờ ready rồi dọn đúng container một lần trong finally.
async function main() {
    const seller = compose(['ps', '-q', 'seller-service']).stdout.trim();
    assert(seller, 'Hãy chạy stack demo P1 trước khi kiểm chứng job.');
    const fixtureFile = path.join(__dirname, 'order-fault.cjs');
    const input = [
        'run',
        '--rm',
        '--no-deps',
        '-d',
        '--name',
        fixtureName,
        '--entrypoint',
        'node',
        '-v',
        `${fixtureFile}:/opt/p1-order-fault.cjs:ro`,
        'seller-service',
        '/opt/p1-order-fault.cjs',
    ];
    compose(input);
    const identity = docker([
        'inspect',
        '--format',
        '{{.Id}} {{index .Config.Labels "com.docker.compose.project"}}',
        fixtureName,
    ]).stdout.trim();
    const [container, ownerProject] = identity.split(' ');
    assert(
        /^[a-f\d]{12,64}$/u.test(container),
        'Không nhận được container ID của fixture.',
    );
    assert.equal(
        ownerProject,
        project,
        'Fixture phải thuộc đúng project demo.',
    );
    try {
        const health = [
            'exec',
            container,
            'node',
            '-e',
            'fetch("http://127.0.0.1:3993/health").then(r => { process.exitCode = r.ok ? 0 : 1 })',
        ];
        for (let attempt = 1; ; attempt++) {
            const probe = spawnSync('docker', health, {
                timeout: 2_500,
                windowsHide: true,
            });
            if (probe.status === 0) break;
            assert(attempt < 20, 'Fixture Order chưa sẵn sàng.');
            await delay(250);
        }
        await verify(container);
    } finally {
        docker(['stop', container]);
    }
}

// Ghi kết quả dù test lỗi và giữ mã thoát để CI hoặc người vận hành thấy lỗi ngay.
void main()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => {
        const output = path.join(runtime, 'p1-local.json');
        fs.writeFileSync(output, JSON.stringify(evidence, null, 4) + '\n');
        console.log(`${evidence.checks.length} kiểm tra P1 đạt. ${output}`);
    });
