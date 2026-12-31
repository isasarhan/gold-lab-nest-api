import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';
import { averageFineness, pureMg, toFineness, toGrams, toMg } from 'src/utils/factory-gold';
import { CreateBrokenDto, CreateClosingDto } from './dto/closing.dto';
import { ReverseMovementDto } from './dto/create-movement.dto';
import { GetRecordsFilterDto } from './dto/getAll.dto';
import { CountMode, GoldForm, LineMode, MovementKind, OUTSIDE_KINDS } from './factory.constants';
import { FactoryException } from './factory.exception';
import { Posting, PostingService } from './posting.service';
import { FactoryRulesService, Setup } from './rules.service';
import { Closing, ClosingLine } from './schema/closing.schema';
import { FactorySection } from './schema/factory-section.schema';
import { FactorySetting } from './schema/factory-setting.schema';
import { GoldBalance } from './schema/gold-balance.schema';
import { GoldHolder, GoldMovement } from './schema/gold-movement.schema';

const LOSS: GoldHolder = { section: 'loss', employee: null };

/** جرد, and pieces that broke. */
@Injectable()
export class ClosingService {
  constructor(
    @InjectModel(Closing.name) private readonly model: Model<Closing>,
    @InjectModel(GoldBalance.name) private readonly balances: Model<GoldBalance>,
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
    @InjectModel(FactorySetting.name) private readonly settings: Model<FactorySetting>,
    private readonly posting: PostingService,
    private readonly rules: FactoryRulesService,
  ) {}

  /** What was weighed becomes the balance; the difference goes to the loss account. */
  async create({ requestId, holder: holderDto, lines, reason }: CreateClosingDto, createdBy: Types.ObjectId | null) {
    const setup = await this.rules.setup();
    const section = this.inside(holderDto.section, setup);
    const holder = await this.rules.holder(holderDto, section, { mustWorkThere: false });
    const byKarat = new Map(lines.map((line) => [line.karatGroup, line]));

    const id = await this.posting.inTransaction(undefined, async (session) => {
      const existing = await this.model.findOne({ requestId }).session(session);
      if (existing) return existing.id;
      // Also stops a handover from being saved between reading the balance and saving the count.
      const no = await this.posting.next('lastClosingNo', session);

      const held = await this.balances.find({ ...holder }).session(session).lean();
      const date = new Date();
      const _id = new Types.ObjectId();
      const saved: ClosingLine[] = [];
      const postings: Posting[] = [];
      // Every karat they hold has to be weighed, and gold can turn up that wasn't expected.
      const karats = new Set([...held.filter(({ weightMg, count }) => weightMg || count).map((row) => row.karatGroup), ...byKarat.keys()]);
      for (const karatGroup of karats) {
        const line = byKarat.get(karatGroup);
        const row = held.find((balance) => balance.karatGroup === karatGroup) ?? { weightMg: 0, pureMg: 0, count: 0 };
        if (!line || toMg(line.expected.weight) !== row.weightMg || line.expected.count !== row.count) {
          throw new FactoryException('FACTORY_CLOSING_STALE', `The balance of ${section.code} changed. Check the new amounts and weigh again.`, {
            section: section.code,
          });
        }
        const weighed = { weightMg: toMg(line.weighed.weight), count: line.weighed.count };
        if (section.countMode === CountMode.None && weighed.count) {
          throw new FactoryException('FACTORY_COUNT_NOT_ALLOWED', `${section.code} has no count`, { section: section.code });
        }
        const missing = { weightMg: row.weightMg - weighed.weightMg, count: row.count - weighed.count };
        if ((missing.weightMg < 0 || missing.count !== 0) && !reason) {
          throw new FactoryException('FACTORY_REASON_REQUIRED', 'Write a reason for a gain, or for missing or extra pieces');
        }

        const fineness = row.weightMg ? averageFineness(row.weightMg, row.pureMg) : this.usualFineness(karatGroup, setup);
        const difference = (kind: MovementKind, isLoss: boolean, weightMg: number, count: number): Posting => ({
          requestId: `${requestId}:${postings.length}`, kind, line: lineOf(section, setup), karatGroup, weightMg, count: count || null,
          from: isLoss ? holder : LOSS, to: isLoss ? LOSS : holder, exactCount: true, form: GoldForm.Metal, note: reason, date, createdBy, closingId: _id,
          // A loss leaves with the holder's own karat; a gain comes in with it.
          ...(!isLoss && { fineness }),
        });
        let lossPureMg = 0;
        if (missing.weightMg) {
          postings.push(difference(MovementKind.Loss, missing.weightMg > 0, Math.abs(missing.weightMg), 0));
          const all = missing.weightMg === row.weightMg;
          lossPureMg =
            missing.weightMg > 0
              ? all ? row.pureMg : Math.round((row.pureMg * missing.weightMg) / row.weightMg)
              : -pureMg(-missing.weightMg, fineness);
        }
        if (missing.count) postings.push(difference(MovementKind.CountAdjust, missing.count > 0, 0, Math.abs(missing.count)));
        saved.push({ karatGroup, expected: { weightMg: row.weightMg, count: row.count }, weighed, lossPureMg });
      }

      await this.posting.post(postings, session);
      const setting = await this.settings.findOne({ key: 'factory' }).session(session).lean();
      const [closing] = await this.model.create(
        [{ _id, no, date, ...holder, lines: saved, lastMovementNo: setting!.lastMovementNo, reason, createdBy, requestId }],
        { session },
      );
      return closing.id;
    });
    return this.findOne(id);
  }

