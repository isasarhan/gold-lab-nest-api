import { OmitType, PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsMongoId, IsNotEmpty, IsNumber, IsOptional, Max, Min, ValidateNested } from 'class-validator';
import { CreateMovementDto, GoldDto, HolderDto } from './create-movement.dto';

export class MeltInputDto extends OmitType(GoldDto, ['line', 'karat', 'batchNo', 'note']) {
  /** The vault, or whoever has it in melting. */
  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  from: HolderDto;
}

export class MeltOutputDto extends PickType(GoldDto, ['weight', 'karatGroup', 'karat', 'color']) {
  @ValidateNested()
  @Type(() => HolderDto)
  @IsNotEmpty()
  to: HolderDto;
}

export class CreateMeltDto extends PickType(CreateMovementDto, ['requestId', 'date', 'line', 'batchNo', 'note']) {
  @IsOptional()
  @IsMongoId()
  employee?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MeltInputDto)
  inputs: MeltInputDto[];

  /** Grams of metal without gold that were added. */
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(1_000_000)
  alloy: number;

  @ValidateNested()
  @Type(() => MeltOutputDto)
  @IsNotEmpty()
  output: MeltOutputDto;
}
