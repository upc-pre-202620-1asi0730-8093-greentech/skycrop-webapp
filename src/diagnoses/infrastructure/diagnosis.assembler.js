import {Diagnosis} from '../domain/model/diagnosis.entity.js';
import {Anomaly} from '../domain/model/anomaly.entity.js';

const normalizeTimestamp = (value) => {
  if (typeof value !== 'string') return value;
  const cleaned = value.trim().replace(/[\u202F\u00A0]/g, ' ');
  const parsed = Date.parse(cleaned);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
};

export class DiagnosisAssembler {
  static toEntityFromResource(resource) {
    const anomalies = (resource.anomalies || []).map(
      (item, index) =>
        new Anomaly(
          item.id ?? index + 1,
          item.type || 'OTHER',
          item.severity || 'MEDIUM',
          item.description || item.type || 'Anomaly detected',
          item.location || 'Plot',
          item.latitude ?? null,
          item.longitude ?? null,
        ),
    );
    return new Diagnosis(
      resource.id,
      normalizeTimestamp(resource.generatedAt || new Date().toISOString()),
      resource.observations || 'Diagnosis generated',
      resource.status || 'COMPLETED',
      anomalies,
      resource,
    );
  }
  static toResourceFromEntity(entity) {
    const resource = {
      generatedAt: entity.generatedAt,
      observations: entity.observations,
      status: entity.status,
      plotId: entity.plotId,
      flightId: entity.flightId,
      source: entity.source,
      scenario: entity.scenario,
      averageNdvi: entity.averageNdvi,
      anomalies: entity.anomalies.map((item) => ({
        id: item.id,
        type: item.type,
        severity: item.severity,
        description: item.description,
        location: item.location,
        latitude: item.latitude,
        longitude: item.longitude,
      })),
    };
    if (entity.id !== null && entity.id !== undefined) resource.id = entity.id;
    return resource;
  }
  static toCreateRequestFromEntity(entity, imageIds) {
    return {
      plotId: Number(entity.plotId),
      flightId: Number(entity.flightId),
      imageIds: imageIds.map((id) => Number(id)),
      scenario: entity.scenario,
    };
  }
  static toEntitiesFromResponse(response) {
    return response.data.map((resource) => this.toEntityFromResource(resource));
  }
}