  /** Puts the loss back. Only the last count of a holder: the next one started from its result. */
  async reverse(id: string, { requestId, note }: ReverseMovementDto, createdBy: Types.ObjectId | null) {
    await this.posting.inTransaction(undefined, async (session) => {
      const closing = await this.model.findById(id).session(session);
      if (!closing) throw new NotFoundException('Closing count not found');
      if (closing.reversedAt) {
        // The same request again, after a lost connection.
        if (await this.movements.exists({ requestId: `${requestId}:0` }).session(session)) return;
        throw new FactoryException('FACTORY_ALREADY_REVERSED', `Count ${closing.no} is already reversed`, { no: closing.no });
      }
      const { section, employee, no } = closing;
      if (await this.model.exists({ section, employee, reversedAt: null, no: { $gt: no } }).session(session)) {
        throw new FactoryException('FACTORY_NOT_LATEST_CLOSING', 'Only the last count can be reversed', { section });
      }
      // First, so its own movements count as open again.
      await this.model.updateOne({ _id: closing._id }, { reversedAt: new Date() }, { session });
      const movements = await this.movements
        .find({ closingId: closing._id, kind: { $ne: MovementKind.Reversal } })
        .sort({ no: -1 })
        .session(session);
      for (const [index, movement] of movements.entries()) {
        await this.posting.reverse(movement.id, { requestId: `${requestId}:${index}`, note, createdBy, together: true }, session);
      }
    });
    return this.findOne(id);
  }

  /** Broken pieces leave the count. Their weight stays with the holder until it's handed back as scrap. */
  async breakPieces(dto: CreateBrokenDto, createdBy: Types.ObjectId | null) {
    const setup = await this.rules.setup();
    const section = this.inside(dto.holder.section, setup);
    this.rules.checkLine(dto.line, [section], setup);
    const [movement] = await this.posting.post([
      {
        requestId: dto.requestId, kind: MovementKind.CountAdjust, line: dto.line, karatGroup: dto.karatGroup, weightMg: 0,
        count: dto.count, exactCount: true, form: dto.form, batchNo: dto.batchNo, note: dto.reason, date: new Date(), createdBy,
        from: await this.rules.holder(dto.holder, section, { mustWorkThere: false }),
        to: LOSS,
      },
    ]);
    return { no: movement.no };
  }

  async findAll({ page = 1, pageSize = 20, startDate, endDate, section, employee }: GetRecordsFilterDto) {
    const filters = {
      ...((startDate || endDate) && { date: { ...(startDate && { $gte: startDate }), ...(endDate && { $lt: endDate }) } }),
      ...(section && { section }),
      ...(employee && { employee: new Types.ObjectId(employee) }),
    };
    const [data, total] = await Promise.all([
      this.model.find(filters).sort({ no: -1 }).skip((page - 1) * pageSize).limit(pageSize).populate(PEOPLE).lean(),
      this.model.countDocuments(filters),
    ]);
    return { data: data.map(toView), total, page, pages: Math.ceil(total / pageSize) };
  }

  /** When each holder was last counted. */
  async latest() {
    const rows = await this.model.aggregate<{ _id: { section: string; employee: Types.ObjectId | null }; date: Date }>([
      { $match: { reversedAt: null } },
      { $group: { _id: { section: '$section', employee: '$employee' }, date: { $max: '$date' } } },
    ]);
    return rows.map(({ _id, date }) => ({ ..._id, date }));
  }

  private async findOne(id: string) {
    const closing = await this.model.findById(id).populate(PEOPLE).lean();
    if (!closing) throw new NotFoundException('Closing count not found');
    return toView(closing);
  }

  private inside(code: string, setup: Setup) {
    const section = this.rules.section(code, setup);
    if (OUTSIDE_KINDS.includes(section.kind)) {
      throw new FactoryException('FACTORY_NOTHING_TO_CLOSE', `${code} holds no gold`, { section: code });
    }
    return section;
  }

  private usualFineness(karatGroup: Karat, { settings }: Setup) {
    return toFineness(settings.karatRanges.find(({ group }) => group === karatGroup)!.defaultKarat);
  }
}

/** Shared sections: Laser and Gourmet find their loss in their own way, so what's left is wedding rings. */
const lineOf = (section: FactorySection, { lines }: Setup) =>
  section.lines.find((code) => lines.get(code)?.mode === LineMode.Handover) ?? section.lines[0];

const PEOPLE = [
  { path: 'employee', select: 'name' },
  { path: 'createdBy', select: 'name' },
];

const toView = ({ _id, no, date, section, employee, lines, reason, createdBy, reversedAt }: Closing & { _id: Types.ObjectId }) => ({
  _id, no, date, section, employee, reason, createdBy, reversedAt,
  lines: lines.map(({ karatGroup, expected, weighed, lossPureMg }) => ({
    karatGroup,
    expected: { weight: toGrams(expected.weightMg), count: expected.count },
    weighed: { weight: toGrams(weighed.weightMg), count: weighed.count },
    loss: toGrams(expected.weightMg - weighed.weightMg),
    lossPure: toGrams(lossPureMg),
  })),
});
