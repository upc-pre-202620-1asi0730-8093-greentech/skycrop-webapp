import {Report} from '../domain/model/report.entity.js';
import {objectValue} from '../domain/model/value-objects/report-validation.js';

const ISO_TIMESTAMP_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,7})?(Z|[+-]\d{2}:\d{2})$/;
const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const normalizeTimestamp = (value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (ISO_TIMESTAMP_PATTERN.test(trimmed) || CALENDAR_DATE_PATTERN.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/[\u202F\u00A0]/g, ' ');
  const parsed = Date.parse(cleaned);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
};

const normalizeGeneratedBy = (value) => {
  if (typeof value !== 'string') return value;
  const match = value.trim().match(/^DroneName\s*\{\s*Name\s*=\s*(.+?)\s*\}$/);
  return match ? match[1] : value.trim();
};

/** Maps the SkyCrop reports API contract to validated domain entities and back. */
export class ReportAssembler {
  /**
   * @param {object} resource Report resource returned by the API.
   * @returns {Report} An entity isolated from mutable response objects.
   * @throws {TypeError|RangeError} When the payload violates the domain contract.
   */
  static toEntityFromResource(resource) {
    objectValue(resource, 'report resource');
    const metrics = resource.metrics ?? {
      flights: resource.flights ?? null,
      alerts: resource.alerts ?? null,
      averageNdvi: resource.averageNdvi ?? null,
      areaHectares: resource.areaHectares ?? null,
    };
    const ndviEvolution = Array.isArray(resource.ndviEvolution)
      ? resource.ndviEvolution.map((item) => ({
          ...item,
          date: normalizeTimestamp(item?.date),
        }))
      : resource.ndviEvolution;

    return new Report({
      id: resource.id,
      title: resource.title,
      generatedAt: normalizeTimestamp(resource.generatedAt),
      season: resource.season,
      year: resource.year,
      owner: resource.owner,
      generatedBy: normalizeGeneratedBy(resource.generatedBy),
      type: resource.type,
      content: resource.content,
      metrics,
      ndviEvolution,
      performance: resource.performance,
      sourceReportIds: resource.sourceReportIds,
      startDate: resource.startDate,
      endDate: resource.endDate,
    });
  }

  /**
   * @param {Report} entity Report to persist through POST /reports.
   * @returns {object} Flattened CreateReportResource payload matching the Azure API.
   */
  static toResourceFromEntity(entity) {
    if (!(entity instanceof Report)) throw new TypeError('A Report entity is required');
    const metrics = entity.metrics ?? {};
    return {
      title: entity.title,
      generatedAt: entity.generatedAt,
      season: entity.season || 'SPRING',
      year: entity.year,
      owner: entity.owner || 'SkyCrop',
      generatedBy: entity.generatedBy || 'SkyCrop',
      type: entity.type,
      flights: metrics.flights ?? 0,
      alerts: metrics.alerts ?? 0,
      areaHectares: metrics.areaHectares ?? 0,
      averageNdvi: metrics.averageNdvi ?? 0,
      ndviEvolution: entity.ndviEvolution.map((item) => ({
        date: item.date,
        value: item.value,
      })),
      performance: entity.performance
        .filter((item) => item.plotId !== null && item.plotId !== undefined)
        .map((item) => ({
          plotId: Number(item.plotId),
          plotName: item.plotName || '',
          crops: item.crops,
          alerts: item.alerts ?? 0,
          flights: item.flights ?? 0,
          averageNdvi: item.averageNdvi ?? 0,
        })),
    };
  }
}
