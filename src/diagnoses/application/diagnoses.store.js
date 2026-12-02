import {defineStore} from 'pinia';
import {ref, shallowRef} from 'vue';
import {DiagnosesApi} from '../infrastructure/diagnoses-api.js';
import {DiagnosisAssembler} from '../infrastructure/diagnosis.assembler.js';
import {
  findLocalDiagnosisById,
  readLocalDiagnoses,
  saveLocalDiagnosis,
} from '../infrastructure/local-diagnoses-storage.js';
import {diagnosisScenarios} from '../domain/model/diagnosis-scenarios.js';
import {PlotsApi} from "../../plots/infrastructure/plots-api.js";
import {DronesApi} from "../../drones/infrastructure/drones-api.js";

const diagnosesApi = new DiagnosesApi();
const plotsApi = new PlotsApi();
const dronesApi = new DronesApi();

export const useDiagnosesStore = defineStore('diagnoses', () => {

  const diagnoses = shallowRef([]),
    selectedDiagnosis = shallowRef(null),
    plots = shallowRef([]),
    flights = shallowRef([]);
  const loading = ref(false),
    saving = ref(false),
    error = ref(''),
    relatedError = ref(''),
    notFound = ref(false);
  let requestId = 0;

  async function fetchDiagnoses(id) {
    const request = ++requestId;
    loading.value = true;
    error.value = '';
    relatedError.value = '';
    notFound.value = false;
    selectedDiagnosis.value = null;

    try {
      if (id === undefined) {
        const response = await diagnosesApi.getDiagnoses();
        if (request !== requestId) return;

        const remoteEntities = DiagnosisAssembler.toEntitiesFromResponse(response);
        const remoteIds = new Set(remoteEntities.map((item) => String(item.id)));
        const localEntities = readLocalDiagnoses()
          .filter((item) => !remoteIds.has(String(item.id)))
          .map((item) => DiagnosisAssembler.toEntityFromResource(item));

        diagnoses.value = [...remoteEntities, ...localEntities].sort(
          (a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt),
        );
      } else {
        const localMatch = findLocalDiagnosisById(id);
        if (localMatch) {
          if (request !== requestId) return;
          selectedDiagnosis.value = DiagnosisAssembler.toEntityFromResource(localMatch);
        } else {
          const response = await diagnosesApi.getDiagnosticById(id);
          if (request !== requestId) return;
          selectedDiagnosis.value = DiagnosisAssembler.toEntityFromResource(response.data);
        }
      }

      plots.value = [];
      flights.value = [];

      const related = await Promise.allSettled([plotsApi.getPlots(), dronesApi.getFlights()]);

      if (request !== requestId) return;
      if (related[0].status === 'fulfilled') plots.value = related[0].value.data;
      if (related[1].status === 'fulfilled') flights.value = related[1].value.data;
      if (related.some((item) => item.status === 'rejected'))
        relatedError.value = 'diagnoses.relatedError';
    } catch (failure) {
      if (request !== requestId) return;
      notFound.value = id !== undefined && failure.response?.status === 404;
      if (!notFound.value) error.value = 'diagnoses.loadError';
    } finally {
      if (request === requestId) loading.value = false;
    }
  }

  async function registerDiagnosis(attributes) {
    if (saving.value) return null;
    saving.value = true;
    error.value = '';

    try {
      const scenario = diagnosisScenarios[attributes.scenario];
      const currentPlots = (await plotsApi.getPlots()).data;
      const plot = currentPlots.find((item) => String(item.id) === String(attributes.plotId));

      if (!plot || !scenario) throw new Error('Invalid diagnosis selection');

      let flightImageIds = [];
      if (attributes.flightId != null) {
        const [flightsResponse, imagesResponse] = await Promise.all([
          dronesApi.getFlights(),
          dronesApi.getImages().catch(() => ({data: []})),
        ]);
        const flight = flightsResponse.data.find(
          (item) => String(item.id) === String(attributes.flightId),
        );
        if (!flight || String(flight.plotId) !== String(plot.id) || flight.status !== 'COMPLETED')
          throw new Error('Invalid flight');

        flightImageIds = (imagesResponse.data || [])
          .filter((item) => String(item.flightId) === String(flight.id))
          .map((item) => item.id);
      }

      const coordinates =
        Number.isFinite(plot.latitude) &&
        Math.abs(plot.latitude) <= 90 &&
        Number.isFinite(plot.longitude) &&
        Math.abs(plot.longitude) <= 180;

      const anomalies = scenario.type
        ? [
            {
              id: typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID()
                : `anomaly-${Date.now()}`,
              type: scenario.type,
              severity: scenario.severity,
              description: attributes.description,
              location: plot.location || plot.name,
              latitude: coordinates ? plot.latitude : null,
              longitude: coordinates ? plot.longitude : null,
            },
          ]
        : [];

      const resource = {
        id: `SIM-${Date.now()}`,
        generatedAt: new Date().toISOString(),
        plotId: plot.id,
        flightId: attributes.flightId ?? null,
        source: 'SIMULATED',
        scenario: attributes.scenario,
        averageNdvi: scenario.averageNdvi,
        observations: attributes.observations,
        status: 'COMPLETED',
        anomalies,
      };

      const entity = DiagnosisAssembler.toEntityFromResource(resource);

      if (attributes.flightId != null && flightImageIds.length > 0) {
        try {
          const response = await diagnosesApi.createDiagnostic(
            DiagnosisAssembler.toCreateRequestFromEntity(entity, flightImageIds),
          );
          const saved = DiagnosisAssembler.toEntityFromResource(response.data);
          diagnoses.value = [saved, ...diagnoses.value];
          return saved;
        } catch {
          // Fall back to local simulated persistence when backend rejects the diagnosis payload.
        }
      }

      const persistedResource = saveLocalDiagnosis(DiagnosisAssembler.toResourceFromEntity(entity));
      const saved = DiagnosisAssembler.toEntityFromResource(persistedResource);
      diagnoses.value = [saved, ...diagnoses.value.filter((item) => String(item.id) !== String(saved.id))];
      return saved;
    } catch {
      error.value = 'diagnoses.saveError';
      return null;
    } finally {
      saving.value = false;
    }
  }

  return {
    diagnoses,
    selectedDiagnosis,
    plots,
    flights,
    loading,
    saving,
    error,
    relatedError,
    notFound,
    fetchDiagnoses,
    registerDiagnosis,
  };
});
