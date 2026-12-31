import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PostingService } from './posting.service';
import { FactoryLine, FactoryLineSchema } from './schema/factory-line.schema';
import { FactorySection, FactorySectionSchema } from './schema/factory-section.schema';
import { FactorySetting, FactorySettingSchema } from './schema/factory-setting.schema';
import { GoldBalance, GoldBalanceSchema } from './schema/gold-balance.schema';
import { GoldMovement, GoldMovementSchema } from './schema/gold-movement.schema';
import { FactorySetupService } from './setup.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FactoryLine.name, schema: FactoryLineSchema },
      { name: FactorySection.name, schema: FactorySectionSchema },
      { name: FactorySetting.name, schema: FactorySettingSchema },
      { name: GoldBalance.name, schema: GoldBalanceSchema },
      { name: GoldMovement.name, schema: GoldMovementSchema },
    ]),
  ],
  providers: [PostingService, FactorySetupService],
})
export class FactoryModule {}
