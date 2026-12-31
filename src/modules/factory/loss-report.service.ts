import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Employee } from 'src/modules/employee/schema/employee.schema';
import { toGrams } from 'src/utils/factory-gold';
import { GetLossesDto } from './dto/getAll.dto';
import { MovementKind, SectionKind } from './factory.constants';
import { FactorySection } from './schema/factory-section.schema';
import { GoldMovement } from './schema/gold-movement.schema';
import { Melt } from './schema/melt.schema';

interface Amounts {
  receivedMg: number; receivedPureMg: number; lossMg: number; lossPureMg: number; recoveredMg: number; recoveredPureMg: number; count: number;
}
interface Key { line: string; section: string; employee: Types.ObjectId | null }

const NONE: Amounts = { receivedMg: 0, receivedPureMg: 0, lossMg: 0, lossPureMg: 0, recoveredMg: 0, recoveredPureMg: 0, count: 0 };
const MELTING = 'melting';
const LOSS = 'loss';

/** خياس: what was lost, by line, section and worker, against the gold they received. */
@Injectable()
export class LossReportService {
  constructor(
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
    @InjectModel(Melt.name) private readonly melts: Model<Melt>,
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
  ) {}

  async find({ startDate, endDate, line }: GetLossesDto) {
    const period = {
      ...((startDate || endDate) && { date: { ...(startDate && { $gte: startDate }), ...(endDate && { $lt: endDate }) } }),
      ...(line && { line }),
    };
    const sections = new Map((await this.sections.find().sort({ order: 1 }).lean()).map((section) => [section.code, section]));
    const parts = await Promise.all([this.received(period), this.lost(period), this.recovered(period), this.melted(period)]);

    const total = { ...NONE };
    const byLine = new Map<string, Amounts>();
    const bySection = new Map<string, Amounts>();
    const byHolder = new Map<string, Key & Amounts>();
    const add = (sum: Amounts, part: Partial<Amounts>) => {
      for (const field of Object.keys(NONE) as (keyof Amounts)[]) sum[field] += part[field] ?? 0;
      return sum;
    };
    for (const { _id: { line, section, employee = null }, ...amounts } of parts.flat()) {
      const kind = sections.get(section)?.kind;
      // Everything passes through the vault and the finished stock: only their losses say something.
      const part = kind === SectionKind.Production ? amounts : { ...amounts, receivedMg: 0, receivedPureMg: 0 };
      const key = `${line}|${section}|${employee ?? ''}`;
      add(total, part);
      byLine.set(line, add(byLine.get(line) ?? { ...NONE }, part));
      bySection.set(section, add(bySection.get(section) ?? { ...NONE }, part));
      const holder = byHolder.get(key) ?? { line, section, employee, ...NONE };
      add(holder, part);
      byHolder.set(key, holder);
    }

    const people = await this.employees
      .find({ _id: { $in: [...byHolder.values()].flatMap(({ employee }) => (employee ? [employee] : [])) } })
      .select('name')
      .lean();
    const names = new Map(people.map(({ _id, name }) => [String(_id), name]));
    const order = (code: string) => sections.get(code)?.order ?? 0;
    const used = (amounts: Amounts) => Object.keys(NONE).some((field) => amounts[field as keyof Amounts] !== 0);
    const view = (section: string, amounts: Amounts) => {
      const allowedLossPct = sections.get(section)?.allowedLossPct ?? null;
      const amountsView = toView(amounts);
      const { lossPct } = amountsView;
      return { section, ...amountsView, allowedLossPct, overLimit: allowedLossPct !== null && lossPct !== null && lossPct > allowedLossPct };
    };
    // The same gold is received by one section after another, so a total % would mean nothing.
    const { received: _received, lossPct: _lossPct, ...totals } = toView(total);
    return {
      total: totals,
      lines: [...byLine].map(([code, amounts]) => {
        const { received: _r, lossPct: _p, ...view } = toView(amounts);
        return { line: code, ...view };
      }),
      sections: [...bySection].filter(([, amounts]) => used(amounts)).sort(([a], [b]) => order(a) - order(b)).map(([code, amounts]) => view(code, amounts)),
      holders: [...byHolder.values()]
        .filter(used)
        .sort((a, b) => order(a.section) - order(b.section) || b.lossPureMg - a.lossPureMg)
        .map(({ line, section, employee, ...amounts }) => ({
          line, employee: employee && { _id: employee, name: names.get(String(employee)) ?? '' }, ...view(section, amounts),
        })),
    };
  }

