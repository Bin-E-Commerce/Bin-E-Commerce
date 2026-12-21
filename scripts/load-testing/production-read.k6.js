// Đo 18 luồng đọc của Bin qua Gateway production. Chỉ phát tải sau khi quota riêng
// và hợp đồng phản hồi của cả 18 luồng đã được xác nhận bằng yêu cầu thật.
import http from 'k6/http';
import exec from 'k6/execution';
import { fail, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const origin = 'https://api.binecommerce.site/api/v1';
const rate = Number(__ENV.TARGET_RPS ?? '5');
const seconds = Number(__ENV.TEST_SECONDS ?? '60');
const tag = __ENV.RUN_TAG ?? 'prod-read';
const quotaHeader = 'X-Ratelimit-Limit-Api-Gateway-Load-Test';
const guestQuotaHeader = 'X-Ratelimit-Limit-Api-Gateway-Global';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const runTime = Date.now().toString(16).padStart(12, '0');
const validResponse = new Rate('valid_response');
const validDuration = new Trend('valid_duration', true);
const failedResponse = new Counter('invalid_response');
const measuredRequests = new Counter('measured_requests');

// Chặn cấu hình có thể dồn tải ngoài dự kiến. Quota 40 còn phải dư tối thiểu một yêu cầu mỗi giây.
if (
    !Number.isInteger(rate) ||
    rate < 1 ||
    rate > 39 ||
    !Number.isInteger(seconds) ||
    seconds < 20 ||
    seconds > 120 ||
    !/^[a-zA-Z0-9_-]{1,48}$/.test(tag)
) {
    throw new Error(
        'Cần TARGET_RPS=1..39, TEST_SECONDS=20..120 và RUN_TAG hợp lệ.',
    );
}

// Phân biệt danh sách có hợp đồng JSON hợp lệ với phản hồi 200 chỉ chứa trang lỗi.
const list = (body) =>
    Array.isArray(body?.items) && Number.isFinite(body.total);
const routes = [
    ['categories', '/categories', false, (x) => list(x) && x.items.length > 0],
    ['products', '/products?page=1&pageSize=8', false, list],
    ['search', '/products?page=1&pageSize=8&search=ao', false, list],
    ['shops', '/shops?page=1&pageSize=8', false, list],
    ['cart', '/cart', true, (x) => uuid.test(x?.id) && Array.isArray(x.items)],
    [
        'provinces',
        '/shipping/locations/provinces',
        false,
        (x) => Array.isArray(x) && x.length > 0,
    ],
    [
        'recommend',
        '/recommendation/recommendations?surface=home&pageSize=4',
        false,
        (x) =>
            uuid.test(x?.requestId) &&
            x.items?.length === 4 &&
            !!x.rankingModelVersion,
    ],
    ['profile', '/users/me', true, (x) => uuid.test(x?.data?.id)],
    ['orders', '/orders?page=1&pageSize=8', true, list],
    ['sellerShop', '/seller/shop/profile', true, (x) => uuid.test(x?.shop?.id)],
    [
        'sellerDashboard',
        '/seller/dashboard/overview?range=7d',
        true,
        (x) => x?.range?.key === '7d' && typeof x.kpis?.orderCount === 'number',
    ],
    ['sellerOrders', '/seller/orders?page=1&pageSize=8', true, list],
    [
        'sellerInventory',
        '/products/seller?page=1&pageSize=8',
        true,
        (x) => Array.isArray(x?.items) && Number.isFinite(x.totalItems),
    ],
    [
        'notifications',
        '/notifications?limit=8',
        true,
        (x) =>
            x?.statusCode === 200 &&
            Array.isArray(x.data?.items) &&
            (x.data.nextCursor === null ||
                typeof x.data.nextCursor === 'string'),
    ],
    [
        'copilotList',
        '/seller/ai/copilot/conversations',
        true,
        (x) => Array.isArray(x?.items) && typeof x.hasMore === 'boolean',
    ],
    [
        'imageOverview',
        '/seller/ai/image-optimization/overview',
        true,
        (x) => Number.isFinite(x?.optimizedProducts) && !!x.aiUsage,
    ],
    [
        'sellerWallet',
        '/seller/finance/wallet',
        true,
        (x) =>
            typeof x?.availableBalance === 'string' &&
            Array.isArray(x.transactions),
    ],
    [
        'productDetail',
        null,
        false,
        (x, product) => x?.id === product && Array.isArray(x.variants),
    ],
];

export const options = {
    scenarios: {
        load: {
            executor: 'constant-arrival-rate',
            rate,
            timeUnit: '1s',
            duration: seconds + 's',
            preAllocatedVUs: Math.max(10, rate),
            maxVUs: 40,
            gracefulStop: '5s',
        },
    },
    systemTags: ['status', 'method', 'name', 'scenario', 'error_code'],
    summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
    thresholds: {
        invalid_response: [{ threshold: 'count==0', abortOnFail: true }],
        valid_response: ['rate==1'],
        valid_duration: [
            {
                threshold: 'p(95)<=1000',
                abortOnFail: true,
                delayAbortEval: '15s',
            },
        ],
        dropped_iterations: [{ threshold: 'count==0', abortOnFail: true }],
        measured_requests: ['count==' + rate * seconds],
    },
};

// Thử chuyển JSON nội dung, nhưng người chạy chỉ thấy tên tuyến và trạng thái khi response lỗi.
function bodyOf(response) {
    try {
        return response.json();
    } catch {
        return null;
    }
}

// Gắn quota k6 cho đúng API đã chọn và giữ xác thực Seller riêng trên các tuyến cần đăng nhập.
function readRoute(route, data, phase, session) {
    const [name, configured, needsSeller] = route;
    const headers = {
        'X-Bin-Load-Test-Token': __ENV.BIN_LOAD_TEST_TOKEN,
        'X-Session-Id':
            'b1e0ca00-26a0-4000-' +
            (0x8000 + session).toString(16) +
            '-' +
            runTime,
    };
    if (needsSeller) headers.Authorization = 'Bearer ' + data.token;
    return http.get(origin + (configured ?? '/products/' + data.product), {
        headers,
        tags: { name, phase },
        timeout: '5s',
        redirects: 0,
    });
}

// Chỉ công nhận phản hồi khi Gateway đã áp đúng quota riêng và body đạt hợp đồng của tuyến.
function isValid(response, route, product) {
    return (
        response.status === 200 &&
        Number(response.headers[quotaHeader]) > rate &&
        !!route[3](bodyOf(response), product)
    );
}

// Xác minh hạn mức public, lấy phiên Seller theo luồng chuẩn và thử mỗi API một lần trước khi phát tải.
export function setup() {
    if (
        !/^[0-9a-f]{64}$/.test(__ENV.BIN_LOAD_TEST_TOKEN ?? '') ||
        !__ENV.TEST_EMAIL ||
        !__ENV.TEST_PASSWORD
    ) {
        fail('Thiếu token cửa sổ đo hoặc thông tin tài khoản Seller kiểm thử.');
    }

    const publicProducts = http.get(origin + '/products?page=1&pageSize=8', {
        tags: { name: 'public_quota', phase: 'preflight' },
        timeout: '5s',
        redirects: 0,
    });
    const catalog = bodyOf(publicProducts);
    const product = list(catalog)
        ? catalog.items.find((x) => uuid.test(x?.id))?.id
        : null;
    // Mẫu không có token phải giữ quota public; mã sản phẩm lấy từ chính catalog đang hoạt động.
    if (
        publicProducts.status !== 200 ||
        Number(publicProducts.headers[guestQuotaHeader]) !== 100 ||
        publicProducts.headers[quotaHeader] ||
        !product
    ) {
        fail('Catalog hoặc hạn mức public chưa qua kiểm tra đầu vào.');
    }

    const login = http.post(
        origin + '/auth/login',
        JSON.stringify({
            email: __ENV.TEST_EMAIL,
            password: __ENV.TEST_PASSWORD,
        }),
        {
            headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
            tags: { name: 'seller_login', phase: 'preflight' },
            timeout: '8s',
            redirects: 0,
        },
    );
    const token = bodyOf(login)?.data?.accessToken;
    if (login.status !== 200 || !token)
        fail('Đăng nhập Seller kiểm thử thất bại.');

    const data = { token, product };
    const checks = [];
    for (const route of routes) {
        const response = readRoute(route, data, 'preflight', 0);
        if (!isValid(response, route, product)) {
            fail(
                'Preflight ' +
                    route[0] +
                    ' HTTP ' +
                    response.status +
                    ', quota đo ' +
                    (response.headers[quotaHeader] ?? 'chưa bật'),
            );
        }
        checks.push({
            route: route[0],
            status: response.status,
            quota: Number(response.headers[quotaHeader]),
        });
        // Preflight chạy tuần tự ở khoảng 1 RPS, kể cả khi lượt đo cấu hình tải cao hơn.
        sleep(1);
    }
    console.log(
        JSON.stringify({
            type: 'preflight',
            run: tag,
            at: new Date().toISOString(),
            publicQuota: Number(publicProducts.headers[guestQuotaHeader]),
            checks,
        }),
    );
    return data;
}

// Gửi từng request theo vòng tròn để các mức tải có cùng cơ cấu API.
export default function (data) {
    const iteration = exec.scenario.iterationInTest;
    // k6 có thể vào vòng mới sát mép thời lượng. Chỉ gửi đúng số request đã cam kết.
    if (iteration >= rate * seconds) return;
    const route = routes[iteration % routes.length];
    const session = (Math.floor(iteration / routes.length) % 32) + 1;
    const at = new Date().toISOString();
    const response = readRoute(route, data, 'measure', session);
    measuredRequests.add(1);
    const valid = isValid(response, route, data.product);
    const tags = { name: route[0] };
    validResponse.add(valid, tags);
    failedResponse.add(valid ? 0 : 1, tags);
    if (valid) validDuration.add(response.timings.duration, tags);
    // Nhật ký lưu mã đối chiếu và thời gian, không lưu response body hay credential.
    console.log(
        JSON.stringify({
            type: 'request',
            run: tag,
            i: iteration + 1,
            route: route[0],
            at,
            status: response.status,
            valid,
            durationMs: response.timings.duration,
            quota: Number(response.headers[quotaHeader]) || null,
            requestId: response.headers['X-Request-Id'] ?? null,
        }),
    );
    if (!valid)
        exec.test.abort('Dừng tại ' + route[0] + ' HTTP ' + response.status);
}

// Chỉ xuất chỉ số cần báo cáo; setup_data có thể chứa JWT của Seller.
export function handleSummary(data) {
    const summary = {
        run: tag,
        gateway: origin,
        targetRps: rate,
        targetSeconds: seconds,
        routes: routes.map(([name]) => name),
        metrics: data.metrics,
        state: data.state,
    };
    const text = JSON.stringify(summary, null, 4) + '\n';
    return { [tag + '-summary.json']: text, stdout: text };
}
