import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, HydratedDocument, Model, Types } from 'mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';
import { averageFineness, pureMg as pureOf, toGrams } from 'src/utils/factory-gold';
import { CountMode, MovementKind, OUTSIDE_KINDS } from './factory.constants';
import { FactoryException } from './factory.exception';
import { Closing } from './schema/closing.schema';
import { FactorySection } from './schema/factory-section.schema';
import { FactorySetting } from './schema/factory-setting.schema';
import { GoldBalance } from './schema/gold-balance.schema';
import { GoldHolder, GoldMovement } from './schema/gold-movement.schema';

export interface Posting {
  requestId: string;
  kind: MovementKind;
  from: GoldHolder | null;
  to: GoldHolder | null;
  line: string;
  karatGroup: Karat;
  /** Needed when the gold comes from outside. Otherwise the giver's average is used. */
  fineness?: number;
  weightMg: number;
  count?: number | null;
  form: string;
  color?: string | null;
  batchNo?: string | null;
  note?: string | null;
  date: Date;
  createdBy: Types.ObjectId | null;
  /** The giver must have all of `count`, even where pieces are normally made (broken and missing pieces). */
  exactCount?: boolean;
  meltId?: Types.ObjectId;
  closingId?: Types.ObjectId;
  recoveredFrom?: string;
}

export interface Reversal extends Pick<Posting, 'requestId' | 'note' | 'createdBy'> {
  /** The whole melt or closing count is being reversed, not only this movement. */
  together?: boolean;
}

type Movement = HydratedDocument<GoldMovement>;
type Held = Pick<GoldBalance, 'weightMg' | 'pureMg' | 'count'>;
interface Change { weightMg: number; pureMg: number; count: number }

/** The purest gold there is. */
const MAX_FINENESS = 999_900;

/**
 * The only code that writes gold movements and balances, always together in one transaction.
 * It keeps the numbers right; whether a handover makes sense (routes, workers) is checked in MovementService.
 */
