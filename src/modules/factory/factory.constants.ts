/** Codes are stored in English. The web app translates them (messages/{en,ar}/factory.json). */

export enum LineMode {
  /** من / إلى: loss is found at the closing count. */
  Handover = 'handover',
  /** قبل / بعد: loss is found when the job closes. */
  Job = 'job',
  /** Weight and tested karat: loss is found when the filings are tested. */
  Pure = 'pure',
}

export enum SectionKind {
  Vault = 'vault',
  Production = 'production',
  Finished = 'finished',
  /** Outside the factory: no balance, so never checked. */
  External = 'external',
  /** Collects خياس. No balance either. */
  Loss = 'loss',
}

export enum CountMode {
  /** Metal with no count (melting, rolling). A count that comes in is dropped. */
  None = 'none',
  /** Pieces are made here, so a count can leave that never came in. */
  Origin = 'origin',
  /** A count can only leave if it came in. */
  Balanced = 'balanced',
}

export enum MovementKind {
  Transfer = 'transfer',
  Opening = 'opening',
  Melt = 'melt',
  Loss = 'loss',
  Recovery = 'recovery',
  CountAdjust = 'count-adjust',
  Reversal = 'reversal',
}

export enum GoldForm {
  Metal = 'metal',
  Rings = 'rings',
  Pieces = 'pieces',
  Solder = 'solder',
  Filings = 'filings',
  Scrap = 'scrap',
  Stones = 'stones',
  Other = 'other',
}

export enum GoldColor {
  Yellow = 'yellow',
  White = 'white',
  Pink = 'pink',
  Multi = 'multi',
}

/** Forms that are counted as well as weighed. */
export const COUNTED_FORMS: string[] = [GoldForm.Rings, GoldForm.Pieces];

/** Sections without a balance. */
export const OUTSIDE_KINDS: string[] = [SectionKind.External, SectionKind.Loss];
