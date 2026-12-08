import React, { useCallback, useMemo, useState } from 'react';
import PlantingKpiStrip from './PlantingKpiStrip.jsx';
import PlantingFilterToolbar from './PlantingFilterToolbar.jsx';
import PlantingTableView from './PlantingTableView.jsx';
import PlantingAnalyticsView from './PlantingAnalyticsView.jsx';

export default function PlantingProjectPanel({
  project,
  fields = [],
  viewMode = 'table',
  isReadOnly = false,
  user = null,
  isLoading = false,
  loadError = '',
  onRetry,
  onOpenMap,
  onLocateField,
  onEditField,
  onDeleteField,
  drivePhotos = null,
  onOpenDrivePhotos,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [haciendaFilter, setHaciendaFilter] = useState('ALL');
  const [varietyFilter, setVarietyFilter] = useState('ALL');
  const [ageBandFilter, setAgeBandFilter] = useState('ALL');
  const [dueFilter, setDueFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('expectedHarvest');
  const [density, setDensity] = useState('compact');
  const [pageSize, setPageSize] = useState(15);

  const getPhotosForField = useCallback(
    (field) => {
      if (!drivePhotos?.getPhotosForLot || !field) return null;
      return drivePhotos.getPhotosForLot({
        id: field.id,
        planter: field.planterName || '',
        hacienda: field.hacienda || '',
        barangay: field.barangay || '',
        city: field.city || '',
      });
    },
    [drivePhotos]
  );

  const handleResetFilters = useCallback(() => {
    setSearchQuery('');
    setHaciendaFilter('ALL');
    setVarietyFilter('ALL');
    setAgeBandFilter('ALL');
    setDueFilter('ALL');
    setSortBy('expectedHarvest');
  }, []);

  const filteredFields = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = fields.filter((field) => {
      if (haciendaFilter !== 'ALL') {
        const hac = String(field.hacienda || '').trim() || 'No hacienda';
        if (hac !== haciendaFilter) return false;
      }
      if (varietyFilter !== 'ALL') {
        if (String(field.variety || '').trim() !== varietyFilter) return false;
      }
      if (ageBandFilter !== 'ALL') {
        if (field.ageBandKey !== ageBandFilter) return false;
      }
      if (dueFilter !== 'ALL') {
        const days = field.daysToExpectedHarvest;
        if (days == null) return false;
        if (dueFilter === 'DUE_30' && !(days <= 30)) return false;
        if (dueFilter === 'DUE_60' && !(days > 30 && days <= 60)) return false;
        if (dueFilter === 'DUE_90' && !(days > 60 && days <= 90)) return false;
      }
      if (q) {
        const hay = `${field.planterName || ''} ${field.hacienda || ''} ${field.variety || ''} ${field.barangay || ''} ${field.city || ''} ${field.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'planter') {
        return String(a.planterName || '').localeCompare(String(b.planterName || ''));
      }
      if (sortBy === 'areaDesc') {
        return (Number(b.areaHa) || 0) - (Number(a.areaHa) || 0);
      }
      if (sortBy === 'ageDesc') {
        return (b.ageMonths ?? -1) - (a.ageMonths ?? -1);
      }
      if (sortBy === 'plantingDateDesc') {
        return String(b.plantingDate || '').localeCompare(String(a.plantingDate || ''));
      }
      // Default: soonest expected harvest first
      return String(a.expectedHarvestDate || '9999-12-31').localeCompare(
        String(b.expectedHarvestDate || '9999-12-31')
      );
    });
  }, [fields, searchQuery, haciendaFilter, varietyFilter, ageBandFilter, dueFilter, sortBy]);

  if (viewMode === 'analytics') {
    return (
      <PlantingAnalyticsView
        project={project}
        fields={fields}
        isLoading={isLoading}
        loadError={loadError}
        onRetry={onRetry}
        onOpenMap={onOpenMap}
      />
    );
  }

  return (
    <main className="harvest-table-theme cane-table-list flex-1 min-h-0 max-w-[1560px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 flex flex-col gap-3.5 overflow-y-auto md:overflow-hidden max-md:gap-2 max-md:px-2 max-md:pt-2">
      <div className="shrink-0 cane-mobile-kpi-wrap">
        <PlantingKpiStrip
          fields={fields}
          dueFilter={dueFilter}
          onSelectDueFilter={setDueFilter}
          isLoading={isLoading}
        />
      </div>

      <div className="cane-mobile-sticky-toolbar shrink-0 max-md:sticky max-md:top-0 max-md:z-20">
        <PlantingFilterToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          haciendaFilter={haciendaFilter}
          onHaciendaChange={setHaciendaFilter}
          varietyFilter={varietyFilter}
          onVarietyChange={setVarietyFilter}
          ageBandFilter={ageBandFilter}
          onAgeBandChange={setAgeBandFilter}
          dueFilter={dueFilter}
          sortBy={sortBy}
          onSortChange={setSortBy}
          density={density}
          onDensityChange={setDensity}
          allFields={fields}
          filteredCount={filteredFields.length}
          onResetFilters={handleResetFilters}
          onOpenMap={onOpenMap}
        />
      </div>

      <PlantingTableView
        fields={filteredFields}
        totalFieldsCount={fields.length}
        isReadOnly={isReadOnly}
        user={user}
        isLoading={isLoading}
        loadError={loadError}
        onRetry={onRetry}
        onResetFilters={handleResetFilters}
        onOpenMap={onOpenMap}
        onLocateField={onLocateField}
        onEditField={onEditField}
        onDeleteField={onDeleteField}
        getPhotosForField={getPhotosForField}
        onOpenDrivePhotos={onOpenDrivePhotos}
        density={density}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        externalSortBy={sortBy}
      />
    </main>
  );
}
