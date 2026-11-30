// Chạy riêng phép đo và lỗi hạ tầng trong project Forecast P0, ghi bằng chứng không chứa credential.
const assert = require('node:assert/strict');
const { execFile, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual, promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const runId = process.argv[2];
assert(/^p0-[a-z0-9][a-z0-9-]{0,27}$/.test(runId), 'Invalid P0 run ID');
const project = 'bin-ecommerce-forecast-demo-' + runId;
const root = path.resolve(__dirname, '../../..');
const runtime = path.join(root, 'node_modules/.cache/forecast-demo', runId);
const environmentFile = path.join(runtime, 'local.env');
const cutoff = fs
    .readFileSync(environmentFile, 'utf8')
    .match(/^FORECAST_DEMO_CUTOFF=(\d{4}-\d{2}-\d{2})$/m)?.[1];
assert(cutoff, 'Missing fixture cutoff');
const account = JSON.parse(
    fs.readFileSync(path.join(runtime, 'realm.json'), 'utf8'),
).users[0];
const shopId = '9fa7ac87-eb82-47aa-8299-f2525100eff5';
const snapshotKey = 'revenue-forecast:v1:ridge-v1:' + shopId + ':' + cutoff;
const benchmarkId = randomUUID();
const entrypoint = 'http://127.0.0.1:4300/api/v1';
const read = '/seller/dashboard/revenue-forecast';
const write = read + 's';
const overview = '/seller/dashboard/overview';
const composeArgs = [
    'compose',
    '--env-file',
    environmentFile,
    '-f',
    path.join(root, 'scripts/forecast-demo/compose.yml'),
    '-p',
    project,
];
const evidenceFile = path.join(runtime, 'p0-local.json');
const execFileAsync = promisify(execFile);
const report = {
    project,
    redisTopology: 'AI dedicated Redis; Auth and Gateway shared Redis',
    cutoffDate: cutoff,
    startedAt: new Date().toISOString(),
    limitsMs: { get: 1000, post: 5000, recovery: 45000 },
    latency: { getReady: [], postCreate: [], postReuse: [] },
    failures: {},
    checks: [],
};
let token;
let saved;
let backupIndex = 0;

// Chạy lệnh Docker đồng bộ và dừng nếu container hoặc project chưa đúng trạng thái.
function runDocker(args, options = {}) {
    const result = spawnSync('docker', args, {
        encoding: 'utf8',
        timeout: options.timeout ?? 16000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
    });
    if (result.status !== 0) {
        throw new Error(
            'Docker ' +
                args.slice(-4).join(' ') +
                ' failed: ' +
                (result.stderr?.trim() || result.error?.code || result.status),
        );
    }
    return result;
}

// Thao tác Compose luôn gắn project và dotenv tạo riêng cho lượt test.
function compose(args, options) {
    return runDocker([...composeArgs, ...args], options);
}

// Chỉ thao tác trên Redis dành riêng cho Forecast của stack đã xác định.
function redis(...args) {
    return compose([
        'exec',
        '-T',
        'forecast-redis',
        'redis-cli',
        ...args,
    ]).stdout.trim();
}

// Chỉ lưu thông số HTTP, trạng thái và request ID để đối chiếu log mà không lộ access token hoặc lịch sử bán hàng.
async function request(endpoint, method, body) {
    const headers = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const start = performance.now();
    try {
        const response = await fetch(entrypoint + endpoint, {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(12000),
        });
        const responseBody = await response.text();
        const ms = Number((performance.now() - start).toFixed(2));
        let payload = {};
        try {
            payload = JSON.parse(responseBody);
        } catch {}
        return {
            payload,
            metrics: {
                http: response.status,
                ms,
                requestId: response.headers.get('x-request-id'),
                forecastStatus:
                    typeof payload.status === 'string'
                        ? payload.status
                        : undefined,
                error: response.ok
                    ? undefined
                    : String(payload.error ?? payload.code ?? 'HTTP error'),
            },
        };
    } catch (error) {
        return {
            payload: {},
            metrics: {
                http: null,
                ms: Number((performance.now() - start).toFixed(2)),
                requestId: null,
                error: error.name,
            },
        };
    }
}

// Chuyển khóa snapshot của riêng shop demo sang tên dự phòng. Lease phải rỗng để phép đo tạo mới không đụng writer.
function archiveSnapshot() {
    assert.equal(redis('EXISTS', snapshotKey + ':lease'), '0');
    assert.equal(
        redis(
            'RENAMENX',
            snapshotKey,
            snapshotKey + ':p0:' + benchmarkId + ':' + ++backupIndex,
        ),
        '1',
    );
}

// Nearest rank dùng cho p50/p95 trên mẫu tuần tự. Tính cả phản hồi thất bại khi lưu số thô.
function summarize(samples, successHttp, limit) {
    const values = samples.map((sample) => sample.ms).sort((a, b) => a - b);
    const at = (p) => values[Math.ceil(values.length * p) - 1];
    return {
        count: samples.length,
        success: samples.filter((sample) => sample.http === successHttp).length,
        min: values[0],
        p50: at(0.5),
        p95: at(0.95),
        max: values.at(-1),
        withinBudget: samples.every(
            (sample) => sample.http === successHttp && sample.ms <= limit,
        ),
    };
}

// Lưu từng điều kiện để JSON cho biết kịch bản nào đạt và trình chạy trả đúng exit code.
function check(name, passed) {
    report.checks.push({ name, passed: Boolean(passed) });
}

// Kiểm tra Forecast đúng ngày và đủ 180 ngày đầu vào, 7 điểm đầu ra của fixture này.
function validateReady(payload) {
    assert.equal(payload.cutoffDate, cutoff);
    assert.equal(payload.status, 'ready');
    assert.equal(payload.historyDays, 180);
    assert.equal(payload.forecast.length, 7);
}

// Đọc trực tiếp AI từ trong container để tách lỗi cache của Forecast khỏi rate limiter Redis ở Gateway.
function pingAiForecast() {
    const python = [
        'import json, os, sys, urllib.request, urllib.error',
        'url = "http://127.0.0.1:3009/api/v1/internal/revenue-forecasts/" + sys.argv[1] + "/" + sys.argv[2]',
        'req = urllib.request.Request(url, headers={"x-internal-service-token": os.environ["INTERNAL_SERVICE_TOKEN"]})',
        'try:',
        '    with urllib.request.urlopen(req, timeout=7) as r:',
        '        print(json.dumps({"http": r.status}))',
        'except urllib.error.HTTPError as error:',
        '    data = json.load(error)',
        '    print(json.dumps({"http": error.code, "code": data.get("code")}))',
    ].join('\n');
    return JSON.parse(
        compose([
            'exec',
            '-T',
            'ai-service',
            'python',
            '-c',
            python,
            shopId,
            cutoff,
        ]).stdout,
    );
}

const probes = {
    'forecast-redis': ['redis-cli', 'PING'],
    'order-service': ['wget', '-qO-', 'http://127.0.0.1:3011/api/v1/health'],
    'ai-service': [
        'python',
        '-c',
        'import urllib.request; urllib.request.urlopen("http://127.0.0.1:3009/api/health", timeout=3).close()',
    ],
};
const retryableHttp = new Set([null, 409, 502, 503, 504]);

// Đo health song song với API thật để health trả sớm hoặc chậm đều không làm lệch thời gian Forecast.
async function probeHealth(service, timeout = 5500) {
    try {
        const { stdout } = await execFileAsync(
            'docker',
            [...composeArgs, 'exec', '-T', service, ...probes[service]],
            { timeout, windowsHide: true },
        );
        return service !== 'forecast-redis' || stdout.trim() === 'PONG';
    } catch {
        return false;
    }
}

// Liveness chỉ xác nhận tiến trình; kết quả vẫn được lưu riêng khi hết hạn.
async function waitForHealth(service, started) {
    while (performance.now() - started < report.limitsMs.recovery) {
        if (await probeHealth(service))
            return Math.round(performance.now() - started);
        await delay(400);
    }
    return null;
}

// Thử lại lỗi chuyển tiếp tạm thời trong cửa sổ phục hồi và lưu cả phản hồi hụt để người đọc kiểm tra.
async function waitForForecast(endpoint, method, started, attempts) {
    const expected = method === 'POST' ? 201 : 200;
    while (performance.now() - started < report.limitsMs.recovery) {
        const result = await request(endpoint, method);
        attempts.push({
            ...result.metrics,
            sinceRestartMs: Math.round(performance.now() - started),
        });
        if (
            result.metrics.http === expected ||
            !retryableHttp.has(result.metrics.http)
        )
            return result;
        await delay(400);
    }
    return null;
}

// Tạm dừng đúng một dependency trong stack demo và luôn start lại dù assertion hoặc phép đo lỗi.
// Chỉ ghi mốc Forecast sau khi Gateway trả đúng trạng thái và nội dung, đo từ ngay trước lệnh start.
async function withOutage(service, action, recover) {
    const container = compose(['ps', '-q', service]).stdout.trim();
    assert(container, 'Service must be running: ' + service);
    const labels = JSON.parse(
        runDocker(['inspect', '--format', '{{json .Config.Labels}}', container])
            .stdout,
    );
    assert.equal(labels['com.docker.compose.project'], project);
    assert.equal(labels['com.docker.compose.service'], service);
    const fault = { stopped: false, during: {}, after: { attempts: [] } };
    report.failures[service] = fault;
    try {
        compose(['stop', '--timeout', '5', service]);
        const state = runDocker([
            'inspect',
            '--format',
            '{{.State.Running}}',
            container,
        ]).stdout.trim();
        fault.stopped = state === 'false';
        assert(fault.stopped, 'Expected container stopped');
        await action(fault.during);
    } finally {
        const started = performance.now();
        compose(['start', service], { timeout: report.limitsMs.recovery });
        const [health, forecast] = await Promise.all([
            waitForHealth(service, started),
            recover(fault.after, started).then((ready) =>
                ready ? Math.round(performance.now() - started) : null,
            ),
        ]);
        fault.restartToHealthyMs = health;
        fault.restartToForecastMs = forecast;
        check(
            service +
                ' recovers liveness and Forecast within the measurement window',
            health !== null &&
                health <= report.limitsMs.recovery &&
                forecast !== null &&
                forecast <= report.limitsMs.recovery,
        );
    }
    return fault.after;
}

// Redis và AI đã có snapshot. Mốc phục hồi chỉ đạt khi GET trả đúng cả nội dung và generatedAt.
async function restoreSavedRead(after, started) {
    const result = await waitForForecast(read, 'GET', started, after.attempts);
    after.get = result?.metrics;
    after.sameSavedRead =
        result?.metrics.http === 200 &&
        isDeepStrictEqual(result.payload, saved);
    return after.sameSavedRead;
}

// Sau lỗi Order và cache miss, phải tạo mới 201 rồi GET thấy chính bản vừa publish.
async function recreateAfterOrder(after, started) {
    const result = await waitForForecast(
        write,
        'POST',
        started,
        after.attempts,
    );
    after.post = result?.metrics;
    if (result?.metrics.http !== 201) return false;
    validateReady(result.payload);
    after.recomputedSameForecast =
        result.payload.totalGrossRevenueVnd === saved.totalGrossRevenueVnd &&
        isDeepStrictEqual(result.payload.forecast, saved.forecast);
    after.newGeneratedAt = result.payload.generatedAt !== saved.generatedAt;
    const fetched = await waitForForecast(read, 'GET', started, after.attempts);
    after.get = fetched?.metrics;
    after.sameSnapshot =
        fetched?.metrics.http === 200 &&
        isDeepStrictEqual(fetched.payload, result.payload);
    saved = result.payload;
    return (
        after.recomputedSameForecast &&
        after.newGeneratedAt &&
        after.sameSnapshot
    );
}

// Ghi kịch bản cache có sẵn và cache miss riêng, sau đó xác minh phản hồi mới và khả năng đọc lại.
async function measure() {
    const login = await request('/auth/login', 'POST', {
        email: account.email,
        password: account.credentials[0].value,
    });
    assert.equal(login.metrics.http, 200);
    token = login.payload.data?.accessToken;
    assert(token, 'Missing demo token');
    const initial = await request(read, 'GET');
    report.initial = initial.metrics;
    assert.equal(initial.metrics.http, 200);
    assert.equal(initial.payload.status, 'not_generated');
    assert.equal(redis('EXISTS', snapshotKey), '0');

    for (let i = 0; i < 20; i++) {
        if (i > 0) archiveSnapshot();
        const sample = await request(write, 'POST');
        report.latency.postCreate.push(sample.metrics);
        assert.equal(
            sample.metrics.http,
            201,
            'Every timed POST-create must run the real pipeline',
        );
        validateReady(sample.payload);
        const shape = {
            method: sample.payload.method,
            points: sample.payload.forecast,
            total: sample.payload.totalGrossRevenueVnd,
        };
        if (saved)
            assert.deepEqual(shape, {
                method: saved.method,
                points: saved.forecast,
                total: saved.totalGrossRevenueVnd,
            });
        saved = sample.payload;
    }
    console.log('Đã đo 20 POST tạo mới qua Order, AI và Redis.');

    for (const [label, endpoint, httpMethod, count] of [
        ['getReady', read, 'GET', 30],
        ['postReuse', write, 'POST', 10],
    ]) {
        for (let i = 0; i < count; i++) {
            const sample = await request(endpoint, httpMethod);
            report.latency[label].push(sample.metrics);
            assert.equal(sample.metrics.http, 200);
            assert.deepEqual(sample.payload, saved);
        }
    }
    report.statistics = {
        getReady: summarize(report.latency.getReady, 200, 1000),
        postCreate: summarize(report.latency.postCreate, 201, 5000),
        postReuse: summarize(report.latency.postReuse, 200, 5000),
    };
    report.fixture = {
        days: saved.historyDays,
        points: saved.forecast.length,
        method: saved.method,
        totalGrossRevenueVnd: saved.totalGrossRevenueVnd,
    };
    console.log(JSON.stringify(report.statistics));

    const cache = await withOutage(
        'forecast-redis',
        async (during) => {
            during.aiHealth = await probeHealth('ai-service');
            during.aiInternal = pingAiForecast();
            during.get = (await request(read, 'GET')).metrics;
            during.post = (await request(write, 'POST')).metrics;
            during.overview = (await request(overview, 'GET')).metrics;
        },
        restoreSavedRead,
    );
    const reuseAfterCacheRestart = await request(write, 'POST');
    cache.post = reuseAfterCacheRestart.metrics;
    cache.sameSnapshot =
        cache.sameSavedRead &&
        isDeepStrictEqual(reuseAfterCacheRestart.payload, saved);
    cache.overview = (await request(overview, 'GET')).metrics;
    check(
        'AI stays live while its Forecast Redis is down',
        report.failures['forecast-redis'].during.aiHealth,
    );
    check(
        'Redis adapter returns 503 and does not report cache miss',
        report.failures['forecast-redis'].during.aiInternal.http === 503 &&
            report.failures['forecast-redis'].during.aiInternal.code ===
                'FORECAST_UNAVAILABLE',
    );
    check(
        'Gateway returns 503 for Forecast during dedicated Redis failure',
        report.failures['forecast-redis'].during.get.http === 503 &&
            report.failures['forecast-redis'].during.post.http === 503,
    );
    check(
        'Overview stays available during dedicated Redis failure',
        report.failures['forecast-redis'].during.overview.http === 200,
    );
    check(
        'Redis restart restores the exact snapshot and overview',
        cache.get?.http === 200 &&
            cache.post.http === 200 &&
            cache.sameSnapshot &&
            cache.overview.http === 200,
    );
    console.log('Redis: đã kiểm tra lỗi và phục hồi.');

    const order = await withOutage(
        'order-service',
        async (during) => {
            const cachedRead = await request(read, 'GET');
            const cachedPost = await request(write, 'POST');
            during.getCached = cachedRead.metrics;
            during.postCached = cachedPost.metrics;
            during.cachedUnchanged =
                isDeepStrictEqual(cachedRead.payload, saved) &&
                isDeepStrictEqual(cachedPost.payload, saved);
            during.overview = (await request(overview, 'GET')).metrics;
            archiveSnapshot();
            during.postCacheMiss = (await request(write, 'POST')).metrics;
            during.getCacheMiss = (await request(read, 'GET')).metrics;
            during.redisKeyExists = redis('EXISTS', snapshotKey) === '1';
        },
        recreateAfterOrder,
    );
    order.overview = (await request(overview, 'GET')).metrics;
    const orderDown = report.failures['order-service'].during;
    check(
        'Order outage keeps snapshot-only reads and repeat POST available',
        orderDown.getCached.http === 200 &&
            orderDown.postCached.http === 200 &&
            orderDown.cachedUnchanged,
    );
    check(
        'Order outage rejects creation on cache miss without publishing',
        orderDown.postCacheMiss.http === 503 &&
            orderDown.getCacheMiss.forecastStatus === 'not_generated' &&
            !orderDown.redisKeyExists,
    );
    check(
        'Order outage reports the overview dependency failure',
        orderDown.overview.http === 502,
    );
    check(
        'Order restart recomputes and restores overview',
        order.post?.http === 201 &&
            order.recomputedSameForecast &&
            order.newGeneratedAt &&
            order.get?.http === 200 &&
            order.sameSnapshot &&
            order.overview.http === 200,
    );
    console.log('Order: đã kiểm tra lỗi và phục hồi.');

    const ai = await withOutage(
        'ai-service',
        async (during) => {
            during.get = (await request(read, 'GET')).metrics;
            during.post = (await request(write, 'POST')).metrics;
            during.overview = (await request(overview, 'GET')).metrics;
        },
        restoreSavedRead,
    );
    const aiRetry = await request(write, 'POST');
    ai.post = aiRetry.metrics;
    ai.sameSnapshot =
        ai.sameSavedRead && isDeepStrictEqual(aiRetry.payload, saved);
    ai.overview = (await request(overview, 'GET')).metrics;
    const aiDown = report.failures['ai-service'].during;
    check(
        'AI outage returns 503 and overview remains available',
        aiDown.get.http === 503 &&
            aiDown.post.http === 503 &&
            aiDown.overview.http === 200,
    );
    check(
        'AI restart reads and reuses the exact snapshot',
        ai.get?.http === 200 &&
            ai.post.http === 200 &&
            ai.sameSnapshot &&
            ai.overview.http === 200,
    );
    console.log('AI: đã kiểm tra lỗi và phục hồi.');
}

// Chỉ ghép log thành công từ đúng request tạo mới. Không giữ nguyên dòng log hoặc định danh shop trong JSON.
function collectStages() {
    const samples = new Map(
        report.latency.postCreate.map(({ requestId }) => [
            requestId,
            { requestId },
        ]),
    );
    assert.equal(
        samples.size,
        20,
        'Expected one Gateway request ID per create',
    );
    assert(!samples.has(null), 'Gateway request ID missing');
    const logs = compose([
        'logs',
        '--no-color',
        '--no-log-prefix',
        '--tail',
        '400',
        'order-service',
        'ai-service',
    ]).stdout;
    for (const line of logs.split(/\r?\n/u)) {
        if (!line.startsWith('{')) continue;
        const event = JSON.parse(line);
        const sample = samples.get(event.requestId ?? event.request_id);
        if (!sample) continue;
        if (
            event.event === 'http.request.completed' &&
            event.service === 'order-service' &&
            event.route === '/api/v1/internal/orders/seller-revenue-series' &&
            Number(event.statusCode) === 200
        ) {
            sample.orderHistoryMs = Number(event.durationMs);
        } else if (event.event === 'forecast.fit.completed') {
            sample.aiFitAndBacktestMs = Number(event.duration_ms);
        } else if (event.event === 'forecast.publish.completed') {
            sample.redisPublishMs = Number(event.duration_ms);
        }
    }
    report.createStages = [...samples.values()];
    const stages = ['orderHistoryMs', 'aiFitAndBacktestMs', 'redisPublishMs'];
    report.stageStatistics = Object.fromEntries(
        stages.map((stage) => {
            const values = report.createStages
                .map((sample) => sample[stage])
                .filter((value) => Number.isFinite(value) && value >= 0);
            const { count, min, p50, p95, max } = summarize(
                values.map((ms) => ({ ms, http: 200 })),
                200,
                Infinity,
            );
            return [stage, { count, min, p50, p95, max }];
        }),
    );
    check(
        'All 20 creates have correlated Order, AI fit and Redis publish durations',
        stages.every((stage) => report.stageStatistics[stage].count === 20),
    );
}

// Luôn lưu kết quả đến thời điểm lỗi để phân biệt ca đã chạy với ca chưa chạy.
measure()
    .then(() => {
        collectStages();
        check(
            'All 60 timed requests meet the latency budgets',
            Object.values(report.statistics).every(
                (result) => result.withinBudget,
            ),
        );
        if (report.checks.some(({ passed }) => !passed)) process.exitCode = 1;
    })
    .catch((error) => {
        report.runnerError = error.message;
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => {
        report.finishedAt = new Date().toISOString();
        report.archivedFixtureSnapshots = backupIndex;
        fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
        fs.writeFileSync(evidenceFile, JSON.stringify(report, null, 4) + '\n');
        console.log(
            JSON.stringify({
                evidenceFile,
                checks: report.checks,
                stageStatistics: report.stageStatistics,
                recovery: Object.fromEntries(
                    Object.entries(report.failures).map(([key, val]) => [
                        key,
                        {
                            healthMs: val.restartToHealthyMs,
                            forecastMs: val.restartToForecastMs,
                        },
                    ]),
                ),
            }),
        );
    });
