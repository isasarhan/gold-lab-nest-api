import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EmployeeModule } from '../employee/employee.module';
import { User, UserSchema } from '../user/schema/user.schema';
import { BalanceReportService } from './balance-report.service';
import { ClosingService } from './closing.service';
import { FactoryController } from './factory.controller';
import { LossReportService } from './loss-report.service';
import { MeltService } from './melt.service';
import { MovementService } from './movement.service';
import { PostingService } from './posting.service';
import { FactoryRulesService } from './rules.service';
import { Closing, ClosingSchema } from './schema/closing.schema';
import { FactoryLine, FactoryLineSchema } from './schema/factory-line.schema';
import { FactorySection, FactorySectionSchema } from './schema/factory-section.schema';
import { FactorySetting, FactorySettingSchema } from './schema/factory-setting.schema';
import { GoldBalance, GoldBalanceSchema } from './schema/gold-balance.schema';
import { GoldMovement, GoldMovementSchema } from './schema/gold-movement.schema';
import { Melt, MeltSchema } from './schema/melt.schema';
import { FactorySettingsService } from './settings.service';
import { FactorySetupService } from './setup.service';

@Module({
  imports: [
    EmployeeModule,
    MongooseModule.forFeature([
      { name: Closing.name, schema: ClosingSchema },
      { name: Melt.name, schema: MeltSchema },
      { name: FactoryLine.name, schema: FactoryLineSchema },
      { name: FactorySection.name, schema: FactorySectionSchema },
      { name: FactorySetting.name, schema: FactorySettingSchema },
      { name: GoldBalance.name, schema: GoldBalanceSchema },
      { name: GoldMovement.name, schema: GoldMovementSchema },
      // For the names of the people who made the entries.
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [FactoryController],
  providers: [PostingService, FactoryRulesService, MovementService, MeltService, ClosingService, BalanceReportService, LossReportService, FactorySettingsService, FactorySetupService],
  exports: [MovementService],
})
export class FactoryModule {}
