import {defineStore} from 'pinia';
import {ref, shallowRef} from 'vue';
import {ReportsApi} from '../infrastructure/reports-api.js';
import {ReportAssembler} from '../infrastructure/report.assembler.js';
import {Report} from '../domain/model/report.entity.js';
import {createSeasonalReport} from '../domain/model/seasonal-report.js';
import {PlotsApi} from '../../plots/infrastructure/plots-api.js';
import {CropsApi} from '../../crops/infrastructure/crops-api.js';
import {DronesApi} from '../../drones/infrastructure/drones-api.js';
import {DiagnosesApi} from '../../diagnoses/infrastructure/diagnoses-api.js';
import {readLocalDiagnoses} from '../../diagnoses/infrastructure/local-diagnoses-storage.js';
import {readStoredSession} from '../../iam/infrastructure/token-storage.js';

const reportsApi = new ReportsApi();
const plotsApi = new PlotsApi();
const cropsApi = new CropsApi();
const dronesApi = new DronesApi();
const diagnosesApi = new DiagnosesApi();

async function buildLiveSeasonalReport(attributes) {
  const [plotsRes, cropsRes, flightsRes, diagnosesRes] = await Promise.allSettled([
    plotsApi.getPlots(),
    cropsApi.getCrops(),
    dronesApi.getFlights(),
    diagnosesApi.getDiagnoses(),
  ]);

  const plots = plotsRes.status === 'fulfilled' && Array.isArray(plotsRes.value.data) ? plotsRes.value.data : [];
  const crops = cropsRes.status === 'fulfilled' && Array.isArray(cropsRes.value.data) ? cropsRes.value.data : [];
  const flights = flightsRes.status === 'fulfilled' && Array.isArray(flightsRes.value.data) ? flightsRes.value.data : [];
  const remoteDiagnoses =
    diagnosesRes.status === 'fulfilled' && Array.isArray(diagnosesRes.value.data)
      ? diagnosesRes.value.data
      : [];

  const remoteIds = new Set(remoteDiagnoses.map((item) => String(item.id)));
  const allDiagnoses = [
    ...remoteDiagnoses,
    ...readLocalDiagnoses().filter((item) => !remoteIds.has(String(item.id))),
  ];

  const sessionUser = readStoredSession()?.user?.name?.trim();
  const owner = sessionUser || plots[0]?.personInCharge?.trim() || 'SkyCrop';

  const performance = plots.map((plot) => {
    const plotCrops = crops
      .filter((crop) => String(crop.plotId) === String(plot.id))
      .map((crop) => crop.name)
      .filter(Boolean);
    const cropNames = plotCrops.length
      ? [...new Set(plotCrops)]
      : plot.cropType
        ? [plot.cropType]
        : [];
    const plotFlights = flights.filter((flight) => String(flight.plotId) === String(plot.id));
    const plotDiagnoses = allDiagnoses.filter((diag) => String(diag.plotId) === String(plot.id));
    const plotAlerts = plotDiagnoses.reduce(
      (sum, diag) => sum + (Array.isArray(diag.anomalies) ? diag.anomalies.length : 0),
      0,
    );
    const ndviValues = plotDiagnoses
      .filter((diag) => diag.averageNdvi != null)
      .map((diag) => Number(diag.averageNdvi))
      .filter((val) => Number.isFinite(val) && val >= -1 && val <= 1);
    const plotAvgNdvi = ndviValues.length
      ? Number((ndviValues.reduce((sum, val) => sum + val, 0) / ndviValues.length).toFixed(3))
      : 0;

    return {
      plotId: Number(plot.id),
      plotName: plot.name || `Plot ${plot.id}`,
      crops: cropNames,
      alerts: plotAlerts,
      flights: plotFlights.length,
      averageNdvi: plotAvgNdvi,
    };
  });

  const totalFlights = flights.length;
  const totalAlerts = allDiagnoses.reduce(
    (sum, diag) => sum + (Array.isArray(diag.anomalies) ? diag.anomalies.length : 0),
    0,
  );
  const totalArea = Number(
    plots
      .reduce((sum, plot) => sum + (Number.isFinite(Number(plot.areaHectares)) ? Number(plot.areaHectares) : 0), 0)
      .toFixed(2),
  );

  const ndviPoints = allDiagnoses
    .map((diag) => {
      if (diag.averageNdvi == null || !diag.generatedAt) return null;
      const value = Number(diag.averageNdvi);
      const parsedDate = Date.parse(String(diag.generatedAt).replace(/[\u202F\u00A0]/g, ' '));
      if (!Number.isFinite(value) || value < -1 || value > 1 || !Number.isFinite(parsedDate)) return null;
      return {date: new Date(parsedDate).toISOString(), value: Number(value.toFixed(3))};
    })
    .filter(Boolean)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

  const averageNdvi = ndviPoints.length
    ? Number((ndviPoints.reduce((sum, point) => sum + point.value, 0) / ndviPoints.length).toFixed(3))
    : 0;

  return new Report({
    title: attributes.title,
    season: attributes.season,
    year: Number(attributes.year),
    startDate: attributes.startDate,
    endDate: attributes.endDate,
    type: 'SEASONAL',
    owner,
    generatedBy: 'SkyCrop',
    generatedAt: new Date().toISOString(),
    metrics: {
      flights: totalFlights,
      alerts: totalAlerts,
      areaHectares: totalArea,
      averageNdvi,
    },
    performance,
    ndviEvolution: ndviPoints,
  });
}

