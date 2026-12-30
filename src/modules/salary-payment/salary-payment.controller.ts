import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Role } from '../user/schema/user.schema';
import { CreateSalaryPaymentDto } from './dto/create.dto';
import { GetSalaryPaymentsFilterDto } from './dto/getAll.dto';
import { UpdateSalaryPaymentDto } from './dto/update.dto';
import { SalaryPaymentService } from './salary-payment.service';

@Controller('salary-payment')
export class SalaryPaymentController {
  constructor(private readonly service: SalaryPaymentService) {}

  @Post('add')
  @Roles(Role.Admin, Role.Manager)
  create(@Body() dto: CreateSalaryPaymentDto) {
    return this.service.create(dto);
  }

  @Get()
  @Roles(Role.Admin, Role.Manager, Role.Moderator)
  findAll(@Query() args: GetSalaryPaymentsFilterDto) {
    return this.service.findAll(this.service.filter(args), args.page, args.pageSize);
  }

  @Put(':id')
  @Roles(Role.Admin, Role.Manager)
  update(@Param('id') id: string, @Body() dto: UpdateSalaryPaymentDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.Admin, Role.Manager)
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
