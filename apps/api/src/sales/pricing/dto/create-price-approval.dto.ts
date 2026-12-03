import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsPositive, IsUUID, Length, Min } from 'class-validator';

/**
 * Files an exceptional-discount approval request against a below-`base_price` order line (§47,
 * §50). Order-first: the line already exists (`order_items.is_exceptional_discount = true`), frozen
 * at checkout — the server derives `requestedPrice`/`minPriceAtRequest`/`maxPriceAtRequest` from
 * that row, never from the client (§50). `reason` is the one legitimately client-supplied field.
 *
 * `requestedPrice` is accepted only as an optional cross-check: when present it MUST equal the
 * order line's frozen `unit_price_snapshot`, otherwise the request is rejected (§92 / test P10) —
 * it is never used as the authority.
 */
export class CreatePriceApprovalDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'The order_items.id of the below-minimum line.' })
  @IsUUID()
  orderItemId!: string;

  @ApiProperty({ type: String, minLength: 3, maxLength: 500, description: 'Why the exceptional discount is being requested.' })
  @Length(3, 500)
  reason!: string;

  @ApiPropertyOptional({ type: Number, minimum: 0, description: 'Optional cross-check; must equal the order line price if provided.' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  requestedPrice?: number;

  @ApiPropertyOptional({
    type: Number,
    minimum: 0,
    description:
      'Proposes a different price for the line (no earlier rejection is required), validated the same way checkout validates a negotiated price (max price ceiling, tenant hard floor). Below base_price a request is filed at that price (201). If it takes an exceptional line to base_price or above, the price is saved and nothing is filed (200, price_updated). 409 while a request for the line is pending. Omit to file against the price already on the line.',
  })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  newPrice?: number;
}
