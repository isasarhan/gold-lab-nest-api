import { PickType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty, ArrayUnique, IsArray, IsEnum, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min,
  ValidateNested,
} from 'class-validator';
import { Karat } from 'src/modules/order/schema/order.schema';
import { COUNTED_FORMS } from '../factory.constants';
import { CreateMovementDto, HolderDto } from './create-movement.dto';

export class CountedGoldDto {
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(1_000_000)
  weight: number;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  count: number;
}

export class ClosingLineDto {
  @IsEnum(Karat)
  karatGroup: Karat;

  /** What the screen showed: refused if it changed in the meantime. */
  @ValidateNested()
  @Type(() => CountedGoldDto)
  @IsNotEmpty()
  expected: CountedGoldDto;

  @ValidateNested()
  @Type(() => CountedGoldDto)
  @IsNotEmpty()
  weighed: CountedGoldDto;
}

export class CreateClosingDto {
  @IsUUID()
  requestId: string;

  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  holder: HolderDto;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique(({ karatGroup }: ClosingLineDto) => karatGroup)
  @ValidateNested({ each: true })
  @Type(() => ClosingLineDto)
  lines: ClosingLineDto[];

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CreateBrokenDto extends PickType(CreateMovementDto, ['requestId', 'line', 'batchNo']) {
  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  holder: HolderDto;

  @IsEnum(Karat)
  karatGroup: Karat;

  @IsIn(COUNTED_FORMS)
  form: string;

  @IsInt()
  @Min(1)
  count: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class CreateRecoveryDto extends PickType(CreateMovementDto, ['requestId', 'date', 'line', 'weight', 'karatGroup', 'karat', 'note']) {
  /** The section the dust came from. */
  @IsString()
  @IsNotEmpty()
  section: string;
}

