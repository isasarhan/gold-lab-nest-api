import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { averageFineness, pureMg, toGrams, toKarat, toMg } from 'src/utils/factory-gold';
import { ReverseMovementDto } from './dto/create-movement.dto';
import { GetRecordsFilterDto } from './dto/getAll.dto';
import { CreateMeltDto } from './dto/melt.dto';
import { GoldForm, MovementKind } from './factory.constants';
import { FactoryException } from './factory.exception';
import { Posting, PostingService } from './posting.service';
import { FactoryRulesService, Setup } from './rules.service';
import { GoldMovement } from './schema/gold-movement.schema';
import { Melt } from './schema/melt.schema';

const MELTING = 'melting';
/** Where gold can come from and go to in a melt. */
const PLACES = ['vault', MELTING];

/** Test results differ a little. A bigger gain of pure gold than 0.5% needs an explanation. */
const PURE_GAIN_TOLERANCE = 0.005;

@Injectable()
export class MeltService {
  constructor(
    @InjectModel(Melt.name) private readonly model: Model<Melt>,
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
    private readonly posting: PostingService,
    private readonly rules: FactoryRulesService,
  ) {}

  async create(dto: CreateMeltDto, createdBy: Types.ObjectId | null) {
    const setup = await this.rules.setup();
    const { line, requestId, batchNo = null, note = null } = dto;
    const melting = this.rules.section(MELTING, setup);
    this.rules.checkLine(line, [melting], setup);
    const date = this.rules.date(dto.date);
    const melter = dto.employee
      ? await this.rules.holder({ section: MELTING, employee: dto.employee }, melting, { mustWorkThere: true })
      : null;

    const _id = new Types.ObjectId();
    const shared = { kind: MovementKind.Melt, meltId: _id, date, createdBy };
    const inputs: Posting[] = [];
    for (const [index, input] of dto.inputs.entries()) {
      const section = this.place(input.from.section, setup);
      inputs.push({
        ...shared,
        ...this.rules.gold({ ...input, line, batchNo: batchNo ?? undefined }, [section], setup),
        karatGroup: this.rules.requireGroup(input),
        requestId: `${requestId}:in:${index}`,
        from: await this.rules.holder(input.from, section, { mustWorkThere: false }),
        to: null,
      });
    }

    const to = this.place(dto.output.to.section, setup);
    const metal = { ...dto.output, line, form: GoldForm.Metal, batchNo: batchNo ?? undefined, note: note ?? undefined };
    const output: Posting & { fineness: number } = {
      ...shared,
      ...this.rules.gold(metal, [to], setup),
      ...this.rules.karat(metal, setup),
      requestId: `${requestId}:out`,
      from: null,
      to: await this.rules.holder(dto.output.to, to, { mustWorkThere: true }),
    };

    const id = await this.posting.inTransaction(undefined, async (session) => {
      const existing = await this.model.findOne({ requestId }).session(session);
      if (existing) return existing.id;

      const no = await this.posting.next('lastMeltNo', session);
      const taken = await this.posting.post(inputs, session);
      const pureIn = taken.reduce((sum, movement) => sum + movement.pureOutMg, 0);
      const weightIn = taken.reduce((sum, movement) => sum + movement.weightMg, 0);
      const alloyMg = toMg(dto.alloy);
      const pureOut = pureMg(output.weightMg, output.fineness);
      const lossMg = weightIn + alloyMg - output.weightMg;
      const lossPureMg = pureIn - pureOut;
      if ((lossMg < 0 || -lossPureMg > pureIn * PURE_GAIN_TOLERANCE) && !note) {
        throw new FactoryException('FACTORY_REASON_REQUIRED', 'More gold came out than went in: write the reason in the note');
      }
      await this.posting.post([output], session);
      const [melt] = await this.model.create(
        [{
          _id, no, date, line, employee: melter?.employee ?? null, alloyMg, lossMg, lossPureMg, batchNo, note, createdBy, requestId,
          inputs: taken.map(({ from, karatGroup, form, color, weightMg, pureOutMg, count }) => ({
            section: from!.section, karatGroup, form, color, weightMg, pureMg: pureOutMg, count,
          })),
          output: {
            ...output.to, karatGroup: output.karatGroup, fineness: output.fineness, color: output.color, weightMg: output.weightMg, pureMg: pureOut,
          },
        }],
        { session },
      );
      return melt.id;
    });
    return this.findOne(id);
  }

