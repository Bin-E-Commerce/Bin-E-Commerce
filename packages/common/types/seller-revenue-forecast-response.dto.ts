// Contract OpenAPI công khai dùng chung giữa Gateway và Seller. Tiền VND luôn là chuỗi decimal.

import { ApiProperty } from '@nestjs/swagger';

// Một điểm doanh thu thực tế hoặc một điểm dự báo mang cùng đơn vị VND.
export class SellerRevenueForecastPointDto {
    @ApiProperty({ type: String, format: 'date' })
    date!: string;

    @ApiProperty({ type: String, example: '1200000.00' })
    grossRevenueVnd!: string;
}

// Các trường nullable đi cùng trạng thái để frontend phân biệt chưa tạo và thiếu lịch sử.
export class SellerRevenueForecastResponseDto {
    @ApiProperty({ enum: ['not_generated', 'insufficient_history', 'ready'] })
    status!: 'not_generated' | 'insufficient_history' | 'ready';

    @ApiProperty({ type: String, format: 'date' })
    cutoffDate!: string;

    @ApiProperty({ enum: ['Asia/Ho_Chi_Minh'] })
    timezone!: 'Asia/Ho_Chi_Minh';

    @ApiProperty({ enum: ['VND'] })
    currency!: 'VND';

    @ApiProperty({ type: Number, nullable: true, minimum: 0, maximum: 180 })
    historyDays!: number | null;

    @ApiProperty({ type: [SellerRevenueForecastPointDto], maxItems: 7 })
    history!: SellerRevenueForecastPointDto[];

    @ApiProperty({ type: [SellerRevenueForecastPointDto], maxItems: 7 })
    forecast!: SellerRevenueForecastPointDto[];

    @ApiProperty({ type: String, nullable: true })
    totalGrossRevenueVnd!: string | null;

    @ApiProperty({ enum: ['ridge', 'seasonal_naive'], nullable: true })
    method!: 'ridge' | 'seasonal_naive' | null;

    @ApiProperty({ enum: ['ridge-v1'] })
    modelVersion!: 'ridge-v1';

    @ApiProperty({ type: String, format: 'date-time', nullable: true })
    generatedAt!: string | null;

    @ApiProperty({
        enum: ['HISTORY_TOO_SHORT', 'NO_RECENT_REVENUE'],
        nullable: true,
    })
    reason!: 'HISTORY_TOO_SHORT' | 'NO_RECENT_REVENUE' | null;
}