/**
 * Reports application state. Resources are validated by the assembler before they
 * reach presentation. A request sequence prevents stale navigation responses from
 * replacing the current selection; saving serializes generation submissions.
 */
export const useReportsStore = defineStore('reports', () => {

  const reports = shallowRef([]),
    selectedReport = shallowRef(null),
    loading = ref(false),
    saving = ref(false),
    error = ref(''),
    notFound = ref(false);
  let requestId = 0;

  /**
   * @param {string|number} [id] Omit to load the list; provide to also load a detail.
   * @returns {Promise<void>} Errors are exposed as translation keys in store state.
   */
  async function load(id) {
    const request = ++requestId;
    loading.value = true;
    error.value = '';
    notFound.value = false;
    selectedReport.value = null;
    try {
      const responses = await Promise.all([
        reportsApi.getReports(),
        ...(id === undefined ? [] : [reportsApi.getReportById(id)]),
      ]);
      if (request !== requestId) return;
      reports.value = responses[0].data
        .map(ReportAssembler.toEntityFromResource)
        .sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt));
      if (id !== undefined)
        selectedReport.value = ReportAssembler.toEntityFromResource(responses[1].data);
    } catch (failure) {
      if (request === requestId) {
        notFound.value = id !== undefined && failure.response?.status === 404;
        if (!notFound.value) error.value = 'reports.loadError';
      }
    } finally {
      if (request === requestId) loading.value = false;
    }
  }

  /**
   * Refresh sources, build a validated seasonal entity and persist its resource.
   * Falls back to live platform metrics when fewer than five monitoring reports exist.
   * @param {{title: string, season: string, year: number, startDate: string, endDate: string}} attributes
   * @returns {Promise<import('../domain/model/report.entity.js').Report|null>}
   */
  async function generate(attributes) {
    if (saving.value) return null;
    saving.value = true;
    error.value = '';
    try {
      const sources = (await reportsApi.getReports()).data.map(ReportAssembler.toEntityFromResource);
      let entity;
      try {
        entity = createSeasonalReport(sources, attributes);
      } catch (err) {
        if (err.message === 'Insufficient reports') {
          entity = await buildLiveSeasonalReport(attributes);
        } else {
          throw err;
        }
      }
      const response = await reportsApi.createReport(ReportAssembler.toResourceFromEntity(entity));
      const saved = ReportAssembler.toEntityFromResource(response.data);
      reports.value = [saved, ...reports.value.filter((item) => String(item.id) !== String(saved.id))];
      return saved;
    } catch (failure) {
      error.value =
        failure.message === 'Insufficient reports' ? 'reports.insufficient' : 'reports.saveError';
      return null;
    } finally {
      saving.value = false;
    }
  }
  return {reports, selectedReport, loading, saving, error, notFound, load, generate};
});
