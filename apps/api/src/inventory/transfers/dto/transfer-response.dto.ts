import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TransferItemResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  productVariantId!: string;

  /** Resolved server-side (`ProductVariantsLookupRepository.findByIds`) — `GAP-VARIANT-LIST`
   * resolved for this one narrow case. Falls back to omission only if the variant row is somehow
   * unresolvable (should not happen — FK restrict prevents hard deletion). */
  @ApiPropertyOptional({ type: String })
  productName?: string;

  @ApiPropertyOptional({ type: String })
  sku?: string;

  @ApiProperty({ type: Number })
  quantityRequested!: number;

  @ApiProperty({ type: Number })
  quantityDispatched!: number;

  @ApiProperty({ type: Number })
  quantityReceived!: number;

  /** Derived, never stored — database.md#inventory-transfers-and-in-transit-stock: "in transit" is
   * SUM(dispatched - received) over open transfer items, not a second balance bucket. */
  @ApiProperty({ type: Number })
  quantityInTransit!: number;
}

export class TransferResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  /** Human-readable sequence — `${sourceWarehouse.code}-${sourceLocation.code}-NNN`. `null` when the reader cannot see the
   * source location (ADR-0044 V-B/E2: the code embeds the source warehouse and location codes). */
  @ApiProperty({ type: String, nullable: true })
  code!: string | null;

  /** ADR-0044 V-B / P-A: `null` when the reader cannot see this end (the counterpart is masked, never revealed). */
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sourceLocationId!: string | null;

  /** ADR-0044 V-B / P-A: `null` when the reader cannot see this end. */
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  destinationLocationId!: string | null;

  @ApiProperty({ type: String })
  status!: string;

  /** `null` for a destination-only reader (ADR-0044 V-B). */
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  requestedBy!: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  approvedBy?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  dispatchedBy?: string;

  @ApiPropertyOptional({ type: String })
  notes?: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  approvedAt?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  dispatchedAt?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  receivedAt?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  cancelledAt?: string;

  @ApiProperty({ type: [TransferItemResponseDto] })
  items!: TransferItemResponseDto[];
}