  async reverse(id: string, { requestId, note }: ReverseMovementDto, createdBy: Types.ObjectId | null) {
    await this.posting.inTransaction(undefined, async (session) => {
      const melt = await this.model.findById(id).session(session);
      if (!melt) throw new NotFoundException('Melt not found');
      if (melt.reversedAt) {
        // The same request again, after a lost connection.
        if (await this.movements.exists({ requestId: `${requestId}:0` }).session(session)) return;
        throw new FactoryException('FACTORY_ALREADY_REVERSED', `Melt ${melt.no} is already reversed`, { no: melt.no });
      }
      // Newest first: the new metal is taken back before the old gold returns.
      const movements = await this.movements.find({ meltId: melt._id, kind: MovementKind.Melt }).sort({ no: -1 }).session(session);
      for (const [index, movement] of movements.entries()) {
        await this.posting.reverse(movement.id, { requestId: `${requestId}:${index}`, note, createdBy, together: true }, session);
      }
      await this.model.updateOne({ _id: melt._id }, { reversedAt: new Date() }, { session });
    });
    return this.findOne(id);
  }

  async findAll({ page = 1, pageSize = 20, startDate, endDate, line }: GetRecordsFilterDto) {
    const filters = {
      ...((startDate || endDate) && { date: { ...(startDate && { $gte: startDate }), ...(endDate && { $lt: endDate }) } }),
      ...(line && { line }),
    };
    const [data, total] = await Promise.all([
      this.model.find(filters).sort({ date: -1, no: -1 }).skip((page - 1) * pageSize).limit(pageSize).populate(PEOPLE).lean(),
      this.model.countDocuments(filters),
    ]);
    return { data: data.map(toView), total, page, pages: Math.ceil(total / pageSize) };
  }

  private async findOne(id: string) {
    const melt = await this.model.findById(id).populate(PEOPLE).lean();
    if (!melt) throw new NotFoundException('Melt not found');
    return toView(melt);
  }

  private place(code: string, setup: Setup) {
    const section = this.rules.section(code, setup);
    if (!PLACES.includes(code)) {
      throw new FactoryException('FACTORY_ROUTE_NOT_ALLOWED', `Melting uses gold from the vault or from melting, not ${code}`, {
        from: code,
        to: MELTING,
      });
    }
    return section;
  }
}

const PEOPLE = [
  { path: 'employee', select: 'name' },
  { path: 'output.employee', select: 'name' },
  { path: 'createdBy', select: 'name' },
];

const toView = ({ inputs, output, alloyMg, lossMg, lossPureMg, ...melt }: Melt & { _id: Types.ObjectId }) => {
  const { _id, no, date, line, employee, batchNo, note, createdBy, reversedAt } = melt;
  const pureIn = inputs.reduce((sum, input) => sum + input.pureMg, 0);
  const weightIn = inputs.reduce((sum, input) => sum + input.weightMg, 0);
  return {
    _id, no, date, line, employee, batchNo, note, createdBy, reversedAt,
    inputs: inputs.map(({ weightMg, pureMg, ...input }) => ({
      ...input, weight: toGrams(weightMg), pure: toGrams(pureMg), karat: toKarat(averageFineness(weightMg, pureMg)),
    })),
    weightIn: toGrams(weightIn),
    alloy: toGrams(alloyMg),
    expectedKarat: toKarat(averageFineness(weightIn + alloyMg, pureIn)),
    output: {
      section: output.section, employee: output.employee, karatGroup: output.karatGroup, color: output.color,
      weight: toGrams(output.weightMg), pure: toGrams(output.pureMg), karat: toKarat(output.fineness),
    },
    loss: toGrams(lossMg),
    lossPure: toGrams(lossPureMg),
  };
};
