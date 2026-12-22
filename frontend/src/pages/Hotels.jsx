import React, { useEffect, useState } from 'react';
import { Plus, Search, Building2, MapPin, Trash2, Edit2, Star, StarOff, Handshake, Calendar, Image as ImageIcon, X } from 'lucide-react';
import * as hotelService from '../services/hotelService';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/common/Table.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { useConfirm } from '../hooks/useConfirm.jsx';
import { usePermission } from '../hooks/usePermission.js';
import Input from '../components/ui/Input.jsx';
import Pagination from '../components/common/Pagination.jsx';
import HotelFormDrawer from '../components/hotel/HotelFormDrawer.jsx';
import HotelWorkspaceModal from '../components/hotel/HotelWorkspaceModal.jsx';

export default function Hotels() {
  const canCreate = usePermission('hotels', 'create');
  const canEdit = usePermission('hotels', 'update');
  const canDelete = usePermission('hotels', 'delete');
  const [hotels, setHotels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [propertyFilter, setPropertyFilter] = useState(''); // '' | 'own' | 'vendor'
  const [page, setPage] = useState(1);
  const pageSize = 9;
  const [formOpen, setFormOpen] = useState(false);
  const [editingHotel, setEditingHotel] = useState(null);
  const [workspaceHotel, setWorkspaceHotel] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);

  const toast = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = () => {
    setLoading(true);
    hotelService
      .getHotels(debouncedSearch, propertyFilter)
      .then((data) => setHotels(data || []))
      .catch(() => toast.error('Could not load hotels.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, propertyFilter]);

  const handleDelete = async (id, hotelName) => {
    const confirmed = await confirm({
      title: 'Delete property?',
      message: `Are you sure you want to delete ${hotelName} from inventory?`,
      confirmText: 'Delete',
    });
    if (!confirmed) return;
    try {
      await hotelService.deleteHotel(id);
      toast.success('Property deleted successfully.');
      setHotels((prev) => prev.filter((h) => h.id !== id));
    } catch {
      toast.error('Could not delete property.');
    }
  };

  const renderStars = (starStr) => {
    const num = parseInt(starStr?.[0], 10) || 3;
    return (
      <div className="flex gap-0.5 text-amber-400">
        {Array.from({ length: 5 }).map((_, i) =>
          i < num ? <Star key={i} size={12} fill="currentColor" /> : <StarOff key={i} size={12} className="text-slate-200 dark:text-zinc-700" />
        )}
      </div>
    );
  };

  const totalCount = hotels.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const pagedHotels = hotels.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="w-full sm:w-64">
            <Input
              icon={Search}
              placeholder="Search by hotel or city…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-zinc-900 p-1 border border-slate-200/70 dark:border-zinc-800 text-xs font-semibold">
            {[
              { id: '', label: 'All Properties' },
              { id: 'own', label: 'Own Properties' },
              { id: 'vendor', label: 'Vendor Hotels' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => { setPropertyFilter(tab.id); setPage(1); }}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  propertyFilter === tab.id
                    ? 'bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        {canCreate && (
          <button
            className="btn-primary shrink-0"
            onClick={() => {
              setEditingHotel(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} /> Add Property
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton h-64 rounded-2xl" />
          ))}
        </div>
      ) : hotels.length === 0 ? (
        <div className="card text-center py-16 max-w-xl mx-auto space-y-4">
          <div className="w-14 h-14 bg-slate-50 dark:bg-zinc-800 border border-slate-100 dark:border-zinc-700 rounded-full flex items-center justify-center mx-auto text-slate-400">
            <Building2 size={24} />
          </div>
          <div>
            <h3 className="font-bold text-slate-800 dark:text-zinc-100">No properties in inventory</h3>
            <p className="text-xs text-slate-400 mt-1">
              Add your own properties or partner vendor hotels with room categories, photos, and seasonal tariffs.
            </p>
          </div>
          {canCreate && (
            <button
              className="btn-primary mx-auto"
              onClick={() => {
                setEditingHotel(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16} /> Add First Property
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {pagedHotels.map((h) => {
            const isOwn = h.property_type === 'own';
            const totalRooms = (h.rooms_and_rates || []).reduce(
              (sum, r) => sum + Math.max(1, Number(r.totalRooms || 1)),
              0
            );
            const occupiedToday = Number(h.occupied_today_rooms || 0);

            return (
              <div key={h.id} className="card flex flex-col justify-between hover:shadow-md transition duration-200">
                <div className="space-y-3.5">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isOwn
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50'
                              : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-900/50'
                          }`}
                        >
                          {isOwn ? <Building2 size={10} /> : <Handshake size={10} />}
                          {isOwn ? 'Own Property' : 'Vendor Hotel'}
                        </span>
                        {totalRooms > 0 && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 font-semibold">
                            {occupiedToday}/{totalRooms} Occupied Today
                          </span>
                        )}
                      </div>
                      <h4 className="font-bold text-slate-800 dark:text-zinc-100 text-[15px] truncate">{h.name}</h4>
                      <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                        <MapPin size={12} /> {h.city}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {renderStars(h.rating)}
                      <span className="text-[10px] px-2 py-0.5 bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 rounded-full font-bold uppercase tracking-wider">
                        {h.rating || '3 Star'}
                      </span>
                    </div>
                  </div>

                  {(h.address || h.contacts?.length > 0 || h.contact_person) && (
                    <div className="text-xs text-slate-500 dark:text-zinc-400 bg-slate-50/50 dark:bg-zinc-900/40 p-2.5 rounded-xl border border-slate-100 dark:border-zinc-800 space-y-1">
                      {h.address && <p className="leading-relaxed"><strong>Address:</strong> {h.address}</p>}
                      {h.contacts?.length > 0 ? (
                        <div className="space-y-1 pt-1 border-t border-slate-100/70 dark:border-zinc-800 mt-1">
                          {h.contacts.map((c, idx) => (
                            <div key={idx} className="flex justify-between items-center text-[11px] text-slate-600 dark:text-zinc-300">
                              <span>{c.name} <span className="text-[9px] text-slate-400">({c.role || 'Staff'})</span></span>
                              <span className="font-mono text-[10px] text-slate-500">{c.phone}</span>
                            </div>
                          ))}
                        </div>
                      ) : h.contact_person ? (
                        <p className="pt-1 border-t border-slate-100/70 dark:border-zinc-800 mt-1">
                          <strong>Contact:</strong> {h.contact_person} {h.contact_phone && `(${h.contact_phone})`}
                        </p>
                      ) : null}
                    </div>
                  )}

                  {(() => {
                    const gallery = [
                      ...new Set([
                        ...(Array.isArray(h.gallery_images) ? h.gallery_images : []),
                        ...(h.rooms_and_rates || []).flatMap((r) => (Array.isArray(r?.imageUrls) ? r.imageUrls : r?.imageUrl ? [r.imageUrl] : [])),
                      ]),
                    ];
                    if (gallery.length === 0) return null;
                    return (
                      <div className="space-y-1.5 pt-1">
                        <h5 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                          <ImageIcon size={11} /> Stay Gallery ({gallery.length})
                        </h5>
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                          {gallery.slice(0, 6).map((url, idx) => (
                            <button
                              key={`${url}-${idx}`}
                              type="button"
                              onClick={() => setLightboxImage({ url, title: `${h.name} · Photo ${idx + 1}` })}
                              className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-zinc-700 shrink-0 cursor-pointer hover:opacity-90 transition"
                            >
                              <img src={url} alt={`${h.name} ${idx + 1}`} className="w-full h-full object-cover" />
                            </button>
                          ))}
                          {gallery.length > 6 && (
                            <span className="text-[11px] font-semibold text-slate-400 px-1.5 shrink-0">
                              +{gallery.length - 6}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {h.rooms_and_rates?.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <h5 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Rooms & Base Rates (Per Night)
                      </h5>
                      <div className="border border-slate-100 dark:border-zinc-800 rounded-xl overflow-hidden text-xs">
                        <Table className="text-slate-600 dark:text-zinc-300 bg-white dark:bg-zinc-900">
                          <Thead>
                            <Th className="py-1.5 px-3">Room Type</Th>
                            <Th className="py-1.5 px-3 text-right">{isOwn ? 'Op. Cost' : 'Cost'}</Th>
                            <Th className="py-1.5 px-3 text-right">Sell Rate</Th>
                          </Thead>
                          <Tbody>
                            {h.rooms_and_rates.map((r, i) => {
                              const thumb = Array.isArray(r.imageUrls) && r.imageUrls[0] ? r.imageUrls[0] : r.imageUrl;
                              return (
                                <Tr key={i}>
                                  <Td className="py-1.5 px-3 font-medium text-slate-700 dark:text-zinc-200">
                                    <div className="flex items-center gap-2">
                                      {thumb ? (
                                        <button
                                          type="button"
                                          onClick={() => setLightboxImage({ url: thumb, title: `${h.name} — ${r.roomType}` })}
                                          className="w-7 h-7 rounded-md overflow-hidden border border-slate-200 dark:border-zinc-700 shrink-0 cursor-pointer"
                                          title="Preview room photo"
                                        >
                                          <img src={thumb} alt={r.roomType} className="w-full h-full object-cover" />
                                        </button>
                                      ) : (
                                        <span className="w-7 h-7 rounded-md bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-300 shrink-0">
                                          <ImageIcon size={12} />
                                        </span>
                                      )}
                                      <div className="min-w-0">
                                        <div className="truncate font-semibold">{r.roomType}</div>
                                        <div className="text-[10px] text-slate-400">
                                          {Math.max(1, Number(r.totalRooms || 1))} room{Number(r.totalRooms || 1) > 1 ? 's' : ''} · {r.capacity || 2} pax
                                        </div>
                                      </div>
                                    </div>
                                  </Td>
                                  <Td className="py-1.5 px-3 text-right font-mono text-slate-500 dark:text-zinc-400">
                                    ₹{Number(r.costPrice || 0).toLocaleString('en-IN')}
                                  </Td>
                                  <Td className="py-1.5 px-3 text-right font-mono text-brand-600 dark:text-brand-400 font-semibold">
                                    ₹{Number(r.sellingPrice || 0).toLocaleString('en-IN')}
                                  </Td>
                                </Tr>
                              );
                            })}
                          </Tbody>
                        </Table>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-50 dark:border-zinc-800 pt-3.5 mt-4">
                  <button
                    type="button"
                    onClick={() => setWorkspaceHotel(h)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300 border border-brand-200/70 dark:border-brand-900/50 hover:bg-brand-100/70 dark:hover:bg-brand-900/40 text-xs font-semibold transition cursor-pointer"
                  >
                    <Calendar size={13} />
                    <span>Calendar &amp; P&amp;L{Number(h.seasonal_rates_count || 0) > 0 ? ` · ${h.seasonal_rates_count} Season` : ''}</span>
                  </button>
                  <div className="flex items-center gap-2">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingHotel(h);
                          setFormOpen(true);
                        }}
                        className="w-9 h-9 flex items-center justify-center rounded-lg bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-700 transition cursor-pointer"
                        title="Edit Property"
                      >
                        <Edit2 size={15} />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(h.id, h.name)}
                        className="w-9 h-9 flex items-center justify-center rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-500 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition cursor-pointer"
                        title="Delete Property"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          totalCount={totalCount}
          limit={pageSize}
          itemName="properties"
          onPageChange={setPage}
          className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
        />
      )}

      <HotelFormDrawer
        open={formOpen}
        onClose={() => setFormOpen(false)}
        hotel={editingHotel}
        onSaved={load}
      />

      <HotelWorkspaceModal
        open={!!workspaceHotel}
        onClose={() => setWorkspaceHotel(null)}
        hotel={workspaceHotel}
        canEdit={canEdit}
        onChanged={load}
      />

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-2xl w-full bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-800 text-xs text-zinc-200 font-semibold">
              <span>{lightboxImage.title}</span>
              <button type="button" onClick={() => setLightboxImage(null)} className="p-1 rounded-lg hover:bg-zinc-800">
                <X size={16} />
              </button>
            </div>
            <img src={lightboxImage.url} alt={lightboxImage.title} className="w-full max-h-[75vh] object-contain bg-black" />
          </div>
        </div>
      )}
    </div>
  );
}
