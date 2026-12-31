import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Role } from '../user/schema/user.schema';
import { CreateExpenseDto } from './dto/create.dto';
import { GetExpensesFilterDto } from './dto/getAll.dto';
import { UpdateExpenseDto } from './dto/update.dto';
import { ExpenseService } from './expense.service';

@Controller('expenses')
export class ExpenseController {
  constructor(private readonly service: ExpenseService) {}

  @Post('add')
  @Roles(Role.Admin, Role.Manager)
  create(@Body() dto: CreateExpenseDto) {
    return this.service.create(dto);
  }

  @Get()
  @Roles(Role.Admin, Role.Manager, Role.Moderator)
  findAll(@Query() args: GetExpensesFilterDto) {
    return this.service.findAll(this.service.filter(args), args.page, args.pageSize);
  }

  @Get(':id')
  @Roles(Role.Admin, Role.Manager, Role.Moderator)
  findOne(@Param('id') id: string) {
    return this.service.findOne(id);
  }

  @Put(':id')
  @Roles(Role.Admin, Role.Manager)
  update(@Param('id') id: string, @Body() dto: UpdateExpenseDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.Admin, Role.Manager)
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
