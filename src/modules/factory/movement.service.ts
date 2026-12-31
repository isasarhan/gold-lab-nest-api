import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { toGrams, toKarat } from 'src/utils/factory-gold';
import { escapeRegex } from 'src/utils/escape-regex';
import { CreateRecoveryDto } from './dto/closing.dto';
import { CreateMovementDto, CreateOpeningDto, ReverseMovementDto } from './dto/create-movement.dto';
import { GetMovementsFilterDto } from './dto/getAll.dto';
import { GoldForm, LineMode, OUTSIDE_KINDS, MovementKind, SectionKind } from './factory.constants';
import { FactoryException } from './factory.exception';
import { Posting, PostingService } from './posting.service';
import { FactoryRulesService } from './rules.service';
import { GoldMovement } from './schema/gold-movement.schema';

/** Checks that a handover makes sense in the factory. PostingService then checks and saves the gold. */
@Injectable()
export class MovementService {
  constructor(
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
    private readonly posting: PostingService,
    private readonly rules: FactoryRulesService,
  ) {}

  async create(dto: CreateMovementDto, createdBy: Types.ObjectId | null) {
    const setup = await this.rules.setup();
    const from = this.rules.section(dto.from.section, setup);
    const to = this.rules.section(dto.to.section, setup);
    if (!to.active || !from.routesTo.includes(to.code)) {
      throw new FactoryException('FACTORY_ROUTE_NOT_ALLOWED', `Gold can't go from ${from.code} to ${to.code}`, {
        from: from.code,
        to: to.code,
      });
    }
    const line = this.rules.checkLine(dto.line, [from, to], setup);
    // Laser and Gourmet work through jobs, which know what was given and what came back.
    if (line.mode !== LineMode.Handover && [from, to].some(({ kind }) => kind === SectionKind.Production)) {
      throw new FactoryException('FACTORY_LINE_NOT_READY', `${line.code} work isn't recorded as handovers`, { line: line.code });
    }

    const fromOutside = from.kind === SectionKind.External;
    if (!fromOutside && dto.karat !== undefined) {
      throw new FactoryException('FACTORY_KARAT_NOT_ALLOWED', 'Gold inside the factory keeps the karat of its giver');
    }
    const [saved] = await this.posting.post([
      {
        ...this.rules.gold(dto, [from, to], setup),
        ...(fromOutside ? this.rules.karat(dto, setup) : { karatGroup: this.rules.requireGroup(dto) }),
        requestId: dto.requestId,
        kind: MovementKind.Transfer,
        // Someone who left, or moved to another section, can still hand back what they hold.
        from: await this.rules.holder(dto.from, from, { mustWorkThere: false }),
        to: await this.rules.holder(dto.to, to, { mustWorkThere: true }),
        date: this.rules.date(dto.date),
        createdBy,
      },
    ]);
    return this.findOne(saved.id);
  }

  /** The gold weighed on the first day: one entry per worker or section, saved together. */
  async open(dto: CreateOpeningDto, createdBy: Types.ObjectId | null) {
    const setup = await this.rules.setup();
    if (setup.settings.goLiveDate) {
      throw new FactoryException('FACTORY_ALREADY_LIVE', 'The opening balance is closed since go-live');
    }
    const date = this.rules.date(dto.date);
    const postings: Posting[] = [];
    for (const [index, item] of dto.items.entries()) {
      const to = this.rules.section(item.to.section, setup);
      if (to.kind === SectionKind.External || to.kind === SectionKind.Loss) {
        throw new FactoryException('FACTORY_ROUTE_NOT_ALLOWED', `${to.code} can't hold gold`, { from: 'opening', to: to.code });
      }
      this.rules.checkLine(item.line, [to], setup);
      postings.push({
        ...this.rules.gold(item, [to], setup),
        ...this.rules.karat(item, setup),
        requestId: `${dto.requestId}:${index}`,
        kind: MovementKind.Opening,
        from: null,
        to: await this.rules.holder(item.to, to, { mustWorkThere: true }),
        date,
        createdBy,
      });
    }
    const saved = await this.posting.post(postings);
    return { count: saved.length };
  }

