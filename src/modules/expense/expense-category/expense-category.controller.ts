import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Role } from '../../user/schema/user.schema';
import { CreateExpenseCategoryDto } from './dto/create.dto';
import { UpdateExpenseCategoryDto } from './dto/update.dto';
import { ExpenseCategoryService } from './expense-category.service';

@Controller('expense-categories')
export class ExpenseCategoryController {
  constructor(private readonly service: ExpenseCategoryService) {}

  @Post('add')
  @Roles(Role.Admin, Role.Manager)
  create(@Body() dto: CreateExpenseCategoryDto) {
    return this.service.create(dto);
  }

  @Get()
  @Roles(Role.Admin, Role.Manager, Role.Moderator)
  findAll() {
    return this.service.findAll();
  }

  @Put(':id')
  @Roles(Role.Admin, Role.Manager)
  update(@Param('id') id: string, @Body() dto: UpdateExpenseCategoryDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.Admin, Role.Manager)
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
