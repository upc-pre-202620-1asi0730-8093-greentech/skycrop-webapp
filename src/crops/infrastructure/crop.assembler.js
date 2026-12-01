
import {Crop} from '../domain/model/crop.entity.js';

export class CropAssembler {
    static toEntityFromResource(resource) {
        return new Crop(resource);
    }

    static toResourceFromEntity(entity) {
        const resource = {
            plotId: resource.plotId ?? null,
            name: resource.name ?? '',
            variety: resource.variety ?? '',
            plantingDate: resource.plantingDate ?? '',
            expectedHarvest: resource.expectedHarvest ?? null,
            status: resource.status ?? 'Active',
            plantedAreaHectares: resource.plantedAreaHectares ?? 0,
            sowingMethod: resource.sowingMethod ?? '',
            irrigationType: resource.irrigationType ?? null,
            soilType: resource.soilType ?? null,
            notes: resource.notes ?? '',
            imageUrl: resource.imageUrl ?? null,
            growthStage: resource.growthStage ?? '',
            idealHumidityMin: resource.idealHumidityMin ?? null,
            idealHumidityMax: resource.idealHumidityMax ?? null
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
