import { ApiProperty } from '@nestjs/swagger';

/**
 * The `200` answer of `POST /price-approvals` (ADR-0022, amendment of 2026-12-03): `newPrice` took a line that was an
 * exceptional discount out of that band, so the price was saved and no approval request was filed. Carries no floor price.
 */
export class PriceUpdatedResponseDto {
  @ApiProperty({ type: String, enum: ['price_updated'] })
  outcome!: 'price_updated';

  @ApiProperty({ type: String, format: 'uuid' })
  orderId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  orderItemId!: string;

  @ApiProperty({ type: Number })
  unitPrice!: number;

  @ApiProperty({ type: Number })
  lineTotal!: number;

  @ApiProperty({ type: Number, description: "The order's recomputed total." })
  orderTotal!: number;
}
