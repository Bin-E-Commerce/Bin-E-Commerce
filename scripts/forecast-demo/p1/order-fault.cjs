// Fixture chỉ chạy trong mạng Docker demo để Order trả 503 ba lần đầu cho riêng shop B.

const { createServer } = require('node:http');

const shopB = '50000000-0000-4000-8000-000000000002';
const route = '/api/v1/internal/orders/seller-revenue-series';
let shopBRequests = 0;

// Chỉ xử lý API lịch sử cố định. Với request hợp lệ, giữ nguyên dữ liệu của Order và chỉ ghi log số lần gọi.
// Giới hạn ba lỗi của B để lượt retry riêng tiếp theo đi qua Order, AI và Redis thật.
async function handleRequest(request, response) {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/health') {
        response.writeHead(200).end();
        return;
    }
    if (request.method !== 'GET' || url.pathname !== route) {
        response.writeHead(404).end();
        return;
    }

    const shopId = url.searchParams.get('shopId');
    const injected = shopId === shopB && ++shopBRequests <= 3;
    console.log(JSON.stringify({ shopId, injected }));
    if (injected) {
        response.writeHead(503).end();
        return;
    }

    try {
        const target = new URL(route, 'http://order-service:3011');
        target.search = url.search;
        const upstream = await fetch(target, {
            headers: {
                'x-internal-service-token':
                    request.headers['x-internal-service-token'],
                'x-request-id': request.headers['x-request-id'],
            },
            signal: AbortSignal.timeout(1_800),
        });
        const body = await upstream.text();
        response
            .writeHead(upstream.status, {
                'content-type': 'application/json',
            })
            .end(body);
    } catch {
        response.writeHead(503).end();
    }
}

createServer(handleRequest).listen(3993, '0.0.0.0');
