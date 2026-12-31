import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Employee } from 'src/modules/employee/schema/employee.schema';
import { karatGroupOf, toFineness, toMg } from 'src/utils/factory-gold';
import { GoldDto, HolderDto } from './dto/create-movement.dto';
import { COUNTED_FORMS, CountMode, SectionKind } from './factory.constants';
import { FactoryException } from './factory.exception';
import { FactoryLine } from './schema/factory-line.schema';
import { FactorySection } from './schema/factory-section.schema';
import { FactorySetting } from './schema/factory-setting.schema';
import { GoldHolder } from './schema/gold-movement.schema';

/** A phone or computer clock can be a little ahead of the server's. */
const CLOCK_DIFFERENCE_MS = 5 * 60_000;

export interface Setup {
  lines: Map<string, FactoryLine>;
  sections: Map<string, FactorySection>;
  settings: FactorySetting;
}

/** The checks shared by handovers, melting and closing counts. */
@Injectable()
export class FactoryRulesService {
  constructor(
    @InjectModel(FactoryLine.name) private readonly lines: Model<FactoryLine>,
    @InjectModel(FactorySection.name) private readonly sections: Model<FactorySection>,
    @InjectModel(FactorySetting.name) private readonly settings: Model<FactorySetting>,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
  ) {}

  async setup(): Promise<Setup> {
    const [lines, sections, settings] = await Promise.all([
      this.lines.find({ active: true }).lean(),
      this.sections.find().lean(),
      this.settings.findOne({ key: 'factory' }).lean(),
    ]);
    if (!settings) throw new Error('The factory settings are missing. Restart the API to add them.');
    const byCode = <T extends { code: string }>(items: T[]) => new Map(items.map((item) => [item.code, item]));
    return { lines: byCode(lines), sections: byCode(sections), settings };
  }

  section(code: string, { sections }: Setup) {
    const section = sections.get(code);
    if (!section) throw new FactoryException('FACTORY_UNKNOWN_SECTION', `Unknown section ${code}`, { section: code });
    return section;
  }

  checkLine(code: string, sections: FactorySection[], { lines }: Setup) {
    const line = lines.get(code);
    if (!line) throw new FactoryException('FACTORY_UNKNOWN_VALUE', `Unknown line ${code}`, { value: code });
    const other = sections.find((section) => !section.lines.includes(code));
    if (other) {
      throw new FactoryException('FACTORY_LINE_NOT_ALLOWED', `${other.code} isn't used by ${code}`, { section: other.code, line: code });
    }
    return line;
  }

  gold(dto: GoldDto, sections: FactorySection[], { settings }: Setup) {
    for (const [value, allowed] of [[dto.form, settings.forms], [dto.color, settings.colors]] as const) {
      if (value && !allowed.includes(value)) {
        throw new FactoryException('FACTORY_UNKNOWN_VALUE', `Unknown value ${value}`, { value });
      }
    }
    const counted = COUNTED_FORMS.includes(dto.form);
    if (counted && !dto.count) throw new FactoryException('FACTORY_COUNT_REQUIRED', 'Enter how many pieces there are');
    // Rings can go into melting, but not come out of it, and nobody can start with rings there.
    const withoutCount = sections[0].countMode === CountMode.None ? sections[0] : undefined;
    if ((counted && withoutCount) || (!counted && dto.count)) {
      throw new FactoryException('FACTORY_COUNT_NOT_ALLOWED', 'Only rings and pieces have a count, and not from here', {
        section: sections[0].code,
      });
    }
    const { line, form, color = null, batchNo = null, note = null, count = null } = dto;
    return { line, form, color, batchNo, note, count, weightMg: toMg(dto.weight) };
  }

  requireGroup({ karatGroup }: Pick<GoldDto, 'karatGroup'>) {
    if (!karatGroup) throw new FactoryException('FACTORY_KARAT_GROUP_REQUIRED', 'Choose 18K, 21K or 24K');
    return karatGroup;
  }

  /** The karat of gold from outside: as typed, or the usual one of its group. */
  karat(dto: GoldDto, { settings: { karatRanges } }: Setup) {
    if (dto.karat === undefined) {
      const group = this.requireGroup(dto);
      const usual = karatRanges.find((range) => range.group === group);
      if (!usual) throw new FactoryException('FACTORY_UNKNOWN_VALUE', `Unknown karat ${group}`, { value: group });
      return { karatGroup: group, fineness: toFineness(usual.defaultKarat) };
    }
    const known = karatGroupOf(dto.karat, karatRanges);
    if (known && dto.karatGroup && dto.karatGroup !== known) {
      throw new FactoryException('FACTORY_KARAT_GROUP_MISMATCH', `Karat ${dto.karat} is ${known}, not ${dto.karatGroup}`, {
        karat: dto.karat,
        group: known,
      });
    }
    return { karatGroup: known ?? this.requireGroup(dto), fineness: toFineness(dto.karat) };
  }

  async holder(dto: HolderDto, section: FactorySection, { mustWorkThere }: { mustWorkThere: boolean }): Promise<GoldHolder> {
    if (!dto.employee) {
      if (section.needsWorker) {
        throw new FactoryException('FACTORY_WORKER_REQUIRED', `Choose a worker in ${section.code}`, { section: section.code });
      }
      return { section: section.code, employee: null };
    }
    if (section.kind !== SectionKind.Production) {
      throw new FactoryException('FACTORY_WORKER_NOT_ALLOWED', `${section.code} has no workers`, { section: section.code });
    }
    const employee = await this.employees.findById(dto.employee).lean();
    if (!employee) throw new NotFoundException('Employee not found');
    if (mustWorkThere && (employee.active === false || !employee.sections?.includes(section.code))) {
      throw new FactoryException('FACTORY_WORKER_NOT_IN_SECTION', `${employee.name} doesn't work in ${section.code}`, {
        name: employee.name,
        section: section.code,
      });
    }
    return { section: section.code, employee: employee._id };
  }

  date(date = new Date()) {
    if (date.getTime() > Date.now() + CLOCK_DIFFERENCE_MS) {
      throw new FactoryException('FACTORY_FUTURE_DATE', "The date can't be in the future");
    }
    return date;
  }
}
