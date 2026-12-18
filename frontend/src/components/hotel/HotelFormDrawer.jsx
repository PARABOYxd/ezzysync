import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Upload, X, Building2, Handshake, Sparkles } from 'lucide-react';
import Drawer from '../common/Drawer.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Button from '../ui/Button.jsx';
import { uploadFile } from '../../services/uploadService';
import * as hotelService from '../../services/hotelService';
import { useToast } from '../../hooks/useToast.jsx';

const emptyRoom = () => ({
  roomType: '',
  capacity: 2,
  totalRooms: 1,
  unitLabelsText: '',
  costPrice: '',
  sellingPrice: '',
  imageUrls: [],
});

const emptyContact = () => ({ name: '', phone: '', email: '', role: 'Sales' });

export default function HotelFormDrawer({ open, onClose, hotel, onSaved }) {
  const isEdit = !!hotel;
  const [propertyType, setPropertyType] = useState('vendor');
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [rating, setRating] = useState('3 Star');
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [rooms, setRooms] = useState([emptyRoom()]);
  const [contacts, setContacts] = useState([emptyContact()]);
  const [uploadingRoomIdx, setUploadingRoomIdx] = useState(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    if (hotel) {
      setPropertyType(hotel.property_type === 'own' ? 'own' : 'vendor');
      setName(hotel.name || '');
      setCity(hotel.city || '');
      setRating(hotel.rating || '3 Star');
      setAddress(hotel.address || '');
      setDescription(hotel.description || '');
      setRooms(
        hotel.rooms_and_rates?.length
          ? hotel.rooms_and_rates.map((r) => ({
              id: r.id,
              roomType: r.roomType || '',
              capacity: r.capacity || 2,
              totalRooms: r.totalRooms || 1,
              unitLabelsText: Array.isArray(r.unitLabels) ? r.unitLabels.join(', ') : '',
              costPrice: r.costPrice ?? '',
              sellingPrice: r.sellingPrice ?? '',
              imageUrls: Array.isArray(r.imageUrls) ? r.imageUrls : (r.imageUrl ? [r.imageUrl] : []),
            }))
          : [emptyRoom()]
      );
      setContacts(
        hotel.contacts?.length
          ? hotel.contacts
          : hotel.contact_person
            ? [{ name: hotel.contact_person, phone: hotel.contact_phone || '', email: '', role: 'Main' }]
            : [emptyContact()]
      );
    } else {
      setPropertyType('vendor');
      setName('');
      setCity('');
      setRating('3 Star');
      setAddress('');
      setDescription('');
      setRooms([emptyRoom()]);
      setContacts([emptyContact()]);
    }
  }, [open, hotel]);

  const handleRoomChange = (idx, field, value) => {
    setRooms((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
  };

  const handleAutoUnits = (idx) => {
    const room = rooms[idx];
    const count = Math.max(1, Math.min(50, Number.parseInt(room.totalRooms || 1, 10) || 1));
    const startNum = (idx + 1) * 100 + 1;
    const labels = Array.from({ length: count }, (_, i) => String(startNum + i));
    handleRoomChange(idx, 'unitLabelsText', labels.join(', '));
  };

  const handleRoomImagesUpload = async (idx, fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;

    const existing = rooms[idx]?.imageUrls || [];
    const remainingSlots = Math.max(0, 6 - existing.length);
    if (remainingSlots === 0) {
      toast.warning('Maximum 6 photos allowed per room category.');
      return;
    }

    const toUpload = files.slice(0, remainingSlots);
    setUploadingRoomIdx(idx);
    try {
      const uploaded = [];
      for (const f of toUpload) {
        if (f.size > 5 * 1024 * 1024) {
          toast.error(`${f.name} exceeds 5MB limit.`);
          continue;
        }
        const url = await uploadFile(f);
        if (url) uploaded.push(url);
      }
      if (uploaded.length > 0) {
        setRooms((prev) =>
          prev.map((r, i) => (i === idx ? { ...r, imageUrls: [...(r.imageUrls || []), ...uploaded] } : r))
        );
        toast.success(`${uploaded.length} room photo${uploaded.length > 1 ? 's' : ''} uploaded.`);
      }
    } catch {
      toast.error('Failed to upload room image.');
    } finally {
      setUploadingRoomIdx(null);
    }
  };

  const removeRoomImage = (roomIdx, imgIdx) => {
    setRooms((prev) =>
      prev.map((r, i) =>
        i === roomIdx ? { ...r, imageUrls: (r.imageUrls || []).filter((_, j) => j !== imgIdx) } : r
      )
    );
  };

  const handleContactChange = (idx, field, value) => {
    setContacts((prev) => prev.map((c, i) => (i === idx ? { ...c, [field]: value } : c)));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !city.trim()) {
      toast.error('Property Name and City are required.');
      return;
    }

    const cleanedRooms = rooms
      .filter((r) => r.roomType.trim() !== '')
      .map((r) => ({
        id: r.id,
        roomType: r.roomType.trim(),
        capacity: Math.max(1, Number.parseInt(r.capacity || 2, 10) || 2),
        totalRooms: Math.max(1, Number.parseInt(r.totalRooms || 1, 10) || 1),
        unitLabels: String(r.unitLabelsText || '')
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean),
        costPrice: Math.max(0, Number(r.costPrice || 0) || 0),
        sellingPrice: Math.max(0, Number(r.sellingPrice || 0) || 0),
        imageUrls: r.imageUrls || [],
      }));

    const payload = {
      name: name.trim(),
      city: city.trim(),
      rating,
      address: address.trim(),
      description: description.trim(),
      propertyType,
      contactPerson: contacts[0]?.name || '',
      contactPhone: contacts[0]?.phone || '',
      roomsAndRates: cleanedRooms,
      contacts: contacts.filter((c) => c.name.trim() !== ''),
    };

    setSaving(true);
    try {
      if (isEdit) {
        await hotelService.updateHotel(hotel.id, payload);
        toast.success('Property updated successfully.');
      } else {
        await hotelService.createHotel(payload);
        toast.success('Property added successfully.');
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save property details.');
    } finally {
      setSaving(false);
    }
  };

  const isOwn = propertyType === 'own';

  return (
    <Drawer open={open} onClose={onClose} title={isEdit ? 'Edit Property Details' : 'Add New Property'}>
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Own Property vs Vendor Hotel Toggle */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider block">
            Property Ownership Type
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setPropertyType('own')}
              className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition cursor-pointer ${
                isOwn
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 shadow-xs'
                  : 'border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/40 text-slate-600 dark:text-zinc-400'
              }`}
            >
              <Building2 size={18} className={isOwn ? 'text-emerald-600' : 'text-slate-400'} />
              <div>
                <div className="text-xs font-bold">Own Property</div>
                <div className="text-[10px] opacity-80">My hotel / leased rooms</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setPropertyType('vendor')}
              className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition cursor-pointer ${
                !isOwn
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 shadow-xs'
                  : 'border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/40 text-slate-600 dark:text-zinc-400'
              }`}
            >
              <Handshake size={18} className={!isOwn ? 'text-indigo-600' : 'text-slate-400'} />
              <div>
                <div className="text-xs font-bold">Vendor Hotel</div>
                <div className="text-[10px] opacity-80">Partner supplier property</div>
              </div>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Hotel / Property Name *"
            placeholder="e.g. Snow Valley Resort"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            label="City *"
            placeholder="e.g. Manali"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            required
          />
          <Select
            label="Rating Category"
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            options={[
              { value: '3 Star', label: '3 Star Standard' },
              { value: '4 Star', label: '4 Star Deluxe' },
              { value: '5 Star', label: '5 Star Luxury' },
              { value: 'Budget', label: 'Budget / Homestay' },
              { value: 'Boutique', label: 'Boutique / Camp' },
            ]}
          />
          <Input
            label="Address / Location"
            placeholder="e.g. Near Mall Road, Manali"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>

        <Input
          label="Property Notes (Optional)"
          placeholder="Check-in time, parking, amenities, or vendor terms..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        {/* Contact Persons */}
        <div className="space-y-3 border-t border-slate-100 dark:border-zinc-800 pt-4">
          <div className="flex justify-between items-center">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Property Contacts</h4>
            <button
              type="button"
              onClick={() => setContacts((prev) => [...prev, emptyContact()])}
              className="btn-secondary py-1 px-3 text-xs gap-1"
            >
              <Plus size={12} /> Add Contact
            </button>
          </div>

          <div className="space-y-2.5">
            {contacts.map((contact, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-xl bg-slate-50/70 dark:bg-zinc-900/40 border border-slate-100 dark:border-zinc-800">
                <div className="sm:col-span-4">
                  <Input
                    label="Name"
                    placeholder="e.g. Sunil Sharma"
                    value={contact.name}
                    onChange={(e) => handleContactChange(idx, 'name', e.target.value)}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="Role"
                    placeholder="Manager"
                    value={contact.role}
                    onChange={(e) => handleContactChange(idx, 'role', e.target.value)}
                  />
                </div>
                <div className="sm:col-span-4">
                  <Input
                    label="Phone / Email"
                    placeholder="Phone or email"
                    value={contact.phone}
                    onChange={(e) => handleContactChange(idx, 'phone', e.target.value)}
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setContacts((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={contacts.length === 1}
                    className="p-2.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition disabled:opacity-40"
                    title="Remove contact"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Room Categories, Inventory, Rates & Photos */}
        <div className="space-y-3 border-t border-slate-100 dark:border-zinc-800 pt-4">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Room Types, Inventory & Photos
              </h4>
              <p className="text-[11px] text-slate-400">
                {isOwn
                  ? 'Add rooms, count, operating cost vs rack rate, and optional room numbers.'
                  : 'Add vendor room categories, photos, contracted cost, and selling rate.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRooms((prev) => [...prev, emptyRoom()])}
              className="btn-secondary py-1 px-3 text-xs gap-1 shrink-0"
            >
              <Plus size={12} /> Add Room Type
            </button>
          </div>

          <div className="space-y-4">
            {rooms.map((room, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-2xl bg-slate-50/70 dark:bg-zinc-900/50 border border-slate-200/80 dark:border-zinc-800 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-zinc-200">
                    Room Category #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRooms((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={rooms.length === 1}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition disabled:opacity-40"
                    title="Remove room category"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5">
                    <Input
                      label="Room Type *"
                      placeholder="e.g. Double Sharing Deluxe"
                      value={room.roomType}
                      onChange={(e) => handleRoomChange(idx, 'roomType', e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Total Rooms"
                      type="number"
                      min={1}
                      max={500}
                      value={room.totalRooms}
                      onChange={(e) => handleRoomChange(idx, 'totalRooms', e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Max Pax"
                      type="number"
                      min={1}
                      max={20}
                      value={room.capacity}
                      onChange={(e) => handleRoomChange(idx, 'capacity', e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-3 flex gap-2">
                    <Input
                      label={isOwn ? 'Op. Cost ₹' : 'Vendor Cost ₹'}
                      type="number"
                      min={0}
                      placeholder="0"
                      value={room.costPrice}
                      onChange={(e) => handleRoomChange(idx, 'costPrice', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-3">
                    <Input
                      label="Selling Rate ₹/n"
                      type="number"
                      min={0}
                      placeholder="e.g. 3200"
                      value={room.sellingPrice}
                      onChange={(e) => handleRoomChange(idx, 'sellingPrice', e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <Input
                          label="Room Numbers (Optional — comma-separated)"
                          placeholder={isOwn ? 'e.g. 101, 102, 103' : 'Optional allotment IDs'}
                          value={room.unitLabelsText}
                          onChange={(e) => handleRoomChange(idx, 'unitLabelsText', e.target.value)}
                        />
                      </div>
                      {isOwn && (
                        <button
                          type="button"
                          onClick={() => handleAutoUnits(idx)}
                          className="mb-0.5 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition shrink-0 inline-flex items-center gap-1"
                          title="Auto-generate room numbers matching Total Rooms count"
                        >
                          <Sparkles size={12} /> Auto
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Room Photos Uploader */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      Room Photos ({(room.imageUrls || []).length}/6)
                    </span>
                    <label
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                        uploadingRoomIdx === idx
                          ? 'border-slate-200 text-slate-400 cursor-wait'
                          : 'border-brand-500 text-brand-600 bg-white dark:bg-zinc-900 hover:bg-brand-50 dark:hover:bg-brand-950/30 cursor-pointer'
                      }`}
                    >
                      <Upload size={12} />
                      <span>{uploadingRoomIdx === idx ? 'Uploading...' : 'Add Photos'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        disabled={uploadingRoomIdx === idx}
                        onChange={(e) => {
                          handleRoomImagesUpload(idx, e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {(room.imageUrls || []).length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {room.imageUrls.map((url, imgIdx) => (
                        <div
                          key={imgIdx}
                          className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-zinc-700 bg-white group"
                        >
                          <img src={url} alt={`${room.roomType} ${imgIdx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => removeRoomImage(idx, imgIdx)}
                            className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                            title="Remove photo"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-100 dark:border-zinc-800 pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || uploadingRoomIdx !== null}>
            {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Property'}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
