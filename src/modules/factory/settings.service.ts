import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CreateSectionDto, UpdateSectionDto, UpdateSettingsDto } from './dto/settings.dto';
import { GoldForm, SectionKind } from './factory.constants';
import { FactoryException } from './factory.exception';
import { PostingService } from './posting.service';
import { FactoryRulesService, Setup } from './rules.service';
import { FactorySection } from './schema/factory-section.schema';
import { FactorySetting } from './schema/factory-setting.schema';
import { GoldBalance } from './schema/gold-balance.schema';

/** Used by name in the code (melts, the recovery of Gourmet filings). */
const ALWAYS_ACTIVE = ['melting', 'gourmet-dust'];

const PUBLIC_FIELDS = 'karatRanges colors forms goLiveDate';

/** Changes to how the factory works, by an admin. */
@Injectable()
export class FactorySettingsService {
  constructor(
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(FactorySetting.name) private readonly settings: Model<FactorySetting>,
    @InjectModel(GoldBalance.name) private readonly balances: Model<GoldBalance>,
    private readonly posting: PostingService,
    private readonly rules: FactoryRulesService,
  ) {}

  find() {
    return this.settings.findOne({ key: 'factory' }).select(PUBLIC_FIELDS);
  }

  async update({ karatRanges, colors, forms }: UpdateSettingsDto) {
    if (karatRanges) this.checkRanges(karatRanges);
    // The built-in ones have rules of their own, such as the count of rings.
    const missing = forms && Object.values(GoldForm).find((form) => !forms.includes(form));
    if (missing) throw new FactoryException('FACTORY_VALUE_FIXED', `${missing} can't be removed`, { value: missing });
    return this.settings
      .findOneAndUpdate(
        { key: 'factory' },
        { $set: { ...(karatRanges && { karatRanges }), ...(colors && { colors }), ...(forms && { forms }) } },
        { new: true },
      )
      .select(PUBLIC_FIELDS);
  }

  findSections(all: boolean) {
    return this.sections.find(all ? {} : { active: true }).sort({ order: 1 });
  }

  async createSection(dto: CreateSectionDto) {
    const setup = await this.rules.setup();
    if (setup.sections.has(dto.code)) throw new FactoryException('FACTORY_SECTION_EXISTS', `${dto.code} already exists`, { section: dto.code });
    this.checkRoutes(dto.code, dto.routesTo, setup);
    for (const line of dto.lines) this.rules.checkLine(line, [], setup);

    return this.posting.inTransaction(undefined, async (session) => {
      const last = await this.sections.findOne().sort({ order: -1 }).session(session).lean();
      const [section] = await this.sections.create(
        [{ ...dto, kind: SectionKind.Production, active: true, order: (last?.order ?? 0) + 1 }],
        { session },
      );
      // Work starts from the vault. Other sections can be connected in the settings.
      await this.sections.updateOne({ code: 'vault' }, { $addToSet: { routesTo: dto.code } }, { session });
      return section;
    });
  }

  async updateSection(code: string, dto: UpdateSectionDto) {
    const setup = await this.rules.setup();
    const section = this.rules.section(code, setup);
    if (dto.routesTo) this.checkRoutes(code, dto.routesTo, setup);

    const changes = (field: 'active' | 'countMode' | 'needsWorker') => dto[field] !== undefined && dto[field] !== section[field];
    const outside = [SectionKind.External, SectionKind.Loss].includes(section.kind);
    if (
      ((changes('active') || changes('countMode') || changes('needsWorker')) && section.kind !== SectionKind.Production) ||
      (changes('active') && ALWAYS_ACTIVE.includes(code)) ||
      (outside && dto.allowedLossPct != null)
    ) {
      throw new FactoryException('FACTORY_SECTION_FIXED', `This can't be changed for ${code}`, { section: code });
    }

    return this.posting.inTransaction(undefined, async (session) => {
      if (changes('active') || changes('countMode') || changes('needsWorker')) {
        // Waits for a handover that is being saved, so gold can't arrive in between.
        await this.settings.updateOne({ key: 'factory' }, { $inc: { sectionChanges: 1 } }, { session });
        const held = await this.balances
          .exists({ section: code, $or: [{ weightMg: { $ne: 0 } }, { count: { $ne: 0 } }] })
          .session(session);
        if (held) throw new FactoryException('FACTORY_SECTION_IN_USE', `${code} still holds gold`, { section: code });
      }
      return this.sections.findOneAndUpdate({ code }, { $set: dto }, { new: true, session });
    });
  }

  private checkRoutes(code: string, routesTo: string[], setup: Setup) {
    for (const to of routesTo) {
      const { kind } = this.rules.section(to, setup);
      if (to === code || kind === SectionKind.Loss || to === 'receiving') {
        throw new FactoryException('FACTORY_ROUTE_NOT_ALLOWED', `Gold can't go from ${code} to ${to}`, { from: code, to });
      }
    }
  }

  private checkRanges(ranges: NonNullable<UpdateSettingsDto['karatRanges']>) {
    const sorted = [...ranges].sort((a, b) => a.min - b.min);
    const wrong = sorted.find(
      ({ min, max, defaultKarat }, index) =>
        min > max || defaultKarat < min || defaultKarat > max || (index > 0 && sorted[index - 1].max >= min),
    );
    if (wrong) {
      throw new FactoryException('FACTORY_KARAT_RANGE_INVALID', `Check the range of ${wrong.group}`, { group: wrong.group });
    }
  }
}
