import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsBoolean, IsEmail, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateEmployeeDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  position?: string;

  /** Empty is saved as null, so several employees can have no phone. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsOptional()
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsNumber()
  salary?: number

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  sections?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
