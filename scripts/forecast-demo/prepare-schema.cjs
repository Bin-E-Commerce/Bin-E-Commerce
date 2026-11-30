// Chuẩn bị schema Seller và Product trống theo entity hiện hành trong bộ demo cô lập.
// Các migration của hai service này giả định đã có schema cơ sở.
require('reflect-metadata');

const { join } = require('node:path');
const { DataSource } = require('typeorm');

const schemaFolders = {
    forecast_seller: 'seller-service',
    forecast_product: 'product-service',
};

// Chỉ chuẩn bị schema dành riêng cho demo rồi đóng kết nối, kể cả khi tạo schema thất bại.
async function prepareSchema() {
    const database = process.env.POSTGRES_DB;
    const service = schemaFolders[database];
    if (
        process.env.FORECAST_DEMO_FIXTURE !== 'true' ||
        process.env.POSTGRES_HOST !== 'postgres' ||
        !service
    ) {
        throw new Error(
            'Chỉ khởi tạo database Seller/Product của Forecast demo.',
        );
    }

    const folder = join(process.cwd(), 'dist/services', service, 'src');
    const db = new DataSource({
        type: 'postgres',
        host: process.env.POSTGRES_HOST,
        username: process.env.POSTGRES_USER,
        password: process.env.POSTGRES_PASSWORD,
        database,
        entities: [join(folder, '**/*.entity.js')],
        migrations: [join(folder, 'database/migrations/*.js')],
    });

    await db.initialize();
    try {
        // Entity tạo trạng thái schema hiện tại. Chỉ đánh dấu các migration đã có hiệu lực trên database demo.
        await db.synchronize();
        await db.runMigrations({ fake: true });
        console.log(`Schema demo của ${service} đã sẵn sàng.`);
    } finally {
        await db.destroy();
    }
}

prepareSchema().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
