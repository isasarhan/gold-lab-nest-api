import { IsEmail, IsIn, IsOptional, IsString } from "class-validator";
import { Pagination } from "src/common/types/filter";

export class GetEmployeeFilterDto extends Pagination {

    @IsEmail()
    @IsOptional()
    name: string

    @IsOptional()
    email: string

    @IsOptional()
    phone: string

    /** A factory section code: only the people who work there. */
    @IsString()
    @IsOptional()
    section?: string

    @IsIn(['true', 'false'])
    @IsOptional()
    active?: 'true' | 'false'

}
