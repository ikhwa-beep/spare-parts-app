'use client';

import { useMemo, useState } from 'react';
import { Package, Plus, Search, Trash2, AlertTriangle } from 'lucide-react';
import { Part, WorkOrderPartItem } from '@/lib/types';

interface PartsUsedPickerProps {
  inventoryParts: Part[];
  items: WorkOrderPartItem[];
  originalItems: WorkOrderPartItem[];
  onChange: (items: WorkOrderPartItem[]) => void;
  disabled?: boolean;
}

export default function PartsUsedPicker({
  inventoryParts,
  items,
  originalItems,
  onChange,
  disabled = false,
}: PartsUsedPickerProps) {
  const [search, setSearch] = useState('');
  const [selectedPartId, setSelectedPartId] = useState('');
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');

  const partMap = useMemo(
    () => new Map(inventoryParts.map((p) => [p.id, p])),
    [inventoryParts]
  );

  const originalQtyMap = useMemo(
    () => new Map(originalItems.map((i) => [i.part_id, i.quantity])),
    [originalItems]
  );

  const filteredParts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventoryParts.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.part_number.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.location || '').toLowerCase().includes(q)
      );
    });
  }, [inventoryParts, search]);

  const getMaxAllowed = (partId: string) => {
    const inv = partMap.get(partId);
    const alreadyIssued = originalQtyMap.get(partId) || 0;
    return (inv?.quantity || 0) + alreadyIssued;
  };

  const handleAdd = () => {
    setError('');
    if (!selectedPartId) {
      setError('Please select a spare part from inventory.');
      return;
    }
    const part = partMap.get(selectedPartId);
    if (!part) {
      setError('Selected part not found in inventory.');
      return;
    }
    const addQty = Math.max(1, Math.floor(Number(qty) || 1));
    const existing = items.find((i) => i.part_id === part.id);
    const nextQty = (existing?.quantity || 0) + addQty;
    const maxAllowed = getMaxAllowed(part.id);

    if (maxAllowed <= 0) {
      setError(`"${part.name}" is currently out of stock (0 ${part.unit}).`);
      return;
    }
    if (nextQty > maxAllowed) {
      setError(
        `Insufficient stock for "${part.name}". Max available for this Work Order: ${maxAllowed} ${part.unit}.`
      );
      return;
    }

    if (existing) {
      onChange(
        items.map((i) =>
          i.part_id === part.id ? { ...i, quantity: nextQty } : i
        )
      );
    } else {
      onChange([
        ...items,
        {
          part_id: part.id,
          part_number: part.part_number,
          part_name: part.name,
          quantity: addQty,
          unit: part.unit || 'pcs',
        },
      ]);
    }
    setSelectedPartId('');
    setQty(1);
  };

  const updateItemQty = (partId: string, nextVal: number) => {
    setError('');
    const maxAllowed = getMaxAllowed(partId);
    const safe = Math.max(1, Math.floor(Number(nextVal) || 1));
    if (safe > maxAllowed) {
      const part = partMap.get(partId);
      setError(
        `Max available for ${part?.name || 'this part'} is ${maxAllowed} ${part?.unit || 'pcs'}.`
      );
      return;
    }
    onChange(items.map((i) => (i.part_id === partId ? { ...i, quantity: safe } : i)));
  };

  const removeItem = (partId: string) => {
    setError('');
    onChange(items.filter((i) => i.part_id !== partId));
  };

  return (
    <div className="space-y-2.5 border border-slate-200 rounded-xl p-3 bg-slate-50/70">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
          <Package className="w-3.5 h-3.5 text-slate-500" />
          Parts / Materials Used (Linked to Spare Part Inventory)
        </div>
        <span className="text-[11px] text-slate-500">
          Stock deducts automatically when saved
        </span>
      </div>

      {!disabled && (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter SKU / name..."
              className="w-full pl-8 pr-2.5 py-2 border rounded-lg text-xs bg-white"
            />
          </div>
          <select
            value={selectedPartId}
            onChange={(e) => {
              setSelectedPartId(e.target.value);
              setError('');
            }}
            className="sm:col-span-6 px-2.5 py-2 border rounded-lg text-xs bg-white"
          >
            <option value="">Select spare part from inventory...</option>
            {filteredParts.map((p) => {
              const maxAllowed = getMaxAllowed(p.id);
              const outOfStock = maxAllowed <= 0;
              return (
                <option key={p.id} value={p.id} disabled={outOfStock}>
                  {p.part_number} — {p.name} ({p.quantity} {p.unit} in stock
                  {p.location ? ` · ${p.location}` : ''})
                  {outOfStock ? ' [OUT OF STOCK]' : ''}
                </option>
              );
            })}
          </select>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value)))}
            className="sm:col-span-1 px-2 py-2 border rounded-lg text-xs bg-white text-center"
            title="Quantity"
          />
          <button
            type="button"
            onClick={handleAdd}
            className="sm:col-span-2 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>
      )}

      {error && (
        <p className="text-[11px] bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </p>
      )}

      {items.length === 0 ? (
        <div className="text-xs text-slate-400 bg-white border border-dashed rounded-lg p-3 text-center">
          No spare parts selected from inventory.
        </div>
      ) : (
        <div className="bg-white border rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b text-[10px] uppercase text-slate-500">
              <tr>
                <th className="p-2">SKU</th>
                <th className="p-2">Part Name</th>
                <th className="p-2 text-center">Qty Used</th>
                <th className="p-2 text-center">Current Stock</th>
                {!disabled && <th className="p-2 text-right">Remove</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => {
                const inv = partMap.get(item.part_id);
                const maxAllowed = getMaxAllowed(item.part_id);
                return (
                  <tr key={item.part_id}>
                    <td className="p-2 font-mono font-semibold text-slate-700">
                      {item.part_number}
                    </td>
                    <td className="p-2 text-slate-900">{item.part_name}</td>
                    <td className="p-2 text-center">
                      {disabled ? (
                        <span className="font-semibold">
                          {item.quantity} {item.unit}
                        </span>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, maxAllowed)}
                            value={item.quantity}
                            onChange={(e) => updateItemQty(item.part_id, Number(e.target.value))}
                            className="w-16 px-1.5 py-1 border rounded text-center text-xs"
                          />
                          <span className="text-slate-500">{item.unit}</span>
                        </div>
                      )}
                    </td>
                    <td className="p-2 text-center text-slate-500">
                      {inv ? `${inv.quantity} ${inv.unit}` : '—'}
                    </td>
                    {!disabled && (
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => removeItem(item.part_id)}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          title="Remove part"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