@Injectable()
export class PostingService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
    @InjectModel(GoldBalance.name) private readonly balances: Model<GoldBalance>,
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(FactorySetting.name) private readonly settings: Model<FactorySetting>,
    @InjectModel(Closing.name) private readonly closings: Model<Closing>,
  ) {}

  /** Saves all of them or none. Pass a session to make them part of a larger transaction. */
  async post(postings: Posting[], session?: ClientSession): Promise<Movement[]> {
    return this.inTransaction(session, async (current) => {
      const saved: Movement[] = [];
      for (const posting of postings) saved.push(await this.postOne(posting, current));
      return saved;
    });
  }

  /** Cancels a movement with an opposite one. Refused if the receiver doesn't have the gold any more. */
  async reverse(
    id: string,
    { requestId, note, createdBy, together = false }: Reversal,
    session?: ClientSession,
  ): Promise<Movement | null> {
    return this.inTransaction(session, async (current) => {
      const existing = await this.movements.findOne({ requestId }).session(current);
      if (existing) return existing;
      const no = await this.nextNo(current);

      const original = await this.movements.findById(id).session(current);
      if (!original) return null;
      if (original.kind === MovementKind.Reversal) {
        throw new FactoryException('FACTORY_CANNOT_REVERSE', 'A reversal cannot be reversed. Enter the movement again.');
      }
      if (original.reversedBy) {
        throw new FactoryException('FACTORY_ALREADY_REVERSED', `Movement ${original.no} is already reversed`, { no: original.no });
      }

      if (!together && original.meltId) throw new FactoryException('FACTORY_PART_OF_MELT', 'Reverse the whole melt instead');
      if (!together && original.closingId) {
        throw new FactoryException('FACTORY_PART_OF_CLOSING', 'Reverse the closing count instead');
      }
      for (const holder of [original.from, original.to]) if (holder) await this.requireNotCounted(holder, original.no, current);

      const { from, to, line, karatGroup, fineness, weightMg, pureMg, count, form, color, batchNo } = original;
      const sections = await this.sectionsOf([from, to], current);
      let pureOutMg = 0;
      if (to && holdsGold(sections.get(to.section))) {
        const held = await this.held(to, karatGroup, current);
        this.requireGold(to, karatGroup, held, weightMg, original.countIn);
        pureOutMg = pureToTakeBack(held, weightMg, original.pureInMg);
        await this.change(to, karatGroup, { weightMg: -weightMg, pureMg: -pureOutMg, count: -original.countIn }, current);
      }
      if (from && holdsGold(sections.get(from.section))) {
        await this.change(from, karatGroup, { weightMg, pureMg: original.pureOutMg, count: original.countOut }, current);
      }

      const [reversal] = await this.movements.create(
        [{
          no, requestId, note, createdBy, kind: MovementKind.Reversal, from: to, to: from, line, karatGroup, fineness,
          weightMg, pureMg, pureOutMg, pureInMg: original.pureOutMg,
          count, countOut: original.countIn, countIn: original.countOut,
          form, color, batchNo, date: new Date(), reversalOf: original._id,
          meltId: original.meltId, closingId: original.closingId, recoveredFrom: original.recoveredFrom,
        }],
        { session: current },
      );
      await this.movements.updateOne({ _id: original._id }, { reversedBy: reversal._id }, { session: current });
      return reversal;
    });
  }

  private async postOne({ exactCount, ...posting }: Posting, session: ClientSession): Promise<Movement> {
    const existing = await this.movements.findOne({ requestId: posting.requestId }).session(session);
    if (existing) return existing;
    // Before reading any balance: of two postings at the same time, one fails here and starts again,
    // and then sees what the other saved.
    const no = await this.nextNo(session);

    const { from, to, karatGroup, weightMg } = posting;
    for (const holder of [from, to]) if (holder) await this.requireAfterClosing(holder, posting.date, session);
    const count = posting.count ?? 0;
    const sections = await this.sectionsOf([from, to], session);
    const giver = from && sections.get(from.section);
    const receiver = to && sections.get(to.section);

    let { fineness } = posting;
    let pureMg: number | undefined;
    let pureOutMg = 0;
    let countOut = 0;
    if (from && giver && holdsGold(giver)) {
      const held = await this.held(from, karatGroup, session);
      // Pieces made here have no count yet. Pieces that came back for rework are used up first.
      countOut = giver.countMode === CountMode.Origin && !exactCount ? Math.min(held.count, count) : count;
      this.requireGold(from, karatGroup, held, weightMg, countOut);
      // The last gram takes all the pure gold, so rounding never leaves any behind.
      pureOutMg = weightMg === held.weightMg ? held.pureMg : Math.round((held.pureMg * weightMg) / held.weightMg);
      fineness ??= averageFineness(held.weightMg, held.pureMg);
      if (posting.fineness === undefined) pureMg = pureOutMg;
      await this.change(from, karatGroup, { weightMg: -weightMg, pureMg: -pureOutMg, count: -countOut }, session);
    }
    if (fineness === undefined) throw new Error('A posting from outside needs a karat');
    pureMg ??= pureOf(weightMg, fineness);

    let pureInMg = 0;
    let countIn = 0;
    if (to && receiver && holdsGold(receiver)) {
      pureInMg = pureMg;
      countIn = receiver.countMode === CountMode.None ? 0 : count;
      await this.change(to, karatGroup, { weightMg, pureMg: pureInMg, count: countIn }, session);
    }

    const [movement] = await this.movements.create(
      [{ ...posting, no, fineness, pureMg, pureOutMg, pureInMg, count: posting.count ?? null, countOut, countIn }],
      { session },
    );
    return movement;
  }

  /** Runs in the given session, or in a transaction of its own. */
  async inTransaction<T>(session: ClientSession | undefined, work: (session: ClientSession) => Promise<T>): Promise<T> {
    if (session) return work(session);
    const own = await this.connection.startSession();
    try {
      return await own.withTransaction(() => work(own));
    } finally {
      await own.endSession();
    }
  }

  /** The closing count sets a new starting point, so nothing can be dated before it. */
  private async requireAfterClosing({ section, employee }: GoldHolder, date: Date, session: ClientSession) {
    const later = await this.closings.exists({ section, employee, reversedAt: null, date: { $gt: date } }).session(session);
    if (later) {
      throw new FactoryException('FACTORY_BEFORE_CLOSING', `${section} was counted after this date`, { section });
    }
  }

  private async requireNotCounted({ section, employee }: GoldHolder, no: number, session: ClientSession) {
    const counted = await this.closings
      .exists({ section, employee, reversedAt: null, lastMovementNo: { $gte: no } })
      .session(session);
    if (counted) {
      throw new FactoryException('FACTORY_CLOSED', `${section} was counted after this entry. Reverse the count first.`, { section });
    }
  }

  private nextNo(session: ClientSession) {
    return this.next('lastMovementNo', session);
  }

  /** Takes the next number. It also makes two saves at the same time run one after the other. */
  async next(counter: 'lastMovementNo' | 'lastMeltNo' | 'lastClosingNo', session: ClientSession) {
    const setting = await this.settings.findOneAndUpdate(
      { key: 'factory' },
      { $inc: { [counter]: 1 } },
      { new: true, session },
    );
    if (!setting) throw new Error('The factory settings are missing. Restart the API to add them.');
    return setting[counter];
  }

  private async sectionsOf(holders: (GoldHolder | null)[], session: ClientSession) {
    const codes = holders.flatMap((holder) => (holder ? [holder.section] : []));
    const sections = await this.sections.find({ code: { $in: codes } }).session(session).lean();
    const byCode = new Map(sections.map((section) => [section.code, section]));
    const missing = codes.find((code) => !byCode.has(code));
    if (missing) throw new FactoryException('FACTORY_UNKNOWN_SECTION', `Unknown section ${missing}`, { section: missing });
    return byCode;
  }

  private async held({ section, employee }: GoldHolder, karatGroup: Karat, session: ClientSession): Promise<Held> {
    const row = await this.balances.findOne({ section, employee, karatGroup }).session(session).lean();
    return row ?? { weightMg: 0, pureMg: 0, count: 0 };
  }

  private requireGold({ section }: GoldHolder, karatGroup: Karat, held: Held, weightMg: number, count: number) {
    if (held.weightMg < weightMg) {
      const has = toGrams(held.weightMg);
      throw new FactoryException(
        'FACTORY_INSUFFICIENT_GOLD',
        `${section} holds only ${has} g of ${karatGroup}`,
        { section, karat: karatGroup, held: has },
      );
    }
    if (held.count < count) {
      throw new FactoryException(
        'FACTORY_INSUFFICIENT_COUNT',
        `${section} holds only ${held.count} pieces of ${karatGroup}`,
        { section, karat: karatGroup, held: held.count },
      );
    }
  }

  private async change({ section, employee }: GoldHolder, karatGroup: Karat, by: Change, session: ClientSession) {
    const key = { section, employee, karatGroup };
    // The amounts were just checked in this transaction. This also refuses a change that would go below zero.
    const enough = {
      ...(by.weightMg < 0 && { weightMg: { $gte: -by.weightMg } }),
      ...(by.pureMg < 0 && { pureMg: { $gte: -by.pureMg } }),
      ...(by.count < 0 && { count: { $gte: -by.count } }),
    };
    const taking = by.weightMg < 0 || by.count < 0;
    const { matchedCount, upsertedCount } = await this.balances.updateOne(
      { ...key, ...enough },
      { $inc: by },
      { session, upsert: !taking },
    );
    if (!matchedCount && !upsertedCount) throw new Error(`Gold balance of ${section} changed while posting`);
  }
}

const holdsGold = (section?: Pick<FactorySection, 'kind'>) => !!section && !OUTSIDE_KINDS.includes(section.kind);

/**
 * Takes back exactly the pure gold that was given. If other gold was mixed in since, that can leave the
 * rest with an impossible karat; then the average is taken back instead.
 */
const pureToTakeBack = (held: Held, weightMg: number, given: number) => {
  const restWeight = held.weightMg - weightMg;
  if (restWeight === 0) return held.pureMg;
  const restFineness = averageFineness(restWeight, held.pureMg - given);
  if (restFineness > 0 && restFineness <= MAX_FINENESS) return given;
  return Math.round((held.pureMg * weightMg) / held.weightMg);
};
