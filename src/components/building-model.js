export function createBuildingModel(configuration={}) {
  const areas = Object.fromEntries((configuration.areas || []).map(area => [area.area_id, area]));
  const zones = Object.fromEntries((configuration.zones || []).map(zone => [zone.zone_id, zone]));
  const equipment = Object.fromEntries((configuration.equipment || []).map(unit => [unit.unit_id, unit]));
  const unitIds = Object.keys(equipment).sort();
  const unitDetails = Object.fromEntries(unitIds.map(unitId => {
    const unit = equipment[unitId];
    const zone = zones[unit.zone_id];
    const area = areas[zone?.area_id];
    return [unitId, {unit, zone, area, areaName:area?.name || zone?.area_id || "Zone"}];
  }));
  return {areas, zones, equipment, unitIds, unitDetails, zoneIds:Object.keys(zones).sort()};
}

export function roomName(building, unitId) {
  const detail = building.unitDetails[unitId];
  return detail ? `${detail.areaName} · ${detail.zone?.zone_id || unitId}` : unitId;
}
