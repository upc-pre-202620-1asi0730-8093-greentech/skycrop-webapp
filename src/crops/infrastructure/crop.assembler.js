
import {Crop} from '../domain/model/crop.entity.js';

const API_STATUS_MAP = {
    ACTIVE: 'Active',
    IN_PROGRESS: 'InProgress',
    COMPLETED: 'Completed'
};

const textOrPlaceholder = value => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return trimmed || '-';
};

const fromPlaceholder = value => {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    return trimmed === '-' ? '' : trimmed;
};

export class CropAssembler {
    static toEntityFromResource(resource) {
        return new Crop({
            ...resource,
            sowingMethod: fromPlaceholder(resource.sowingMethod),
            irrigationType: fromPlaceholder(resource.irrigationType),
            soilType: fromPlaceholder(resource.soilType),
            notes: fromPlaceholder(resource.notes),
            imageUrl: fromPlaceholder(resource.imageUrl),
            growthStage: fromPlaceholder(resource.growthStage)
        });
    }

    static toResourceFromEntity(entity) {
        const minHumidity = entity.idealHumidityMin ?? 0;
        const maxHumidity = entity.idealHumidityMax ?? minHumidity;

        const resource = {
            plotId: Number(entity.plotId),
            name: entity.name ?? '',
            variety: entity.variety ?? '',
            plantingDate: entity.plantingDate ?? '',
            expectedHarvest: entity.expectedHarvest ?? null,
            status: API_STATUS_MAP[entity.status] ?? entity.status ?? 'Active',
            plantedAreaHectares: entity.plantedAreaHectares ?? 1,
            sowingMethod: textOrPlaceholder(entity.sowingMethod),
            irrigationType: textOrPlaceholder(entity.irrigationType),
            soilType: textOrPlaceholder(entity.soilType),
            notes: textOrPlaceholder(entity.notes),
            imageUrl: textOrPlaceholder(entity.imageUrl),
            growthStage: textOrPlaceholder(entity.growthStage),
            idealHumidityMin: minHumidity,
            idealHumidityMax: maxHumidity
        };

        if (entity.id !== null) {
            resource.id = entity.id;
        }

        return resource;
    }

    static toEntitiesFromResponse(response) {
        return response.data.map(resource => this.toEntityFromResource(resource));
    }
}
