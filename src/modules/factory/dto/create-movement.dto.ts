import { PickType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayNotEmpty, IsArray, IsDate, IsEnum, IsInt, IsMongoId, IsNotEmpty, IsNumber, IsOptional, IsPositive,
  IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { Karat } from 'src/modules/order/schema/order.schema';

/** An empty text is saved as "nothing". */
const Trimmed = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value));

export class HolderDto {
  @IsString()
  @IsNotEmpty()
  section: string;

  @IsOptional()
  @IsMongoId()
  employee?: string;
}

/** What was weighed: the part shared by handovers and the opening balance. */
export class GoldDto {
  @IsString()
  @IsNotEmpty()
  line: string;

  /** Grams, to the milligram. */
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  @Max(1_000_000)
  weight: number;

  /** Can be left out when the exact karat says it. */
  @IsOptional()
  @IsEnum(Karat)
  karatGroup?: Karat;

  /** Exact karat, such as 746.5. Only for gold that comes from outside. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(1)
  @Max(999.9)
  karat?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  count?: number;

  @IsString()
  @IsNotEmpty()
  form: string;

  @Trimmed()
  @IsOptional()
  @IsString()
  color?: string;

  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  batchNo?: string;

  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateMovementDto extends GoldDto {
  /** Made once per form, so sending it twice saves once. */
  @IsUUID()
  requestId: string;

  /** Now, when left out. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  date?: Date;

  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  from: HolderDto;

  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  to: HolderDto;
}

export class OpeningItemDto extends GoldDto {
  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  to: HolderDto;
}

export class CreateOpeningDto extends PickType(CreateMovementDto, ['requestId', 'date']) {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OpeningItemDto)
  items: OpeningItemDto[];
}

export class ReverseMovementDto {
  @IsUUID()
  requestId: string;

  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
