import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Globe,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearLocationCache,
  deleteDeliveryCity,
  deleteDeliveryLga,
  deleteDeliveryNeighbourhood,
  deleteDeliveryState,
  deleteDeliveryZone,
  fetchDeliveryStates,
  fetchDeliveryZones,
  fetchLocationRequests,
  fetchStateLocationHierarchy,
  saveDeliveryCity,
  saveDeliveryLga,
  saveDeliveryNeighbourhood,
  saveDeliveryState,
  saveDeliveryZone,
  updateLocationRequestStatus,
} from '../../services/locations';
import { useUI } from '../../context/UIContext';
import { formatPrice } from '../../utils/format';
import { Spinner } from '../ui/States';

const VIEWS = [
  { id: 'areas', label: 'Areas & Pricing' },
  { id: 'zones', label: 'Delivery Zones' },
  { id: 'cities_lgas', label: 'Cities & LGAs' },
  { id: 'states', label: 'States Coverage' },
  { id: 'requests', label: 'Unlisted Reports' },
];

export default function DeliveryLocationsTab() {
  const { toast } = useUI();
  const [view, setView] = useState('areas');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [zones, setZones] = useState([]);
  const [states, setStates] = useState([]);
  const [requests, setRequests] = useState([]);

  const [selectedStateId, setSelectedStateId] = useState('');
  const [hierarchy, setHierarchy] = useState({ cities: [], lgas: [], cityLgas: [], neighbourhoods: [] });
  const [hierarchyLoading, setHierarchyLoading] = useState(false);

  // Filters
  const [stateSearch, setStateSearch] = useState('');
  const [areaSearch, setAreaSearch] = useState('');
  const [filterCityId, setFilterCityId] = useState('');
  const [filterLgaId, setFilterLgaId] = useState('');

  // Inline Editors
  const [zoneForm, setZoneForm] = useState(null);
  const [stateForm, setStateForm] = useState(null);
  const [cityForm, setCityForm] = useState(null);
  const [lgaForm, setLgaForm] = useState(null);
  const [areaForm, setAreaForm] = useState(null);
  const [approvingReqId, setApprovingReqId] = useState(null);

  const loadBase = useCallback(async () => {
    setLoading(true);
    try {
      clearLocationCache();
      const [z, s, r] = await Promise.all([
        fetchDeliveryZones(),
        fetchDeliveryStates('Nigeria'),
        fetchLocationRequests().catch(() => []),
      ]);
      setZones(z);
      setStates(s);
      setRequests(r);
      setSelectedStateId((prev) => prev || s[0]?.id || '');
    } catch (err) {
      toast(err.message || 'Could not load delivery locations', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadStateDetails = useCallback(
    async (stId) => {
      if (!stId) return;
      setHierarchyLoading(true);
      try {
        const res = await fetchStateLocationHierarchy(stId, { forceRefresh: true });
        setHierarchy(res);
      } catch (err) {
        toast(err.message || 'Could not load state details', 'error');
      } finally {
        setHierarchyLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (selectedStateId) {
      setFilterCityId('');
      setFilterLgaId('');
      loadStateDetails(selectedStateId);
    }
  }, [selectedStateId, loadStateDetails]);

  const selectedState = useMemo(
    () => states.find((s) => s.id === selectedStateId) || null,
    [states, selectedStateId],
  );

  const pendingReqCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests],
  );

  const cityById = useMemo(() => new Map(hierarchy.cities.map((c) => [c.id, c])), [hierarchy.cities]);
  const lgaById = useMemo(() => new Map(hierarchy.lgas.map((l) => [l.id, l])), [hierarchy.lgas]);
  const zoneById = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const runAction = async (fn, msg, reloadState = true) => {
    setBusy(true);
    try {
      await fn();
      toast(msg);
      await loadBase();
      if (reloadState && selectedStateId) {
        await loadStateDetails(selectedStateId);
      }
    } catch (err) {
      toast(err.message || 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const filteredAreas = useMemo(() => {
    const q = areaSearch.trim().toLowerCase();
    return hierarchy.neighbourhoods.filter((n) => {
      if (filterCityId && n.city_id !== filterCityId) return false;
      if (filterLgaId && n.lga_id !== filterLgaId) return false;
      if (!q) return true;
      const cName = cityById.get(n.city_id)?.name || '';
      const lName = lgaById.get(n.lga_id)?.name || '';
      return (
        n.name.toLowerCase().includes(q) ||
        cName.toLowerCase().includes(q) ||
        lName.toLowerCase().includes(q)
      );
    });
  }, [hierarchy.neighbourhoods, filterCityId, filterLgaId, areaSearch, cityById, lgaById]);

  const filteredStates = useMemo(() => {
    const q = stateSearch.trim().toLowerCase();
    if (!q) return states;
    return states.filter((s) => s.name.toLowerCase().includes(q) || (s.code || '').toLowerCase().includes(q));
  }, [states, stateSearch]);

  if (loading) {
    return (
      <div className="py-12">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div className="flex flex-wrap gap-2">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={`inline-flex items-center gap-2 border px-3.5 py-2 text-[0.68rem] uppercase tracking-[0.18em] transition ${
                view === v.id
                  ? 'border-white bg-white font-semibold text-ink'
                  : 'border-line bg-surface text-muted hover:border-white hover:text-white'
              }`}
            >
              {v.label}
              {v.id === 'requests' && pendingReqCount > 0 && (
                <span className="bg-amber-400 px-1.5 py-0.5 text-[0.58rem] font-bold text-ink">
                  {pendingReqCount}
                </span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            loadBase();
            if (selectedStateId) loadStateDetails(selectedStateId);
          }}
          className="inline-flex h-10 items-center gap-2 border border-line bg-surface px-3.5 text-[0.65rem] uppercase tracking-widest text-white hover:border-white"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Shared State Picker for state-scoped views */}
      {(view === 'areas' || view === 'cities_lgas') && (
        <div className="flex flex-wrap items-end justify-between gap-4 border border-line bg-surface p-4">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="admin-loc-state" className="mb-1.5 block text-[0.62rem] uppercase tracking-[0.2em] text-muted">
              Select State to Manage
            </label>
            <select
              id="admin-loc-state"
              value={selectedStateId}
              onChange={(e) => setSelectedStateId(e.target.value)}
              className="field"
            >
              {states.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.is_active ? 'Active' : 'Outside Coverage'})
                </option>
              ))}
            </select>
          </div>
          {selectedState && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-muted">
                Cities: <strong className="text-white">{hierarchy.cities.length}</strong> · LGAs:{' '}
                <strong className="text-white">{hierarchy.lgas.length}</strong> · Areas:{' '}
                <strong className="text-white">{hierarchy.neighbourhoods.length}</strong>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    () => saveDeliveryState({ ...selectedState, is_active: !selectedState.is_active }),
                    `${selectedState.name} marked ${selectedState.is_active ? 'Outside Coverage' : 'Active'}`,
                  )
                }
                className={`inline-flex items-center gap-1.5 border px-3 py-2 text-[0.65rem] uppercase tracking-wider ${
                  selectedState.is_active
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                {selectedState.is_active ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
                {selectedState.is_active ? 'State Active' : 'State Outside Coverage'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== VIEW 1: AREAS & NEIGHBOURHOOD PRICING ==================== */}
      {view === 'areas' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                <input
                  type="search"
                  placeholder="Search area, city or LGA…"
                  value={areaSearch}
                  onChange={(e) => setAreaSearch(e.target.value)}
                  className="field pl-9"
                />
              </div>
              <select
                value={filterCityId}
                onChange={(e) => setFilterCityId(e.target.value)}
                className="field w-auto min-w-[160px]"
              >
                <option value="">All Cities ({hierarchy.cities.length})</option>
                {hierarchy.cities.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={filterLgaId}
                onChange={(e) => setFilterLgaId(e.target.value)}
                className="field w-auto min-w-[160px]"
              >
                <option value="">All LGAs ({hierarchy.lgas.length})</option>
                {hierarchy.lgas.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() =>
                setAreaForm({
                  state_id: selectedStateId,
                  city_id: filterCityId || hierarchy.cities[0]?.id || '',
                  lga_id: filterLgaId || hierarchy.lgas[0]?.id || '',
                  zone_id: zones[0]?.id || '',
                  name: '',
                  delivery_fee: '',
                  eta_text: '',
                  is_active: true,
                })
              }
              className="inline-flex min-h-11 items-center gap-2 bg-white px-4 text-xs font-semibold uppercase tracking-[0.18em] text-ink hover:bg-accent"
            >
              <Plus className="h-4 w-4" /> Add Neighbourhood
            </button>
          </div>

          {areaForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!areaForm.name.trim() || !areaForm.city_id || !areaForm.lga_id) return;
                runAction(async () => {
                  await saveDeliveryNeighbourhood(areaForm);
                  if (approvingReqId) {
                    await updateLocationRequestStatus(approvingReqId, 'approved');
                    setApprovingReqId(null);
                  }
                  setAreaForm(null);
                }, areaForm.id ? 'Area updated' : 'Neighbourhood added');
              }}
              className="border border-white/40 bg-surface p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-line pb-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-white">
                  {areaForm.id ? `Edit Neighbourhood: ${areaForm.name}` : 'Add New Neighbourhood / Area'}
                </p>
                <button type="button" onClick={() => { setAreaForm(null); setApprovingReqId(null); }} className="text-muted hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">City / Town *</label>
                  <select
                    required
                    value={areaForm.city_id}
                    onChange={(e) => setAreaForm({ ...areaForm, city_id: e.target.value })}
                    className="field"
                  >
                    <option value="">Select city</option>
                    {hierarchy.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">LGA *</label>
                  <select
                    required
                    value={areaForm.lga_id}
                    onChange={(e) => setAreaForm({ ...areaForm, lga_id: e.target.value })}
                    className="field"
                  >
                    <option value="">Select LGA</option>
                    {hierarchy.lgas.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">Area / Neighbourhood Name *</label>
                  <input
                    required
                    value={areaForm.name}
                    onChange={(e) => setAreaForm({ ...areaForm, name: e.target.value })}
                    placeholder="e.g. Kuola, Bodija, Lekki Phase 1"
                    className="field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">Delivery Zone</label>
                  <select
                    value={areaForm.zone_id || ''}
                    onChange={(e) => setAreaForm({ ...areaForm, zone_id: e.target.value || null })}
                    className="field"
                  >
                    <option value="">No Zone (Use custom fee)</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} ({formatPrice(z.delivery_fee)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">
                    Area Fee Override (₦ — Optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={areaForm.delivery_fee ?? ''}
                    onChange={(e) => setAreaForm({ ...areaForm, delivery_fee: e.target.value })}
                    placeholder="Leave blank to use zone fee"
                    className="field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">ETA Override (Optional)</label>
                  <input
                    value={areaForm.eta_text || ''}
                    onChange={(e) => setAreaForm({ ...areaForm, eta_text: e.target.value })}
                    placeholder="e.g. 1–2 working days"
                    className="field"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-white">
                  <input
                    type="checkbox"
                    checked={areaForm.is_active !== false}
                    onChange={(e) => setAreaForm({ ...areaForm, is_active: e.target.checked })}
                  />
                  Area is inside active delivery coverage
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setAreaForm(null); setApprovingReqId(null); }}
                    className="border border-line px-4 py-2 text-xs uppercase tracking-widest text-muted hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="bg-white px-5 py-2 text-xs font-semibold uppercase tracking-widest text-ink hover:bg-accent disabled:opacity-50"
                  >
                    {busy ? 'Saving…' : 'Save Area'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {hierarchyLoading ? (
            <div className="py-10"><Spinner /></div>
          ) : (
            <div className="overflow-x-auto border border-line bg-surface">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-line bg-ink text-[0.62rem] uppercase tracking-[0.2em] text-muted">
                  <tr>
                    <th className="px-4 py-3">Area / Neighbourhood</th>
                    <th className="px-4 py-3">City / Town</th>
                    <th className="px-4 py-3">LGA</th>
                    <th className="px-4 py-3">Zone</th>
                    <th className="px-4 py-3">Fee</th>
                    <th className="px-4 py-3">Coverage</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredAreas.map((n) => {
                    const zone = n.zone || zoneById.get(n.zone_id);
                    const effFee =
                      n.delivery_fee !== null && n.delivery_fee !== undefined
                        ? Number(n.delivery_fee)
                        : Number(zone?.delivery_fee || 0);
                    return (
                      <tr key={n.id} className="hover:bg-ink/40">
                        <td className="px-4 py-3 font-medium text-white">{n.name}</td>
                        <td className="px-4 py-3 text-muted">{cityById.get(n.city_id)?.name || '—'}</td>
                        <td className="px-4 py-3 text-muted">{lgaById.get(n.lga_id)?.name || '—'}</td>
                        <td className="px-4 py-3 text-muted">{zone?.name || 'Custom'}</td>
                        <td className="px-4 py-3 font-semibold text-white">
                          {formatPrice(effFee)}
                          {n.delivery_fee !== null && n.delivery_fee !== undefined && (
                            <span className="ml-1.5 text-[0.58rem] uppercase text-accent">(Area Price)</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => saveDeliveryNeighbourhood({ ...n, is_active: !n.is_active }),
                                `${n.name} coverage updated`,
                              )
                            }
                            className={`border px-2 py-0.5 text-[0.6rem] uppercase tracking-wider ${
                              n.is_active
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                            }`}
                          >
                            {n.is_active ? 'Active' : 'Outside Coverage'}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setAreaForm({
                                  ...n,
                                  delivery_fee: n.delivery_fee === null ? '' : String(n.delivery_fee),
                                })
                              }
                              aria-label={`Edit ${n.name}`}
                              className="flex h-8 w-8 items-center justify-center border border-line text-white hover:border-white"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!window.confirm(`Delete "${n.name}"?`)) return;
                                runAction(() => deleteDeliveryNeighbourhood(n.id, selectedStateId), 'Neighbourhood deleted');
                              }}
                              aria-label={`Delete ${n.name}`}
                              className="flex h-8 w-8 items-center justify-center border border-line text-red-400 hover:border-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredAreas.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted">
                        No neighbourhoods match this filter yet. Click &ldquo;Add Neighbourhood&rdquo; to create one.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== VIEW 2: DELIVERY ZONES ==================== */}
      {view === 'zones' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted">
              Manage delivery pricing tiers across Nigeria. Editing a zone fee automatically updates all linked areas that don&apos;t have a custom fee override.
            </p>
            <button
              type="button"
              onClick={() =>
                setZoneForm({
                  name: '',
                  description: '',
                  delivery_fee: 4500,
                  eta_text: '2–4 working days',
                  is_active: true,
                })
              }
              className="inline-flex min-h-11 shrink-0 items-center gap-2 bg-white px-4 text-xs font-semibold uppercase tracking-[0.18em] text-ink hover:bg-accent"
            >
              <Plus className="h-4 w-4" /> New Zone
            </button>
          </div>

          {zoneForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!zoneForm.name.trim()) return;
                runAction(async () => {
                  await saveDeliveryZone(zoneForm);
                  setZoneForm(null);
                }, zoneForm.id ? 'Delivery zone updated' : 'Delivery zone created', false);
              }}
              className="border border-white/40 bg-surface p-5 space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">Zone Name *</label>
                  <input
                    required
                    value={zoneForm.name}
                    onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })}
                    placeholder="e.g. Lagos Island & Lekki"
                    className="field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">Fee (₦) *</label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    required
                    value={zoneForm.delivery_fee}
                    onChange={(e) => setZoneForm({ ...zoneForm, delivery_fee: e.target.value })}
                    className="field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">Estimated Timeline</label>
                  <input
                    value={zoneForm.eta_text}
                    onChange={(e) => setZoneForm({ ...zoneForm, eta_text: e.target.value })}
                    placeholder="2–4 working days"
                    className="field"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[0.62rem] uppercase tracking-widest text-muted">Description</label>
                  <input
                    value={zoneForm.description || ''}
                    onChange={(e) => setZoneForm({ ...zoneForm, description: e.target.value })}
                    placeholder="Areas or dispatch corridors in this tier"
                    className="field"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-white">
                  <input
                    type="checkbox"
                    checked={zoneForm.is_active !== false}
                    onChange={(e) => setZoneForm({ ...zoneForm, is_active: e.target.checked })}
                  />
                  Zone Active
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setZoneForm(null)} className="border border-line px-4 py-2 text-xs uppercase text-muted hover:text-white">
                    Cancel
                  </button>
                  <button type="submit" disabled={busy} className="bg-white px-5 py-2 text-xs font-semibold uppercase text-ink hover:bg-accent">
                    Save Zone
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {zones.map((z) => (
              <div key={z.id} className="flex items-start justify-between gap-4 border border-line bg-surface p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-white">{z.name}</p>
                    <span className={`border px-1.5 py-0.5 text-[0.58rem] uppercase ${z.is_active ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/40 text-amber-300'}`}>
                      {z.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <p className="text-xs text-accent font-semibold">
                    {formatPrice(z.delivery_fee)} · <span className="font-normal text-muted">{z.eta_text}</span>
                  </p>
                  {z.description && <p className="text-xs text-muted">{z.description}</p>}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setZoneForm(z)}
                    className="flex h-8 w-8 items-center justify-center border border-line text-white hover:border-white"
                    aria-label={`Edit ${z.name}`}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!window.confirm(`Delete delivery zone "${z.name}"?`)) return;
                      runAction(() => deleteDeliveryZone(z.id), 'Zone deleted', false);
                    }}
                    className="flex h-8 w-8 items-center justify-center border border-line text-red-400 hover:border-red-400"
                    aria-label={`Delete ${z.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== VIEW 3: CITIES & LGAs ==================== */}
      {view === 'cities_lgas' && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Cities Column */}
          <div className="space-y-3 border border-line bg-surface p-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-xs font-semibold uppercase tracking-widest text-white">
                Cities / Towns ({hierarchy.cities.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  setCityForm({
                    state_id: selectedStateId,
                    name: '',
                    is_active: true,
                    linkedLgaIds: [],
                  })
                }
                className="inline-flex items-center gap-1.5 bg-white px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-wider text-ink"
              >
                <Plus className="h-3.5 w-3.5" /> Add City
              </button>
            </div>

            {cityForm && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!cityForm.name.trim()) return;
                  const { linkedLgaIds, ...cityPayload } = cityForm;
                  runAction(async () => {
                    await saveDeliveryCity(cityPayload, linkedLgaIds);
                    setCityForm(null);
                  }, cityForm.id ? 'City updated' : 'City added');
                }}
                className="space-y-3 border border-white/40 bg-ink p-4"
              >
                <input
                  required
                  value={cityForm.name}
                  onChange={(e) => setCityForm({ ...cityForm, name: e.target.value })}
                  placeholder="City / Town name"
                  className="field"
                />
                <div>
                  <p className="mb-1.5 text-[0.62rem] uppercase tracking-widest text-muted">
                    Link Genuine LGAs to This City:
                  </p>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 border border-line p-2 text-xs">
                    {hierarchy.lgas.map((l) => {
                      const checked = cityForm.linkedLgaIds.includes(l.id);
                      return (
                        <label key={l.id} className="flex items-center gap-1.5 text-white">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...cityForm.linkedLgaIds, l.id]
                                : cityForm.linkedLgaIds.filter((x) => x !== l.id);
                              setCityForm({ ...cityForm, linkedLgaIds: next });
                            }}
                          />
                          <span className="truncate">{l.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setCityForm(null)} className="border border-line px-3 py-1.5 text-xs uppercase text-muted">Cancel</button>
                  <button type="submit" disabled={busy} className="bg-white px-4 py-1.5 text-xs font-semibold uppercase text-ink">Save City</button>
                </div>
              </form>
            )}

            <ul className="max-h-96 divide-y divide-line overflow-y-auto text-xs">
              {hierarchy.cities.map((c) => {
                const linkedIds = hierarchy.cityLgas.filter((cl) => cl.city_id === c.id).map((cl) => cl.lga_id);
                return (
                  <li key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="font-medium text-white">{c.name}</p>
                      <p className="text-[0.65rem] text-muted">{linkedIds.length} linked LGA(s)</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() => saveDeliveryCity({ ...c, is_active: !c.is_active }), `${c.name} updated`)
                        }
                        className={`border px-2 py-0.5 text-[0.58rem] uppercase ${c.is_active ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/40 text-amber-300'}`}
                      >
                        {c.is_active ? 'Active' : 'Inactive'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCityForm({ ...c, linkedLgaIds: linkedIds })}
                        className="border border-line p-1.5 text-white hover:border-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm(`Delete city "${c.name}"?`)) return;
                          runAction(() => deleteDeliveryCity(c.id, selectedStateId), 'City deleted');
                        }}
                        className="border border-line p-1.5 text-red-400 hover:border-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* LGAs Column */}
          <div className="space-y-3 border border-line bg-surface p-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-xs font-semibold uppercase tracking-widest text-white">
                Local Government Areas ({hierarchy.lgas.length})
              </h3>
              <button
                type="button"
                onClick={() => setLgaForm({ state_id: selectedStateId, name: '', is_active: true })}
                className="inline-flex items-center gap-1.5 bg-white px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-wider text-ink"
              >
                <Plus className="h-3.5 w-3.5" /> Add LGA
              </button>
            </div>

            {lgaForm && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!lgaForm.name.trim()) return;
                  runAction(async () => {
                    await saveDeliveryLga(lgaForm);
                    setLgaForm(null);
                  }, lgaForm.id ? 'LGA updated' : 'LGA added');
                }}
                className="flex gap-2 border border-white/40 bg-ink p-3"
              >
                <input
                  required
                  value={lgaForm.name}
                  onChange={(e) => setLgaForm({ ...lgaForm, name: e.target.value })}
                  placeholder="Official LGA name"
                  className="field flex-1"
                />
                <button type="submit" disabled={busy} className="bg-white px-4 text-xs font-semibold uppercase text-ink">Save</button>
                <button type="button" onClick={() => setLgaForm(null)} className="border border-line px-3 text-xs uppercase text-muted">Cancel</button>
              </form>
            )}

            <ul className="max-h-96 divide-y divide-line overflow-y-auto text-xs">
              {hierarchy.lgas.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-2.5">
                  <span className="text-white">{l.name}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => runAction(() => saveDeliveryLga({ ...l, is_active: !l.is_active }), `${l.name} updated`)}
                      className={`border px-2 py-0.5 text-[0.58rem] uppercase ${l.is_active ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/40 text-amber-300'}`}
                    >
                      {l.is_active ? 'Active' : 'Outside Coverage'}
                    </button>
                    <button type="button" onClick={() => setLgaForm(l)} className="border border-line p-1.5 text-white hover:border-white">
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`Delete LGA "${l.name}"?`)) return;
                        runAction(() => deleteDeliveryLga(l.id, selectedStateId), 'LGA deleted');
                      }}
                      className="border border-line p-1.5 text-red-400 hover:border-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* ==================== VIEW 4: ALL 37 STATES COVERAGE ==================== */}
      {view === 'states' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                placeholder="Search 36 states + FCT…"
                value={stateSearch}
                onChange={(e) => setStateSearch(e.target.value)}
                className="field pl-9"
              />
            </div>
            <button
              type="button"
              onClick={() => setStateForm({ country: 'Nigeria', name: '', code: '', is_active: true, sort_order: states.length + 1 })}
              className="inline-flex min-h-11 items-center gap-2 bg-white px-4 text-xs font-semibold uppercase tracking-[0.18em] text-ink hover:bg-accent"
            >
              <Globe className="h-4 w-4" /> Add State
            </button>
          </div>

          {stateForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!stateForm.name.trim()) return;
                runAction(async () => {
                  await saveDeliveryState(stateForm);
                  setStateForm(null);
                }, 'State saved', false);
              }}
              className="grid gap-3 border border-white/40 bg-surface p-4 sm:grid-cols-4"
            >
              <input required value={stateForm.name} onChange={(e) => setStateForm({ ...stateForm, name: e.target.value })} placeholder="State name" className="field" />
              <input value={stateForm.code || ''} onChange={(e) => setStateForm({ ...stateForm, code: e.target.value })} placeholder="Code (e.g. OY)" className="field" />
              <select value={stateForm.default_zone_id || ''} onChange={(e) => setStateForm({ ...stateForm, default_zone_id: e.target.value || null })} className="field">
                <option value="">Default Zone</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="flex-1 bg-white text-xs font-semibold uppercase text-ink">Save</button>
                <button type="button" onClick={() => setStateForm(null)} className="border border-line px-3 text-xs uppercase text-muted">Cancel</button>
              </div>
            </form>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredStates.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 border border-line bg-surface p-3.5 text-xs">
                <div>
                  <p className="font-semibold text-white">{s.name}</p>
                  <p className="text-[0.65rem] text-muted">{s.code || 'NG'} · {s.default_zone?.name || 'Custom'}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => runAction(() => saveDeliveryState({ ...s, is_active: !s.is_active }), `${s.name} updated`, false)}
                    className={`border px-2 py-1 text-[0.58rem] uppercase ${s.is_active ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}
                  >
                    {s.is_active ? 'Active' : 'Outside'}
                  </button>
                  <button type="button" onClick={() => setStateForm(s)} className="border border-line p-1.5 text-white hover:border-white">
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!window.confirm(`Delete "${s.name}"?`)) return;
                      runAction(() => deleteDeliveryState(s.id), 'State deleted', false);
                    }}
                    className="border border-line p-1.5 text-red-400 hover:border-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== VIEW 5: UNLISTED NEIGHBOURHOOD REPORTS ==================== */}
      {view === 'requests' && (
        <div className="space-y-3">
          {requests.length === 0 ? (
            <div className="border border-line bg-surface p-10 text-center text-xs text-muted">
              <MapPin className="mx-auto mb-3 h-7 w-7 opacity-40" />
              No unlisted neighbourhood reports submitted by customers yet.
            </div>
          ) : (
            <div className="divide-y divide-line border border-line bg-surface text-xs">
              {requests.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-white">{r.neighbourhood_name}</p>
                      <span className={`border px-2 py-0.5 text-[0.58rem] uppercase ${
                        r.status === 'approved'
                          ? 'border-emerald-500/40 text-emerald-300'
                          : r.status === 'rejected'
                            ? 'border-red-500/40 text-red-300'
                            : 'border-amber-500/40 text-amber-300'
                      }`}>
                        {r.status}
                      </span>
                    </div>
                    <p className="text-muted">
                      {[r.lga_name, r.city_name, r.state_name, r.country].filter(Boolean).join(', ')}
                      {r.nearest_bus_stop ? ` · Nearest Bus Stop: ${r.nearest_bus_stop}` : ''}
                    </p>
                    {r.customer_email && <p className="text-[0.68rem] text-muted">Reported by: {r.customer_email}</p>}
                  </div>
                  {r.status === 'pending' && (
                    <div className="flex gap-2">
                      {r.state_id && r.city_id && r.lga_id && (
                        <button
                          type="button"
                          onClick={async () => {
                            setSelectedStateId(r.state_id);
                            await loadStateDetails(r.state_id);
                            setApprovingReqId(r.id);
                            setAreaForm({
                              state_id: r.state_id,
                              city_id: r.city_id,
                              lga_id: r.lga_id,
                              zone_id: zones[0]?.id || '',
                              name: r.neighbourhood_name,
                              delivery_fee: '',
                              eta_text: '',
                              is_active: true,
                            });
                            setView('areas');
                          }}
                          className="inline-flex items-center gap-1 bg-white px-3 py-1.5 text-[0.65rem] font-semibold uppercase text-ink hover:bg-accent"
                        >
                          <Check className="h-3.5 w-3.5" /> Add &amp; Set Price
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => runAction(() => updateLocationRequestStatus(r.id, 'rejected'), 'Request dismissed', false)}
                        className="border border-line px-3 py-1.5 text-[0.65rem] uppercase text-muted hover:text-white"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
