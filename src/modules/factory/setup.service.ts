import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DEFAULT_LINES, DEFAULT_SECTIONS, DEFAULT_SETTINGS } from './factory.defaults';
import { FactoryLine } from './schema/factory-line.schema';
import { FactorySection } from './schema/factory-section.schema';
import { FactorySetting } from './schema/factory-setting.schema';

@Injectable()
export class FactorySetupService implements OnApplicationBootstrap {
  constructor(
    @InjectModel(FactoryLine.name) private readonly lines: Model<FactoryLine>,
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(FactorySetting.name) private readonly settings: Model<FactorySetting>,
  ) {}

  onApplicationBootstrap() {
    return this.addMissing();
  }

  /** Adds the default lines, sections and settings that don't exist yet. Never changes existing ones. */
  async addMissing() {
    // The unique indexes stop two servers that start together from adding the same code twice.
    await Promise.all([this.lines.init(), this.sections.init(), this.settings.init()]);
    await this.ignoringDuplicates(() =>
      this.lines.bulkWrite(DEFAULT_LINES.map((line, order) => upsert({ code: line.code }, { ...line, order }))),
    );
    await this.ignoringDuplicates(() =>
      this.sections.bulkWrite(DEFAULT_SECTIONS.map((section, order) => upsert({ code: section.code }, { ...section, order }))),
    );
    await this.ignoringDuplicates(() => this.settings.bulkWrite([upsert({ key: 'factory' }, DEFAULT_SETTINGS)]));
  }

  private async ignoringDuplicates(write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      if (error?.code !== 11000) throw error;
      // Another server added some of them first: this time they are found.
      await write();
    }
  }
}

const upsert = (filter: object, defaults: object) => ({
  updateOne: { filter, update: { $setOnInsert: { ...defaults, ...('code' in filter && { active: true }) } }, upsert: true },
});