  /** Gold got back from dust and floor sweepings. It lowers the loss of the section it came from. */
  async recover({ section, ...dto }: CreateRecoveryDto, createdBy: Types.ObjectId | null) {
    const setup = await this.rules.setup();
    const from = this.rules.section(section, setup);
    if (OUTSIDE_KINDS.includes(from.kind)) {
      throw new FactoryException('FACTORY_ROUTE_NOT_ALLOWED', `Dust can't come from ${section}`, { from: section, to: 'vault' });
    }
    const metal = { ...dto, form: GoldForm.Metal };
    const [saved] = await this.posting.post([
      {
        ...this.rules.gold(metal, [this.rules.section('vault', setup), from], setup),
        ...this.rules.karat(metal, setup),
        requestId: dto.requestId,
        kind: MovementKind.Recovery,
        from: { section: 'loss', employee: null },
        to: { section: 'vault', employee: null },
        recoveredFrom: section,
        date: this.rules.date(dto.date),
        createdBy,
      },
    ]);
    return this.findOne(saved.id);
  }

  async reverse(id: string, { requestId, note }: ReverseMovementDto, createdBy: Types.ObjectId | null) {
    const reversal = await this.posting.reverse(id, { requestId, note, createdBy });
    if (!reversal) throw new NotFoundException('Movement not found');
    return this.findOne(reversal.id);
  }

  async findAll({ page = 1, pageSize = 20, ...args }: GetMovementsFilterDto) {
    const filters = this.filter(args);
    const [data, total] = await Promise.all([
      this.movements
        .find(filters)
        // `no` keeps the order the same on every page.
        .sort({ date: -1, no: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .populate(PEOPLE)
        .lean<PopulatedMovement[]>(),
      this.movements.countDocuments(filters),
    ]);
    return { data: data.map(toView), total, page, pages: Math.ceil(total / pageSize) };
  }

  private async findOne(id: string) {
    const movement = await this.movements.findById(id).populate(PEOPLE).lean<PopulatedMovement>();
    if (!movement) throw new NotFoundException('Movement not found');
    return toView(movement);
  }

  private filter({ startDate, endDate, line, section, employee, karatGroup, kind, batchNo, searchTerm }: GetMovementsFilterDto) {
    const search = searchTerm?.trim();
    // Both on the same side: gold this worker had in this section.
    const side = (name: 'from' | 'to') => ({
      ...(section && { [`${name}.section`]: section }),
      ...(employee && { [`${name}.employee`]: new Types.ObjectId(employee) }),
    });
    const and: FilterQuery<GoldMovement>[] = [];
    if (section || employee) and.push({ $or: [side('from'), side('to')] });
    if (search) {
      const text = { $regex: escapeRegex(search), $options: 'i' };
      and.push({ $or: [{ batchNo: text }, { note: text }, ...(/^\d+$/.test(search) ? [{ no: Number(search) }] : [])] });
    }
    return {
      ...((startDate || endDate) && { date: { ...(startDate && { $gte: startDate }), ...(endDate && { $lt: endDate }) } }),
      ...(line && { line }),
      ...(karatGroup && { karatGroup }),
      ...(kind && { kind }),
      ...(batchNo && { batchNo }),
      ...(and.length && { $and: and }),
    } as FilterQuery<GoldMovement>;
  }
}

type Person = { _id: Types.ObjectId; name: string } | null;
type PopulatedHolder = { section: string; employee: Person } | null;
type PopulatedMovement = Omit<GoldMovement, 'from' | 'to' | 'createdBy'> & {
  _id: Types.ObjectId;
  from: PopulatedHolder;
  to: PopulatedHolder;
  createdBy: Person;
};

const PEOPLE = [
  { path: 'from.employee', select: 'name' },
  { path: 'to.employee', select: 'name' },
  { path: 'createdBy', select: 'name' },
];

/** Grams and karats for the web app, instead of the whole numbers in the database. */
const toView = (movement: PopulatedMovement) => {
  const { _id, no, kind, from, to, line, karatGroup, count, form, color, batchNo, note, date, createdBy } = movement;
  return {
    _id, no, kind, from, to, line, karatGroup, count, form, color, batchNo, note, date, createdBy,
    weight: toGrams(movement.weightMg),
    karat: toKarat(movement.fineness),
    pure: toGrams(movement.pureMg),
    reversalOf: movement.reversalOf ?? null,
    reversedBy: movement.reversedBy ?? null,
    meltId: movement.meltId ?? null,
    closingId: movement.closingId ?? null,
    recoveredFrom: movement.recoveredFrom ?? null,
  };
};
