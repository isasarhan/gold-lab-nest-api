import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsEnum, IsIn, IsNumber, IsOptional, IsString, Matches, Max,
  MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { Karat } from 'src/modules/order/schema/order.schema';
import { CountMode } from '../factory.constants';

/** The database is in English only: the web app translates codes. */
const CODE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const KARATS = Object.values(Karat);

export class KaratRangeDto {
  @IsIn(KARATS)
  group: Karat;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(1)
  @Max(999.9)
  min: number;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(1)
  @Max(999.9)
  max: number;

  /** Used for gold from outside when no karat is typed. */
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(1)
  @Max(999.9)
  defaultKarat: number;
}

export class UpdateSettingsDto {
  /** All of them together. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(KARATS.length)
  @ArrayUnique(({ group }: KaratRangeDto) => group)
  @ValidateNested({ each: true })
  @Type(() => KaratRangeDto)
  karatRanges?: KaratRangeDto[];

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @Matches(CODE, { each: true })
  @MaxLength(30, { each: true })
  colors?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @Matches(CODE, { each: true })
  @MaxLength(30, { each: true })
  forms?: string[];
}

export class CreateSectionDto {
  @IsString()
  @Matches(CODE)
  @MaxLength(30)
  code: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsString({ each: true })
  lines: string[];

  @IsEnum(CountMode)
  countMode: CountMode;

  @IsBoolean()
  needsWorker: boolean;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsString({ each: true })
  routesTo: string[];

  /** Null: no limit. */
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(100)
  allowedLossPct?: number | null;
}

export class UpdateSectionDto extends PartialType(OmitType(CreateSectionDto, ['code', 'lines', 'routesTo'])) {
  /** Can be empty here: the customer sends gold nowhere. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  routesTo?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
