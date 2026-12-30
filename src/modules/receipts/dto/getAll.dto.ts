import { Transform } from "class-transformer";
import { IsDate, IsEmail, IsMongoId, IsOptional, IsString } from "class-validator";
import { Pagination } from "src/common/types/filter";

export class GetPaymentsFilterDto extends Pagination{
    @IsMongoId()
    @IsOptional()
    customer:string    

    @IsString()
    @IsOptional()
    invoiceNb?: string

    @IsDate()
    @Transform(({ value }) => new Date(value))
    @IsOptional()
    startDate?: Date
    
    @IsDate()
    @Transform(({ value }) => new Date(value))
    @IsOptional()
    endDate?: Date
}