// Hợp đồng OpenAPI Forecast công khai dùng chung dưới dạng dữ liệu thuần để các service có thể build độc lập.

const revenuePointSchema = {
    type: 'object',
    required: ['date', 'grossRevenueVnd'],
    properties: {
        date: { type: 'string', format: 'date' },
        grossRevenueVnd: { type: 'string', example: '1200000.00' },
    },
};

const forecastProperties = {
    status: {
        type: 'string',
        enum: ['not_generated', 'insufficient_history', 'ready'],
    },
    cutoffDate: { type: 'string', format: 'date' },
    timezone: { type: 'string', enum: ['Asia/Ho_Chi_Minh'] },
    currency: { type: 'string', enum: ['VND'] },
    historyDays: { type: 'number', nullable: true, minimum: 0, maximum: 180 },
    history: { type: 'array', items: revenuePointSchema, maxItems: 7 },
    forecast: { type: 'array', items: revenuePointSchema, maxItems: 7 },
    totalGrossRevenueVnd: { type: 'string', nullable: true },
    method: {
        type: 'string',
        enum: ['ridge', 'seasonal_naive'],
        nullable: true,
    },
    modelVersion: { type: 'string', enum: ['ridge-v1'] },
    generatedAt: { type: 'string', format: 'date-time', nullable: true },
    reason: {
        type: 'string',
        enum: ['HISTORY_TOO_SHORT', 'NO_RECENT_REVENUE'],
        nullable: true,
    },
};

// Các trường luôn có mặt. Giá trị null biểu diễn snapshot chưa sẵn sàng và tiền VND giữ dạng chuỗi decimal.
export const SELLER_REVENUE_FORECAST_RESPONSE_SCHEMA = {
    type: 'object',
    properties: forecastProperties,
    required: Object.keys(forecastProperties),
};
