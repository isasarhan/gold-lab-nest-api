import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { Employee } from 'src/modules/employee/schema/employee.schema';
import { Karat } from 'src/modules/order/schema/order.schema';
import { averageFineness, toGrams, toKarat } from 'src/utils/factory-gold';
import { OUTSIDE_KINDS } from './factory.constants';
import { FactorySection } from './schema/factory-section.schema';
import { GoldBalance } from './schema/gold-balance.schema';
import { GoldMovement } from './schema/gold-movement.schema';

interface Amounts { weightMg: number; pureMg: number; count: number }
interface Row extends Amounts { section: string; employee: Types.ObjectId | null; karatGroup: Karat }

const TOTALS = { weightMg: { $sum: '$sides.weightMg' }, pureMg: { $sum: '$sides.pureMg' }, count: { $sum: '$sides.count' } };
const NOT_EMPTY = { $match: { $or: [{ weightMg: { $ne: 0 } }, { pureMg: { $ne: 0 } }, { count: { $ne: 0 } }] } };

/** Every movement as two rows: what it took from the giver and what it gave to the receiver. */
const BOTH_SIDES: PipelineStage[] = [
  {
    $project: {
      line: 1, karatGroup: 1, form: 1, color: 1,
      sides: [
        {
          section: '$from.section', employee: '$from.employee', weightMg: { $multiply: ['$weightMg', -1] },
          pureMg: { $multiply: ['$pureOutMg', -1] }, count: { $multiply: ['$countOut', -1] },
        },
        { section: '$to.section', employee: '$to.employee', weightMg: '$weightMg', pureMg: '$pureInMg', count: '$countIn' },
      ],
    },
  },
  { $unwind: '$sides' },
];

@Injectable()
export class BalanceReportService {
  constructor(
    @InjectModel(GoldBalance.name) private readonly balances: Model<GoldBalance>,
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
  ) {}

  /** Who holds what now. For one line it's added up from the movements marked with that line. */
  async findAll(line?: string) {
    const rows: Row[] = line ? await this.fromMovements(line) : await this.balances.find().lean();
    const filled = rows.filter(({ weightMg, pureMg, count }) => weightMg || pureMg || count);
    const ids = filled.flatMap(({ employee }) => (employee ? [employee] : []));
    const people = await this.employees.find({ _id: { $in: ids } }).select('name').lean();
    const names = new Map(people.map(({ _id, name }) => [String(_id), name]));
    return filled.map(({ section, employee, karatGroup, ...amounts }) => ({
      section,
      employee: employee && { _id: employee, name: names.get(String(employee)) ?? '' },
      karatGroup,
      ...toView(amounts),
    }));
  }

  /** What one section holds, by line, description and color. From the labels, so it's a guide and not a balance. */
  async contents(section: string) {
    const rows = await this.movements.aggregate<Amounts & { _id: { line: string; karatGroup: Karat; form: string; color: string | null } }>([
      { $match: { $or: [{ 'from.section': section }, { 'to.section': section }] } },
      ...BOTH_SIDES,
      { $match: { 'sides.section': section } },
      { $group: { _id: { line: '$line', karatGroup: '$karatGroup', form: '$form', color: '$color' }, ...TOTALS } },
      NOT_EMPTY,
      { $sort: { '_id.karatGroup': 1, weightMg: -1 } },
    ]);
    return rows.map(({ _id, ...amounts }) => ({ ..._id, ...toView(amounts) }));
  }

  /** Adds up every movement again and lists the balances that don't match. Should always be empty. */
  async integrity() {
    const [expected, stored] = await Promise.all([this.fromMovements(), this.balances.find().lean()]);
    const key = ({ section, employee, karatGroup }: Row) => `${section}|${employee ?? ''}|${karatGroup}`;
    const amounts = ({ weightMg, pureMg, count }: Amounts) => ({ weightMg, pureMg, count });
    const none: Amounts = { weightMg: 0, pureMg: 0, count: 0 };
    const expectedByKey = new Map(expected.map((row) => [key(row), row]));
    const storedByKey = new Map((stored as Row[]).map((row) => [key(row), row]));

    const differences = [...new Set([...expectedByKey.keys(), ...storedByKey.keys()])].flatMap((id) => {
      const should = amounts(expectedByKey.get(id) ?? none);
      const is = amounts(storedByKey.get(id) ?? none);
      const same = should.weightMg === is.weightMg && should.pureMg === is.pureMg && should.count === is.count;
      const { section, employee, karatGroup } = (expectedByKey.get(id) ?? storedByKey.get(id))!;
      return same ? [] : [{ section, employee, karatGroup, expected: toView(should), stored: toView(is) }];
    });
    return { ok: differences.length === 0, differences };
  }

  private async fromMovements(line?: string): Promise<Row[]> {
    // The sections without a balance: outside, and the loss account.
    const outside = await this.sections.find({ kind: { $in: OUTSIDE_KINDS } }).distinct('code');
    const rows = await this.movements.aggregate<Amounts & { _id: Omit<Row, keyof Amounts> }>([
      ...(line ? [{ $match: { line } }] : []),
      ...BOTH_SIDES,
      // An opening balance has no giver.
      { $match: { 'sides.section': { $exists: true, $nin: [null, ...outside] } } },
      { $group: { _id: { section: '$sides.section', employee: '$sides.employee', karatGroup: '$karatGroup' }, ...TOTALS } },
    ]);
    return rows.map(({ _id, ...amounts }) => ({ ..._id, employee: _id.employee ?? null, ...amounts }));
  }
}

const toView = ({ weightMg, pureMg, count }: Amounts) => ({
  weight: toGrams(weightMg),
  pure: toGrams(pureMg),
  karat: toKarat(averageFineness(weightMg, pureMg)),
  count,
});
