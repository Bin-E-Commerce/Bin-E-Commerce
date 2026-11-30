// Kiểm tra truy vấn doanh thu Order trên PostgreSQL demo bằng fixture luôn được rollback.
// Đối chiếu từng ngày, KPI và ranh giới shop qua cùng repository production.
require('reflect-metadata');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const dist = process.cwd() + '/dist/services/order-service/src';
const { Order } = require(dist + '/database/order/entities/order.entity');
const { OrderItem } = require(
    dist + '/database/order/entities/order-item.entity',
);
const { OrderReturnRequest } = require(
    dist + '/database/returns/entities/order-return-request.entity',
);
const { SellerDashboardOrderRepository } = require(
    dist +
        '/modules/order/infrastructure/repositories/dashboard/seller-dashboard-order.repository',
);

// Dựng ca hoàn một dòng qua giao năm và dùng một transaction để không để lại đơn test.
async function checkRevenue() {
    if (
        process.env.FORECAST_DEMO_FIXTURE !== 'true' ||
        process.env.POSTGRES_HOST !== 'postgres' ||
        process.env.POSTGRES_DB !== 'bin_ecommerce_order_forecast_demo'
    ) {
        throw new Error(
            'Chỉ chạy kiểm chứng trên database Order của Forecast demo.',
        );
    }
    const data = await new DataSource({
        type: 'postgres',
        host: process.env.POSTGRES_HOST,
        username: process.env.POSTGRES_USER,
        password: process.env.POSTGRES_PASSWORD,
        database: process.env.POSTGRES_DB,
        entities: [dist + '/**/*.entity.js'],
        extra: { connectionTimeoutMillis: 3500 },
    }).initialize();
    const query = data.createQueryRunner();
    try {
        await query.connect();
        await query.startTransaction();
        await query.query("SET LOCAL statement_timeout = '6s'");
        // Dùng cột mặc định từ đơn giả lập đã seed để fixture luôn khớp schema Order hiện hành.
        const [seedOrder] = await query.query(
            'SELECT id FROM orders ORDER BY id LIMIT 1',
        );
        const [seedItem] = await query.query(
            'SELECT id FROM order_items ORDER BY id LIMIT 1',
        );
        assert(
            seedOrder && seedItem,
            'Hãy seed shop demo trước khi chạy kiểm chứng.',
        );
        const shopA = randomUUID();
        const shopB = randomUUID();
        // Gắn khóa riêng và thời điểm chính xác để phân biệt cả đơn hủy lẫn biên ngày.
        const order = async (created, status, fulfillment) => {
            const id = randomUUID();
            await query.query(
                `INSERT INTO orders
                SELECT (jsonb_populate_record(
                    NULL::orders,
                    to_jsonb(o) || jsonb_build_object(
                        'id', $1::uuid, 'order_number', $2::text,
                        'owner_id', 'forecast-audit', 'idempotency_key', $1::text,
                        'request_fingerprint', $1::text, 'created_at', $3::timestamptz,
                        'completed_at', $3::timestamptz, 'status', $4::text,
                        'fulfillment_status', $5::text, 'payment_status', 'PAID'
                    )
                )).* FROM orders o WHERE id = $6`,
                [
                    id,
                    id.replaceAll('-', '').slice(0, 24),
                    created,
                    status,
                    fulfillment,
                    seedOrder.id,
                ],
            );
            return id;
        };
        // Tạo dòng theo shop và giữ nguyên phần lẻ để chấm chính xác sau hoàn tiền.
        const line = async (orderId, shop, amount) => {
            const id = randomUUID();
            await query.query(
                `INSERT INTO order_items
                SELECT (jsonb_populate_record(
                    NULL::order_items,
                    to_jsonb(i) || jsonb_build_object(
                        'id', $1::uuid, 'order_id', $2::uuid, 'seller_shop_id', $3::uuid,
                        'quantity', 1, 'unit_price', $4::numeric, 'line_total', $4::numeric
                    )
                )).* FROM order_items i WHERE id = $5`,
                [id, orderId, shop, amount, seedItem.id],
            );
            return id;
        };
        const beforeMidnight = await order(
            '2025-12-31T16:59:59Z',
            'CONFIRMED',
            'COMPLETED',
        );
        const returned = await line(beforeMidnight, shopA, '100.10');
        await line(beforeMidnight, shopA, '200.20');
        await line(beforeMidnight, shopB, '300.30');
        const afterMidnight = await order(
            '2025-12-31T17:00:00Z',
            'CONFIRMED',
            'COMPLETED',
        );
        await line(afterMidnight, shopA, '400.40');
        await line(
            await order('2026-01-01T17:00:00Z', 'CONFIRMED', 'COMPLETED'),
            shopA,
            '500.50',
        );
        await line(
            await order('2025-12-31T11:00:00Z', 'CANCELLED', 'CANCELLED'),
            shopA,
            '600.60',
        );
        await line(
            await order('2025-12-31T13:00:00Z', 'CONFIRMED', 'TO_SHIP'),
            shopA,
            '700.70',
        );
        const audit = new SellerDashboardOrderRepository(
            query.manager.getRepository(Order),
            query.manager.getRepository(OrderItem),
            query.manager.getRepository(OrderReturnRequest),
        );
        const dates = { fromDate: '2025-12-31', toDate: '2026-01-02' };
        const range = {
            from: new Date('2025-12-30T17:00:00Z'),
            to: new Date('2026-01-01T17:00:00Z'),
        };
        // Mọi lượt đọc dùng cùng connection transaction để chỉ nhìn fixture vừa dựng.
        const read = async () => {
            const forecast = await audit.getRevenueSeries(shopA, dates);
            const dashboard = await audit.getRevenueTrend(shopA, range);
            const summary = await audit.getSummary(shopA, range);
            const otherShop = await audit.getRevenueSeries(shopB, dates);
            assert.deepEqual(
                dashboard.map((r) => [r.date, r.grossRevenue.toFixed(2)]),
                forecast.points.map((r) => [r.date, r.grossRevenueVnd]),
            );
            assert.deepEqual(otherShop.points, [
                { date: '2025-12-31', grossRevenueVnd: '300.30' },
            ]);
            return { forecast: forecast.points, summary: summary.grossRevenue };
        };
        const baseline = await read();
        assert.deepEqual(baseline.forecast, [
            { date: '2025-12-31', grossRevenueVnd: '300.30' },
            { date: '2026-01-01', grossRevenueVnd: '400.40' },
        ]);
        await query.query(
            `INSERT INTO order_return_requests
                (id, order_id, owner_id, shop_id, item_ids, status, reason)
            VALUES
                ($1, $2, 'forecast-audit', $3, jsonb_build_array($4::text), 'REFUND_PENDING', 'OTHER')`,
            [randomUUID(), beforeMidnight, shopA, returned],
        );
        // Hoàn một phần: mất đúng một dòng, dòng cùng shop và shop khác vẫn được tính.
        const pending = await read();
        assert.equal(pending.forecast[0].grossRevenueVnd, '200.20');
        await query.query(
            "UPDATE order_return_requests SET status = 'REFUNDED' WHERE order_id = $1",
            [beforeMidnight],
        );
        const settled = await read();
        assert.deepEqual(settled, {
            forecast: [
                { date: '2025-12-31', grossRevenueVnd: '200.20' },
                { date: '2026-01-01', grossRevenueVnd: '400.40' },
            ],
            summary: 600.6,
        });
        console.log(
            'PASS: biên nửa đêm qua năm, đơn hủy/chưa xong, hai shop và hoàn tiền một dòng.',
        );
    } finally {
        if (query.isTransactionActive) await query.rollbackTransaction();
        await query.release();
        await data.destroy();
    }
}
checkRevenue().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