  /** Melting is left out: there it's what went into the melts. */
  private received(period: object) {
    return this.movements.aggregate<{ _id: Key } & Partial<Amounts>>([
      {
        $match: {
          ...period, kind: { $in: [MovementKind.Transfer, MovementKind.Opening] }, reversedBy: null, 'to.section': { $ne: MELTING },
        },
      },
      {
        $group: {
          _id: { line: '$line', section: '$to.section', employee: '$to.employee' },
          receivedMg: { $sum: { $cond: [{ $gt: ['$pureInMg', 0] }, '$weightMg', 0] } }, receivedPureMg: { $sum: '$pureInMg' },
        },
      },
    ]);
  }

  /** Closing counts and broken pieces. A gain comes from the loss account, so it's taken off. */
  private lost(period: object) {
    const signed = (field: string) => ({ $sum: { $cond: [{ $eq: ['$to.section', LOSS] }, field, { $multiply: [field, -1] }] } });
    const holder = (field: string) => ({ $cond: [{ $eq: ['$to.section', LOSS] }, `$from.${field}`, `$to.${field}`] });
    return this.movements.aggregate<{ _id: Key } & Partial<Amounts>>([
      { $match: { ...period, kind: { $in: [MovementKind.Loss, MovementKind.CountAdjust] }, reversedBy: null } },
      {
        $group: {
          _id: { line: '$line', section: holder('section'), employee: holder('employee') },
          lossMg: signed('$weightMg'), lossPureMg: signed('$pureMg'), count: signed('$count'),
        },
      },
    ]);
  }

  private recovered(period: object) {
    return this.movements.aggregate<{ _id: Key } & Partial<Amounts>>([
      { $match: { ...period, kind: MovementKind.Recovery, reversedBy: null } },
      {
        $group: {
          _id: { line: '$line', section: '$recoveredFrom', employee: null },
          recoveredMg: { $sum: '$weightMg' }, recoveredPureMg: { $sum: '$pureMg' },
        },
      },
    ]);
  }

  private melted(period: object) {
    return this.melts.aggregate<{ _id: Key } & Partial<Amounts>>([
      { $match: { ...period, reversedAt: null } },
      {
        $group: {
          _id: { line: '$line', section: { $literal: MELTING }, employee: '$employee' },
          receivedMg: { $sum: { $sum: '$inputs.weightMg' } }, receivedPureMg: { $sum: { $sum: '$inputs.pureMg' } },
          lossMg: { $sum: '$lossMg' }, lossPureMg: { $sum: '$lossPureMg' },
        },
      },
    ]);
  }
}

const toView = ({ receivedMg, receivedPureMg, lossMg, lossPureMg, recoveredMg, recoveredPureMg, count }: Amounts) => ({
  received: { weight: toGrams(receivedMg), pure: toGrams(receivedPureMg) },
  loss: { weight: toGrams(lossMg), pure: toGrams(lossPureMg) },
  recovered: { weight: toGrams(recoveredMg), pure: toGrams(recoveredPureMg) },
  /** Pure gold that is really gone. */
  net: toGrams(lossPureMg - recoveredPureMg),
  /** Pure gold lost per 100 g received, before what was recovered. Null when nothing was received. */
  lossPct: receivedPureMg ? Math.round((lossPureMg / receivedPureMg) * 100_000) / 1000 : null,
  count,
});
