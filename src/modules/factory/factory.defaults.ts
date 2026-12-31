import { DEFAULT_KARAT_RANGES } from 'src/utils/factory-gold';
import { CountMode, GoldColor, GoldForm, LineMode, SectionKind } from './factory.constants';
import { FactoryLine } from './schema/factory-line.schema';
import { FactorySection } from './schema/factory-section.schema';

const { Handover, Job, Pure } = LineMode;
const { Vault, Production, Finished, External, Loss } = SectionKind;
const { None, Origin, Balanced } = CountMode;

export const DEFAULT_LINES: Pick<FactoryLine, 'code' | 'mode'>[] = [
  { code: 'wedding', mode: Handover },
  { code: 'laser', mode: Job },
  { code: 'gourmet', mode: Pure },
];

const ALL = ['wedding', 'laser', 'gourmet'];

type DefaultSection = Pick<FactorySection, 'code' | 'lines' | 'kind' | 'countMode' | 'routesTo' | 'needsWorker'>;

/** The routes were confirmed by the owner on 2026-12-31. */
export const DEFAULT_SECTIONS: DefaultSection[] = [
  // استلام
  { code: 'receiving', lines: ALL, kind: External, countMode: Balanced, routesTo: ['vault', 'melting'], needsWorker: false },
  // خزنة
  {
    code: 'vault', lines: ALL, kind: Vault, countMode: Balanced, needsWorker: false,
    routesTo: ['melting', 'rolling', 'bench', 'engraving', 'setting', 'laser-cut', 'sanding', 'gourmet', 'polishing', 'finished'],
  },
  // تذويب
  { code: 'melting', lines: ALL, kind: Production, countMode: None, routesTo: ['rolling', 'vault'], needsWorker: false },
  // سحب
  { code: 'rolling', lines: ['wedding', 'laser'], kind: Production, countMode: None, routesTo: ['bench', 'melting', 'vault'], needsWorker: true },
  // طاولة
  { code: 'bench', lines: ['wedding'], kind: Production, countMode: Origin, routesTo: ['engraving', 'rolling', 'melting', 'vault'], needsWorker: true },
  // نقش
  { code: 'engraving', lines: ['wedding'], kind: Production, countMode: Balanced, routesTo: ['setting', 'polishing', 'bench', 'vault'], needsWorker: true },
  // تركيب
  { code: 'setting', lines: ['wedding'], kind: Production, countMode: Balanced, routesTo: ['polishing', 'bench', 'vault'], needsWorker: true },
  // قص ليزر
  { code: 'laser-cut', lines: ['laser'], kind: Production, countMode: Origin, routesTo: ['vault'], needsWorker: true },
  // تفريغ - ورق زجاج
  { code: 'sanding', lines: ['laser'], kind: Production, countMode: Balanced, routesTo: ['vault'], needsWorker: true },
  // غورميت
  { code: 'gourmet', lines: ['gourmet'], kind: Production, countMode: None, routesTo: ['vault', 'polishing', 'finished'], needsWorker: true },
  // برادة غورميت
  { code: 'gourmet-dust', lines: ['gourmet'], kind: Production, countMode: None, routesTo: ['vault'], needsWorker: false },
  // جلي
  { code: 'polishing', lines: ALL, kind: Production, countMode: Balanced, routesTo: ['finished', 'bench', 'vault'], needsWorker: true },
  // تسليم
  { code: 'finished', lines: ALL, kind: Finished, countMode: Balanced, routesTo: ['customer', 'vault'], needsWorker: false },
  // الزبون
  { code: 'customer', lines: ALL, kind: External, countMode: Balanced, routesTo: [], needsWorker: false },
  // خياس
  { code: 'loss', lines: ALL, kind: Loss, countMode: Balanced, routesTo: [], needsWorker: false },
];

export const DEFAULT_SETTINGS = {
  karatRanges: DEFAULT_KARAT_RANGES,
  colors: Object.values(GoldColor) as string[],
  forms: Object.values(GoldForm) as string[],
  goLiveDate: null,
  lastMovementNo: 0,
  lastMeltNo: 0,
  lastClosingNo: 0,
};
