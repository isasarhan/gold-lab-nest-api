import { PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsMongoId, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Pagination } from 'src/common/types/filter';
import { Karat } from 'src/modules/order/schema/order.schema';
import { MovementKind } from '../factory.constants';

export class GetMovementsFilterDto extends Pagination {
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startDate?: Date;

  /** Not included: send the end of the last day. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endDate?: Date;

  @IsOptional()
  @IsString()
  line?: string;

  /** Given or received by this section. */
  @IsOptional()
  @IsString()
  section?: string;

  @IsOptional()
  @IsMongoId()
  employee?: string;

  @IsOptional()
  @IsEnum(Karat)
  karatGroup?: Karat;

  @IsOptional()
  @IsEnum(MovementKind)
  kind?: MovementKind;

  /** Exact, to continue a batch. Use `searchTerm` to search. */
  @IsOptional()
  @IsString()
  batchNo?: string;
}

export class GetBalancesFilterDto {
  /** Only the gold that belongs to this line. */
  @IsOptional()
  @IsString()
  line?: string;
}

export class GetContentsDto {
  @IsString()
  @IsNotEmpty()
  section: string;
}

/** Melts and closing counts. */
export class GetRecordsFilterDto extends PickType(GetMovementsFilterDto, [
  'page', 'pageSize', 'startDate', 'endDate', 'line', 'section', 'employee',
]) {}

export class GetLossesDto extends PickType(GetMovementsFilterDto, ['startDate', 'endDate', 'line']) {}
