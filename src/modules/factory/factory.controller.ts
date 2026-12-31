import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RequestWithUser } from 'src/common/types/request-with-user';
import { Role } from '../user/schema/user.schema';
import { BalanceReportService } from './balance-report.service';
import { ClosingService } from './closing.service';
import { CreateBrokenDto, CreateClosingDto, CreateRecoveryDto } from './dto/closing.dto';
import { CreateMovementDto, CreateOpeningDto, ReverseMovementDto } from './dto/create-movement.dto';
import { GetBalancesFilterDto, GetContentsDto, GetLossesDto, GetMovementsFilterDto, GetRecordsFilterDto } from './dto/getAll.dto';
import { CreateMeltDto } from './dto/melt.dto';
import { LossReportService } from './loss-report.service';
import { MeltService } from './melt.service';
import { MovementService } from './movement.service';
import { FactoryLine } from './schema/factory-line.schema';
import { FactorySection } from './schema/factory-section.schema';
import { FactorySetting } from './schema/factory-setting.schema';

/** Reading is for admins, managers (the accountant) and moderators. A method's own @Roles replaces this one. */
@Controller('factory')
@Roles(Role.Admin, Role.Manager, Role.Moderator)
export class FactoryController {
  constructor(
    @InjectModel(FactoryLine.name) private readonly lines: Model<FactoryLine>,
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(FactorySetting.name) private readonly settings: Model<FactorySetting>,
    private readonly movements: MovementService,
    private readonly melts: MeltService,
    private readonly closings: ClosingService,
    private readonly balances: BalanceReportService,
    private readonly losses: LossReportService,
  ) {}

  @Get('lines')
  findLines() {
    return this.lines.find({ active: true }).sort({ order: 1 });
  }

  @Get('sections')
  findSections() {
    return this.sections.find({ active: true }).sort({ order: 1 });
  }

  @Get('settings')
  findSettings() {
    return this.settings.findOne({ key: 'factory' }).select('karatRanges colors forms goLiveDate');
  }

  @Get('balances')
  findBalances(@Query() { line }: GetBalancesFilterDto) {
    return this.balances.findAll(line);
  }

  @Get('contents')
  findContents(@Query() { section }: GetContentsDto) {
    return this.balances.contents(section);
  }

  @Get('movements')
  findMovements(@Query() args: GetMovementsFilterDto) {
    return this.movements.findAll(args);
  }

  @Post('movements/add')
  @Roles(Role.Admin, Role.Manager)
  create(@Body() dto: CreateMovementDto, @Req() request: RequestWithUser) {
    return this.movements.create(dto, userId(request));
  }

  @Post('movements/:id/reverse')
  @Roles(Role.Admin, Role.Manager)
  reverse(@Param('id') id: string, @Body() dto: ReverseMovementDto, @Req() request: RequestWithUser) {
    return this.movements.reverse(id, dto, userId(request));
  }

  @Post('movements/broken')
  @Roles(Role.Admin, Role.Manager)
  breakPieces(@Body() dto: CreateBrokenDto, @Req() request: RequestWithUser) {
    return this.closings.breakPieces(dto, userId(request));
  }

  @Post('recoveries/add')
  @Roles(Role.Admin, Role.Manager)
  recover(@Body() dto: CreateRecoveryDto, @Req() request: RequestWithUser) {
    return this.movements.recover(dto, userId(request));
  }

  @Get('reports/losses')
  findLosses(@Query() args: GetLossesDto) {
    return this.losses.find(args);
  }

  @Get('melts')
  findMelts(@Query() args: GetRecordsFilterDto) {
    return this.melts.findAll(args);
  }

  @Post('melts/add')
  @Roles(Role.Admin, Role.Manager)
  melt(@Body() dto: CreateMeltDto, @Req() request: RequestWithUser) {
    return this.melts.create(dto, userId(request));
  }

  @Post('melts/:id/reverse')
  @Roles(Role.Admin, Role.Manager)
  reverseMelt(@Param('id') id: string, @Body() dto: ReverseMovementDto, @Req() request: RequestWithUser) {
    return this.melts.reverse(id, dto, userId(request));
  }

  @Get('closings')
  findClosings(@Query() args: GetRecordsFilterDto) {
    return this.closings.findAll(args);
  }

  @Get('closings/latest')
  findLatestClosings() {
    return this.closings.latest();
  }

  @Post('closings/add')
  @Roles(Role.Admin, Role.Manager)
  close(@Body() dto: CreateClosingDto, @Req() request: RequestWithUser) {
    return this.closings.create(dto, userId(request));
  }

  @Post('closings/:id/reverse')
  @Roles(Role.Admin, Role.Manager)
  reverseClosing(@Param('id') id: string, @Body() dto: ReverseMovementDto, @Req() request: RequestWithUser) {
    return this.closings.reverse(id, dto, userId(request));
  }

  @Post('opening')
  @Roles(Role.Admin)
  open(@Body() dto: CreateOpeningDto, @Req() request: RequestWithUser) {
    return this.movements.open(dto, userId(request));
  }

  @Get('integrity')
  @Roles(Role.Admin)
  integrity() {
    return this.balances.integrity();
  }
}

const userId = ({ user }: RequestWithUser) => (user as { _id: Types.ObjectId } | null | undefined)?._id ?? null;
