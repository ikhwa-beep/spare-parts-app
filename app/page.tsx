'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { BrowserMultiFormatReader } from '@zxing/library';
import {
  Activity,
  ArrowLeft,
  Barcode,
  Camera,
  ClipboardList,
  ClipboardPlus,
  Factory,
  FileText,
  Lock,
  LogOut,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  Asset,
  Line,
  MaintenanceRequisition,
  PRIORITY_BADGE_CLASSES,
  Part,
  Plant,
  Profile,
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
  STATUS_BADGE_CLASSES,
  UserRole,
  WO_STATUSES,
  canManageSystem,
  getAppBaseUrl,
  isStaffRole,
} from '@/lib/types';
import {
  computeReliabilityMetrics,
  formatDuration,
  formatHours,
  getReqDowntimeMinutes,
  getReqOpenedAt,
  getReqRepairMinutes,
  diffMinutes,
} from '@/lib/metrics';
import { uploadAssetDoc } from '@/lib/upload';
import AssetQrModal from '@/components/AssetQrModal';
import AssetQrScannerModal from '@/components/AssetQrScannerModal';
import RequisitionFormModal from '@/components/RequisitionFormModal';
import PrintableRequisition from '@/components/PrintableRequisition';
import PerformanceDashboard from '@/components/PerformanceDashboard';
import UserManagement from '@/components/UserManagement';
import type { Session } from '@supabase/supabase-js';

type ModuleView = 'HOME' | 'PARTS' | 'ASSETS' | 'REQUISITIONS' | 'PERFORMANCE' | 'USERS';

function BarcodeSvg({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (ref.current && value) {
      try {
        JsBarcode(ref.current, value, {
          format: 'CODE128',
          width: 1.5,
          height: 36,
          displayValue: true,
          fontSize: 10,
        });
      } catch {
        // Ignore invalid barcode characters
      }
    }
  }, [value]);
  return <svg ref={ref} className="max-w-full" />;
}

export default function PlantSystemApp() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [moduleView, setModuleView] = useState<ModuleView>('HOME');

  // Auth form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Public QR Scanner
  const [showAssetQrScanner, setShowAssetQrScanner] = useState(false);

  // Data state
  const [parts, setParts] = useState<Part[]>([]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [requisitions, setRequisitions] = useState<MaintenanceRequisition[]>([]);
  const [technicianOptions, setTechnicianOptions] = useState<
    Pick<Profile, 'id' | 'full_name' | 'email' | 'job_title'>[]
  >([]);

  // Spare parts UI
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [categories, setCategories] = useState([
    'Mechanical',
    'Electrical',
    'Pneumatic',
    'Consumables',
  ]);
  const [showAddPart, setShowAddPart] = useState(false);
  const [activePart, setActivePart] = useState<Part | null>(null);
  const [stockType, setStockType] = useState<'IN' | 'OUT' | null>(null);
  const [txQty, setTxQty] = useState(1);
  const [txReason, setTxReason] = useState('');
  const [newPart, setNewPart] = useState({
    part_number: '',
    name: '',
    category: 'Mechanical',
    quantity: 0,
    min_stock: 5,
    unit: 'pcs',
    location: 'Rack A1',
  });

  // Barcode scanner (Spare parts)
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scanMode, setScanMode] = useState<'SEARCH' | 'STOCK_IN' | 'STOCK_OUT'>('SEARCH');
  const [scanMessage, setScanMessage] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);

  // Asset Management UI
  const [selectedPlantId, setSelectedPlantId] = useState<string>('ALL');
  const [selectedLineId, setSelectedLineId] = useState<string>('ALL');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [qrModalAsset, setQrModalAsset] = useState<Asset | null>(null);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [newPlant, setNewPlant] = useState({ code: '', name: '' });
  const [newLine, setNewLine] = useState({ plant_id: '', code: '', name: '' });
  const [manualFile, setManualFile] = useState<File | null>(null);
  const [schematicFile, setSchematicFile] = useState<File | null>(null);
  const [newAsset, setNewAsset] = useState({
    line_id: '',
    asset_no: '',
    name: '',
    asset_type: 'Machine',
    serial_number: '',
    manufacture_year: 2026,
    certification: '',
    operating_pressure: '',
    design_pressure: '',
    operating_temperature: '',
    design_temperature: '',
    capacity: '',
  });

  // Requisitions UI
  const [reqStatusFilter, setReqStatusFilter] = useState<string>('ALL');
  const [reqSearch, setReqSearch] = useState('');
  const [showReqModal, setShowReqModal] = useState(false);
  const [editingReq, setEditingReq] = useState<MaintenanceRequisition | null>(null);
  const [printReq, setPrintReq] = useState<MaintenanceRequisition | null>(null);

  const userRole: UserRole = profile?.role || 'requestor';
  const isMgr = canManageSystem(userRole);
  const isStaff = isStaffRole(userRole);
  const displayName = profile?.full_name || session?.user?.email || 'User';

  const loadTechnicianOptions = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_technician_options');
    if (!error && data) {
      setTechnicianOptions(data);
    }
  }, []);

  const loadAllData = useCallback(async () => {
    const [pRes, plRes, lRes, aRes, rRes] = await Promise.all([
      supabase.from('parts').select('*').order('name'),
      supabase.from('plants').select('*').order('name'),
      supabase.from('lines').select('*').order('name'),
      supabase.from('assets').select('*').order('name'),
      supabase
        .from('maintenance_requisitions')
        .select('*')
        .order('opened_at', { ascending: false }),
    ]);

    if (pRes.data) {
      setParts(pRes.data as Part[]);
      const dbCats = Array.from(
        new Set(pRes.data.map((x) => x.category).filter(Boolean))
      ) as string[];
      setCategories((prev) => Array.from(new Set([...prev, ...dbCats])));
    }
    if (plRes.data) setPlants(plRes.data as Plant[]);
    if (lRes.data) setLines(lRes.data as Line[]);
    if (aRes.data) setAssets(aRes.data as Asset[]);
    if (rRes.data) setRequisitions(rRes.data as MaintenanceRequisition[]);
    loadTechnicianOptions();
  }, [loadTechnicianOptions]);

  const loadProfileAndData = useCallback(
    async (s: Session) => {
      const { data: prof } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', s.user.id)
        .maybeSingle();

      if (prof && !prof.is_active) {
        await supabase.auth.signOut();
        setAuthError('Your account has been disabled. Please contact an Administrator.');
        setProfile(null);
        setSession(null);
        return;
      }

      const resolvedProfile: Profile = (prof as Profile) || {
        id: s.user.id,
        email: s.user.email || '',
        full_name: s.user.email?.split('@')[0] || 'User',
        role: 'requestor',
        is_active: true,
      };
      setProfile(resolvedProfile);

      if (isStaffRole(resolvedProfile.role)) {
        await loadAllData();
      }
    },
    [loadAllData]
  );

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session: initial } }) => {
      setSession(initial);
      if (initial) {
        await loadProfileAndData(initial);
      }
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) {
        loadProfileAndData(nextSession);
      } else {
        setProfile(null);
        setModuleView('HOME');
      }
    });

    return () => subscription.unsubscribe();
  }, [loadProfileAndData]);

  // Spare parts barcode scanner effect
  useEffect(() => {
    if (isScannerOpen && videoRef.current) {
      const reader = new BrowserMultiFormatReader();
      codeReaderRef.current = reader;
      reader
        .decodeFromVideoDevice(null, videoRef.current, (result) => {
          if (result) {
            const code = result.getText();
            const found = parts.find(
              (p) => p.part_number.toLowerCase() === code.toLowerCase()
            );
            if (scanMode === 'SEARCH') {
              setSearchTerm(code);
              setIsScannerOpen(false);
            } else if (found) {
              setActivePart(found);
              setStockType(scanMode === 'STOCK_IN' ? 'IN' : 'OUT');
              setIsScannerOpen(false);
            } else {
              setScanMessage(`Barcode "${code}" not found.`);
            }
          }
        })
        .catch(() => setScanMessage('Camera permission denied or unavailable.'));
    } else {
      codeReaderRef.current?.reset();
    }
    return () => codeReaderRef.current?.reset();
  }, [isScannerOpen, scanMode, parts]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setAuthError(error.message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAssetQrDetected = (text: string) => {
    setShowAssetQrScanner(false);
    try {
      // Handle full URL like https://domain/asset/<uuid>
      const url = new URL(text);
      const match = url.pathname.match(/\/asset\/([^/]+)/);
      if (match?.[1]) {
        router.push(`/asset/${match[1]}`);
        return;
      }
    } catch {
      // Not a URL — try UUID or asset_no
    }
    const byNo = assets.find((a) => a.asset_no.toLowerCase() === text.trim().toLowerCase());
    if (byNo) {
      router.push(`/asset/${byNo.id}`);
      return;
    }
    router.push(`/asset/${encodeURIComponent(text.trim())}`);
  };

  const generateSku = (cat: string) =>
    `${(cat || 'SKU').slice(0, 3).toUpperCase()}-${Math.floor(100000 + Math.random() * 900000)}`;

  const handleCreatePart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr) return;
    const { error } = await supabase.from('parts').insert([newPart]);
    if (error) return alert(error.message);
    setShowAddPart(false);
    loadAllData();
  };

  const handleStockTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr || !activePart || !stockType) return;
    const nextQty =
      stockType === 'IN' ? activePart.quantity + txQty : activePart.quantity - txQty;
    if (nextQty < 0) return alert('Quantity cannot go below 0.');
    const { error } = await supabase
      .from('parts')
      .update({ quantity: nextQty })
      .eq('id', activePart.id);
    if (error) return alert(error.message);
    await supabase.from('stock_logs').insert([
      {
        part_id: activePart.id,
        type: stockType,
        quantity: txQty,
        reason: txReason || stockType,
        performed_by: session?.user?.id || null,
        performed_by_name: displayName,
      },
    ]);
    setStockType(null);
    setActivePart(null);
    setTxQty(1);
    setTxReason('');
    loadAllData();
  };

  const handleCreatePlant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr) return;
    const { error } = await supabase.from('plants').insert([newPlant]);
    if (error) return alert(error.message);
    setNewPlant({ code: '', name: '' });
    loadAllData();
  };

  const handleCreateLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr) return;
    if (!newLine.plant_id) return alert('Select a plant first.');
    const { error } = await supabase.from('lines').insert([newLine]);
    if (error) return alert(error.message);
    setNewLine({ plant_id: newLine.plant_id, code: '', name: '' });
    loadAllData();
  };

  const openEditAsset = (asset: Asset) => {
    setEditingAsset(asset);
    setManualFile(null);
    setSchematicFile(null);
    setNewAsset({
      line_id: asset.line_id || '',
      asset_no: asset.asset_no || '',
      name: asset.name || '',
      asset_type: asset.asset_type || 'Machine',
      serial_number: asset.serial_number || '',
      manufacture_year: asset.manufacture_year || new Date().getFullYear(),
      certification: asset.certification || '',
      operating_pressure: asset.operating_pressure || '',
      design_pressure: asset.design_pressure || '',
      operating_temperature: asset.operating_temperature || '',
      design_temperature: asset.design_temperature || '',
      capacity: asset.capacity || '',
    });
    setShowAssetModal(true);
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr) return;
    if (!newAsset.line_id) return alert('Select a line first.');
    try {
      const oem_manual_url = manualFile
        ? await uploadAssetDoc(manualFile, 'manuals')
        : editingAsset?.oem_manual_url || null;
      const schematic_url = schematicFile
        ? await uploadAssetDoc(schematicFile, 'schematics')
        : editingAsset?.schematic_url || null;

      const payload = { ...newAsset, oem_manual_url, schematic_url };
      const res = editingAsset
        ? await supabase.from('assets').update(payload).eq('id', editingAsset.id)
        : await supabase.from('assets').insert([payload]);

      if (res.error) return alert(res.error.message);
      setManualFile(null);
      setSchematicFile(null);
      setEditingAsset(null);
      setShowAssetModal(false);
      loadAllData();
    } catch (err) {
      alert('File upload failed: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleDeleteAsset = async (asset: Asset) => {
    if (!isMgr) return;
    const ok = window.confirm(
      `Delete "${asset.name}" (${asset.asset_no})? Linked maintenance requisitions will stay, with asset reference cleared.`
    );
    if (!ok) return;
    const { error } = await supabase.from('assets').delete().eq('id', asset.id);
    if (error) return alert('Delete failed: ' + error.message);
    if (selectedAsset?.id === asset.id) setSelectedAsset(null);
    loadAllData();
  };

  const handlePrintAllQrLabels = async (list: Asset[]) => {
    if (!list.length) return alert('No assets to print.');
    const base = getAppBaseUrl();
    const cardsHtml: string[] = [];
    for (const a of list) {
      const line = lines.find((l) => l.id === a.line_id);
      const plant = plants.find((p) => p.id === line?.plant_id);
      const dataUrl = await QRCode.toDataURL(`${base}/asset/${a.id}`, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      cardsHtml.push(`
        <div class="card">
          <div class="code">${a.asset_no}</div>
          <div class="name">${a.name}</div>
          <div class="meta">${plant?.name || ''} ${line?.name ? '→ ' + line.name : ''}</div>
          <img src="${dataUrl}" />
          <div class="hint">Scan for info &amp; request</div>
        </div>
      `);
    }
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(`<!doctype html>
<html>
<head>
  <title>All Asset QR Labels</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 16px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
    .card { border: 1.5px solid #0f172a; border-radius: 10px; padding: 12px; text-align: center; page-break-inside: avoid; }
    .code { font-family: monospace; font-size: 13px; font-weight: bold; }
    .name { font-size: 13px; font-weight: bold; margin: 2px 0; }
    .meta { font-size: 10px; color: #475569; margin-bottom: 6px; }
    img { width: 140px; height: 140px; }
    .hint { font-size: 9px; color: #334155; margin-top: 4px; }
  </style>
</head>
<body>
  <div class="grid">${cardsHtml.join('')}</div>
  <script>window.onload = () => window.print();</script>
</body>
</html>`);
    win.document.close();
  };

  const triggerPrintForm = (r: MaintenanceRequisition) => {
    setPrintReq(r);
    setTimeout(() => window.print(), 250);
  };

  const visibleLines = useMemo(
    () => (selectedPlantId === 'ALL' ? lines : lines.filter((l) => l.plant_id === selectedPlantId)),
    [lines, selectedPlantId]
  );

  const visibleAssets = useMemo(
    () =>
      assets.filter((a) => {
        if (selectedLineId !== 'ALL') return a.line_id === selectedLineId;
        if (selectedPlantId !== 'ALL') {
          const lineIds = lines
            .filter((l) => l.plant_id === selectedPlantId)
            .map((l) => l.id);
          return lineIds.includes(a.line_id);
        }
        return true;
      }),
    [assets, lines, selectedPlantId, selectedLineId]
  );

  const filteredParts = useMemo(
    () =>
      parts.filter((p) => {
        const q = searchTerm.toLowerCase();
        return (
          (!q ||
            p.name.toLowerCase().includes(q) ||
            p.part_number.toLowerCase().includes(q) ||
            (p.location || '').toLowerCase().includes(q)) &&
          (selectedCategory === 'All' || p.category === selectedCategory)
        );
      }),
    [parts, searchTerm, selectedCategory]
  );

  const filteredRequisitions = useMemo(
    () =>
      requisitions.filter((r) => {
        if (reqStatusFilter !== 'ALL' && r.status !== reqStatusFilter) return false;
        const q = reqSearch.trim().toLowerCase();
        if (!q) return true;
        return (
          r.requisition_no.toLowerCase().includes(q) ||
          (r.work_order_no || '').toLowerCase().includes(q) ||
          r.equipment_name.toLowerCase().includes(q) ||
          (r.location || '').toLowerCase().includes(q) ||
          r.requested_by_name.toLowerCase().includes(q)
        );
      }),
    [requisitions, reqStatusFilter, reqSearch]
  );

  const reliability = useMemo(() => computeReliabilityMetrics(requisitions), [requisitions]);
  const openReqCount = requisitions.filter((r) => r.status !== 'Completed').length;
  const lowStockCount = parts.filter((p) => p.quantity <= p.min_stock).length;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-slate-500 text-sm">
        Loading [TG] Maintenance Operations Hub...
      </div>
    );
  }

  // ==================== PUBLIC LANDING / STAFF LOGIN ====================
  if (!session) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-900 p-4">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {/* Requestor Quick Portal (NO LOGIN NEEDED) */}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-7 shadow-xl flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-200/70 text-amber-900 text-xs font-bold">
                No Login Required
              </div>
              <h1 className="text-2xl font-bold text-slate-900">
                Operator &amp; Requestor Portal
              </h1>
              <p className="text-sm text-slate-700 leading-relaxed">
                Need to report a machine breakdown or request maintenance? Submit a Maintenance Requisition Form directly or scan the machine&apos;s QR code label.
              </p>
            </div>

            <div className="space-y-3">
              <Link
                href="/request"
                className="w-full py-3.5 px-4 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition"
              >
                <ClipboardPlus className="w-5 h-5" />
                Submit Maintenance Request
              </Link>
              <button
                type="button"
                onClick={() => setShowAssetQrScanner(true)}
                className="w-full py-3 px-4 bg-white hover:bg-slate-50 border border-amber-300 text-slate-900 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
              >
                <QrCode className="w-5 h-5 text-amber-700" />
                Scan Asset QR Code
              </button>
            </div>
          </div>

          {/* Staff Login Card */}
          <div className="bg-white rounded-2xl p-7 shadow-xl flex flex-col justify-center space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-slate-900 text-white rounded-xl">
                <Factory className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-bold text-lg text-slate-900">Staff Login</h2>
                <p className="text-xs text-slate-500">
                  Administrator · Engineer · Maintenance Technician
                </p>
              </div>
            </div>

            {!isSupabaseConfigured && (
              <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-lg">
                Configure <b>NEXT_PUBLIC_SUPABASE_URL</b> and <b>NEXT_PUBLIC_SUPABASE_ANON_KEY</b> in <code>.env.local</code> before signing in.
              </div>
            )}

            {authError && (
              <p className="text-xs bg-red-50 text-red-700 p-2.5 rounded-lg flex items-center gap-2 border border-red-200">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                {authError}
              </p>
            )}

            <form onSubmit={handleAuth} className="space-y-3">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full px-3.5 py-2.5 border rounded-lg text-sm"
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full px-3.5 py-2.5 border rounded-lg text-sm"
              />
              <button
                disabled={authBusy}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-medium disabled:opacity-60"
              >
                {authBusy ? 'Signing In...' : 'Sign In'}
              </button>
            </form>

            <p className="text-[11px] text-slate-400 text-center">
              Technician accounts are created by your Engineer or Administrator.
            </p>
          </div>
        </div>

        {showAssetQrScanner && (
          <AssetQrScannerModal
            onDetected={handleAssetQrDetected}
            onClose={() => setShowAssetQrScanner(false)}
          />
        )}
      </main>
    );
  }

  // ==================== LOGGED-IN REQUESTOR VIEW ====================
  if (!isStaff) {
    return (
      <div className="min-h-screen bg-slate-100 text-slate-900">
        <header className="bg-white border-b">
          <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between">
            <div>
              <h1 className="font-bold text-sm sm:text-base">Requestor Portal</h1>
              <p className="text-[11px] text-slate-500">{displayName} · Requestor</p>
            </div>
            <button
              onClick={() => supabase.auth.signOut()}
              className="flex items-center gap-1.5 px-3 py-2 border rounded-lg text-xs font-medium hover:bg-red-50 hover:text-red-700"
            >
              <LogOut className="w-3.5 h-3.5" /> Logout
            </button>
          </div>
        </header>

        <main className="max-w-xl mx-auto px-4 py-10 space-y-4">
          <div className="bg-white rounded-2xl border p-6 text-center space-y-4 shadow-sm">
            <ClipboardList className="w-10 h-10 text-amber-600 mx-auto" />
            <h2 className="text-xl font-bold">Submit a Maintenance Request</h2>
            <p className="text-sm text-slate-500">
              Your account has Requestor access. Use the form below or scan an Asset QR code to report equipment issues.
            </p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <Link
                href="/request"
                className="px-5 py-2.5 bg-slate-900 text-white rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5"
              >
                <ClipboardPlus className="w-4 h-4" /> Open Request Form
              </Link>
              <button
                type="button"
                onClick={() => setShowAssetQrScanner(true)}
                className="px-5 py-2.5 border rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50"
              >
                <QrCode className="w-4 h-4" /> Scan Asset QR
              </button>
            </div>
          </div>
        </main>

        {showAssetQrScanner && (
          <AssetQrScannerModal
            onDetected={handleAssetQrDetected}
            onClose={() => setShowAssetQrScanner(false)}
          />
        )}
      </div>
    );
  }

  // ==================== STAFF OPERATIONS HUB ====================
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <PrintableRequisition r={printReq} />

      <div className="print:hidden">
        {/* Top Bar */}
        <header className="bg-white border-b sticky top-0 z-10">
          <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              {moduleView !== 'HOME' && (
                <button
                  onClick={() => setModuleView('HOME')}
                  className="p-2 rounded-lg border hover:bg-slate-50 shrink-0"
                  title="Main Menu"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                <h1 className="font-bold text-sm sm:text-base truncate">
                  {moduleView === 'HOME' && '[TG] Maintenance Operations Hub'}
                  {moduleView === 'PARTS' && '1. Spare Part Inventory'}
                  {moduleView === 'ASSETS' && '2. Asset Management'}
                  {moduleView === 'REQUISITIONS' && '3. Maintenance Requests & Work Orders'}
                  {moduleView === 'PERFORMANCE' && '4. Performance & Reliability KPIs'}
                  {moduleView === 'USERS' && '5. User Account Management'}
                </h1>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="truncate">{displayName}</span>
                  <span
                    className={`px-2 py-0.2 rounded-full border text-[10px] font-semibold shrink-0 ${ROLE_BADGE_CLASSES[userRole]}`}
                  >
                    {ROLE_LABELS[userRole]}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowAssetQrScanner(true)}
                className="p-2 border rounded-lg hover:bg-slate-50"
                title="Scan Asset QR Code"
              >
                <QrCode className="w-4 h-4" />
              </button>
              <button
                onClick={loadAllData}
                className="p-2 border rounded-lg hover:bg-slate-50"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                onClick={() => supabase.auth.signOut()}
                className="flex items-center gap-1.5 px-3 py-2 border rounded-lg text-xs font-medium hover:bg-red-50 hover:text-red-700"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
          {/* MAIN MODULE LAUNCHER */}
          {moduleView === 'HOME' && (
            <div className="space-y-5">
              {/* Quick KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border rounded-xl p-4">
                  <div className="text-[11px] text-slate-500 font-semibold">Active Work Orders</div>
                  <div className="text-2xl font-bold text-amber-700 mt-1">{openReqCount}</div>
                </div>
                <div className="bg-white border rounded-xl p-4">
                  <div className="text-[11px] text-slate-500 font-semibold">Avg Repair Time (MTTR)</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {formatDuration(reliability.mttrMinutes)}
                  </div>
                </div>
                <div className="bg-white border rounded-xl p-4">
                  <div className="text-[11px] text-slate-500 font-semibold">MTBF</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {reliability.mtbfMinutes !== null ? formatHours(reliability.mtbfMinutes) : 'N/A'}
                  </div>
                </div>
                <div className="bg-white border rounded-xl p-4">
                  <div className="text-[11px] text-slate-500 font-semibold">Low Stock Parts</div>
                  <div className={`text-2xl font-bold mt-1 ${lowStockCount > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {lowStockCount}
                  </div>
                </div>
              </div>

              {/* Module Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <button
                  onClick={() => setModuleView('PARTS')}
                  className="bg-white p-6 rounded-2xl border hover:border-slate-900 text-left shadow-sm transition space-y-3"
                >
                  <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                    <Package className="w-6 h-6" />
                  </div>
                  <div className="font-bold text-lg">1. Spare Part Inventory</div>
                  <p className="text-sm text-slate-500">
                    {isMgr
                      ? 'Stock In/Out, barcodes, label printing & camera scan.'
                      : 'View available stock levels & locations for Work Orders.'}
                  </p>
                  <div className="text-xs font-semibold text-slate-700">
                    {parts.length} SKUs · {lowStockCount} low stock
                  </div>
                </button>

                <button
                  onClick={() => setModuleView('ASSETS')}
                  className="bg-white p-6 rounded-2xl border hover:border-slate-900 text-left shadow-sm transition space-y-3"
                >
                  <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                    <Factory className="w-6 h-6" />
                  </div>
                  <div className="font-bold text-lg">2. Asset Management</div>
                  <p className="text-sm text-slate-500">
                    Plant → Line → Machine, specs, manuals, schematics &amp; QR labels.
                  </p>
                  <div className="text-xs font-semibold text-slate-700">
                    {plants.length} Plants · {assets.length} Assets
                  </div>
                </button>

                <button
                  onClick={() => setModuleView('REQUISITIONS')}
                  className="bg-white p-6 rounded-2xl border hover:border-slate-900 text-left shadow-sm transition space-y-3"
                >
                  <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                    <ClipboardList className="w-6 h-6" />
                  </div>
                  <div className="font-bold text-lg">3. Maintenance Requests</div>
                  <p className="text-sm text-slate-500">
                    TG-MAINT-F-011-1, signatures, photo evidence, timers &amp; parts.
                  </p>
                  <div className="text-xs font-semibold text-amber-700">
                    {openReqCount} Active Work Orders
                  </div>
                </button>

                <button
                  onClick={() => setModuleView('PERFORMANCE')}
                  className="bg-white p-6 rounded-2xl border hover:border-slate-900 text-left shadow-sm transition space-y-3"
                >
                  <div className="w-12 h-12 rounded-xl bg-blue-600 text-white flex items-center justify-center">
                    <Activity className="w-6 h-6" />
                  </div>
                  <div className="font-bold text-lg">4. Performance &amp; KPIs</div>
                  <p className="text-sm text-slate-500">
                    Repair time (MTTR), MTTF, MTBF, availability &amp; team efficiency.
                  </p>
                  <div className="text-xs font-semibold text-blue-700">
                    {reliability.completedWos} Completed WOs analyzed
                  </div>
                </button>

                {isMgr && (
                  <button
                    onClick={() => setModuleView('USERS')}
                    className="bg-white p-6 rounded-2xl border hover:border-slate-900 text-left shadow-sm transition space-y-3"
                  >
                    <div className="w-12 h-12 rounded-xl bg-purple-700 text-white flex items-center justify-center">
                      <Users className="w-6 h-6" />
                    </div>
                    <div className="font-bold text-lg">5. User Accounts</div>
                    <p className="text-sm text-slate-500">
                      {userRole === 'admin'
                        ? 'Create and manage Admin, Engineer & Technician accounts.'
                        : 'Add and manage Maintenance Technician accounts.'}
                    </p>
                    <div className="text-xs font-semibold text-purple-700">
                      {ROLE_LABELS[userRole]} Controls
                    </div>
                  </button>
                )}

                <Link
                  href="/request"
                  target="_blank"
                  className="bg-amber-50 p-6 rounded-2xl border border-amber-200 hover:border-amber-500 text-left shadow-sm transition space-y-3"
                >
                  <div className="w-12 h-12 rounded-xl bg-amber-600 text-white flex items-center justify-center">
                    <ClipboardPlus className="w-6 h-6" />
                  </div>
                  <div className="font-bold text-lg text-amber-950">Public Request Form</div>
                  <p className="text-sm text-amber-900/80">
                    Open the no-login requisition link operators use when scanning QRs.
                  </p>
                  <div className="text-xs font-semibold text-amber-800">Opens /request ↗</div>
                </Link>
              </div>
            </div>
          )}

          {/* MODULE 1: SPARE PARTS */}
          {moduleView === 'PARTS' && (
            <div className="space-y-4">
              <div className="bg-white p-4 rounded-xl border flex flex-wrap gap-3 justify-between items-center">
                <div className="flex flex-wrap gap-2 items-center">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search SKU or name"
                      className="pl-9 pr-3 py-2 border rounded-lg text-sm"
                    />
                  </div>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="px-3 py-2 border rounded-lg text-sm bg-white"
                  >
                    <option value="All">All Categories</option>
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setScanMode('SEARCH');
                      setIsScannerOpen(true);
                    }}
                    className="px-3 py-2 bg-slate-800 text-white rounded-lg text-xs flex items-center gap-1"
                  >
                    <Camera className="w-4 h-4" /> Scan
                  </button>
                  {isMgr && (
                    <>
                      <button
                        onClick={() => {
                          setScanMode('STOCK_IN');
                          setIsScannerOpen(true);
                        }}
                        className="px-3 py-2 bg-emerald-600 text-white rounded-lg text-xs flex items-center gap-1"
                      >
                        <Barcode className="w-4 h-4" /> Scan In
                      </button>
                      <button
                        onClick={() => {
                          setScanMode('STOCK_OUT');
                          setIsScannerOpen(true);
                        }}
                        className="px-3 py-2 bg-rose-600 text-white rounded-lg text-xs flex items-center gap-1"
                      >
                        <Barcode className="w-4 h-4" /> Scan Out
                      </button>
                      <button
                        onClick={() => {
                          setNewPart({
                            part_number: generateSku('Mechanical'),
                            name: '',
                            category: 'Mechanical',
                            quantity: 0,
                            min_stock: 5,
                            unit: 'pcs',
                            location: 'Rack A1',
                          });
                          setShowAddPart(true);
                        }}
                        className="px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium flex items-center gap-1"
                      >
                        <Plus className="w-4 h-4" /> Add Part
                      </button>
                    </>
                  )}
                </div>
              </div>

              {!isMgr && (
                <div className="bg-blue-50 border border-blue-200 text-blue-900 rounded-xl p-3 text-xs">
                  Read-only inventory view. Spare parts are automatically deducted when issued inside a Work Order.
                </div>
              )}

              <div className="bg-white rounded-xl border overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="p-3">SKU</th>
                      <th className="p-3">Name &amp; Location</th>
                      <th className="p-3">Barcode</th>
                      <th className="p-3 text-center">Qty</th>
                      {isMgr && <th className="p-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredParts.map((p) => {
                      const low = p.quantity <= p.min_stock;
                      return (
                        <tr key={p.id}>
                          <td className="p-3 font-mono text-xs font-semibold">{p.part_number}</td>
                          <td className="p-3">
                            <div className="font-medium text-slate-900">{p.name}</div>
                            <div className="text-xs text-slate-400">
                              {p.category} · {p.location || '—'}
                            </div>
                          </td>
                          <td className="p-3">
                            <BarcodeSvg value={p.part_number} />
                          </td>
                          <td className="p-3 text-center">
                            <span
                              className={`font-semibold px-2.5 py-1 rounded-full text-xs ${
                                low
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {p.quantity} {p.unit}
                            </span>
                          </td>
                          {isMgr && (
                            <td className="p-3 text-right space-x-1 whitespace-nowrap">
                              <button
                                onClick={() => {
                                  setActivePart(p);
                                  setStockType('IN');
                                }}
                                className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded text-xs font-medium"
                              >
                                + In
                              </button>
                              <button
                                onClick={() => {
                                  setActivePart(p);
                                  setStockType('OUT');
                                }}
                                className="px-2.5 py-1 bg-rose-50 text-rose-700 rounded text-xs font-medium"
                              >
                                - Out
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULE 2: ASSET MANAGEMENT */}
          {moduleView === 'ASSETS' && (
            <div className="space-y-4">
              {isMgr && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <form
                    onSubmit={handleCreatePlant}
                    className="bg-white p-4 rounded-xl border flex flex-wrap gap-2 items-end"
                  >
                    <div className="flex-1 min-w-[110px]">
                      <label className="text-[11px] font-semibold text-slate-500">Plant Code</label>
                      <input
                        required
                        value={newPlant.code}
                        onChange={(e) => setNewPlant({ ...newPlant, code: e.target.value })}
                        placeholder="PLT-02"
                        className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                      />
                    </div>
                    <div className="flex-[2] min-w-[160px]">
                      <label className="text-[11px] font-semibold text-slate-500">Plant Name</label>
                      <input
                        required
                        value={newPlant.name}
                        onChange={(e) => setNewPlant({ ...newPlant, name: e.target.value })}
                        placeholder="Dry Mortar Plant"
                        className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                      />
                    </div>
                    <button className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium">
                      + Plant
                    </button>
                  </form>

                  <form
                    onSubmit={handleCreateLine}
                    className="bg-white p-4 rounded-xl border flex flex-wrap gap-2 items-end"
                  >
                    <div className="flex-1 min-w-[120px]">
                      <label className="text-[11px] font-semibold text-slate-500">Plant</label>
                      <select
                        required
                        value={newLine.plant_id}
                        onChange={(e) => setNewLine({ ...newLine, plant_id: e.target.value })}
                        className="w-full px-2 py-1.5 border rounded-lg text-sm bg-white"
                      >
                        <option value="">Select</option>
                        {plants.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1 min-w-[90px]">
                      <label className="text-[11px] font-semibold text-slate-500">Line Code</label>
                      <input
                        required
                        value={newLine.code}
                        onChange={(e) => setNewLine({ ...newLine, code: e.target.value })}
                        placeholder="L-01"
                        className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                      />
                    </div>
                    <div className="flex-1 min-w-[130px]">
                      <label className="text-[11px] font-semibold text-slate-500">Line Name</label>
                      <input
                        required
                        value={newLine.name}
                        onChange={(e) => setNewLine({ ...newLine, name: e.target.value })}
                        placeholder="Mixing Line 1"
                        className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                      />
                    </div>
                    <button className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium">
                      + Line
                    </button>
                  </form>
                </div>
              )}

              {/* Filter & Actions */}
              <div className="bg-white p-4 rounded-xl border flex flex-wrap gap-3 justify-between items-center">
                <div className="flex flex-wrap gap-2 items-center">
                  <select
                    value={selectedPlantId}
                    onChange={(e) => {
                      setSelectedPlantId(e.target.value);
                      setSelectedLineId('ALL');
                    }}
                    className="px-3 py-2 border rounded-lg text-sm bg-white"
                  >
                    <option value="ALL">All Plants</option>
                    {plants.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedLineId}
                    onChange={(e) => setSelectedLineId(e.target.value)}
                    className="px-3 py-2 border rounded-lg text-sm bg-white"
                  >
                    <option value="ALL">All Lines</option>
                    {visibleLines.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrintAllQrLabels(visibleAssets)}
                    className="px-3.5 py-2 border rounded-lg text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50"
                  >
                    <QrCode className="w-4 h-4" /> Print All QR Labels
                  </button>
                  {isMgr && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAsset(null);
                        setManualFile(null);
                        setSchematicFile(null);
                        setNewAsset({
                          line_id: visibleLines[0]?.id || '',
                          asset_no: '',
                          name: '',
                          asset_type: 'Machine',
                          serial_number: '',
                          manufacture_year: new Date().getFullYear(),
                          certification: '',
                          operating_pressure: '',
                          design_pressure: '',
                          operating_temperature: '',
                          design_temperature: '',
                          capacity: '',
                        });
                        setShowAssetModal(true);
                      }}
                      className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" /> Add Equipment / Machine
                    </button>
                  )}
                </div>
              </div>

              {/* Asset Table */}
              <div className="bg-white rounded-xl border overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="p-3">Asset No.</th>
                      <th className="p-3">Name</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Plant → Line</th>
                      <th className="p-3 text-center">Repairs</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleAssets.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-400">
                          No assets found.
                        </td>
                      </tr>
                    ) : (
                      visibleAssets.map((a) => {
                        const line = lines.find((l) => l.id === a.line_id);
                        const plant = plants.find((pl) => pl.id === line?.plant_id);
                        const historyCount = requisitions.filter((r) => r.asset_id === a.id).length;

                        return (
                          <tr
                            key={a.id}
                            onClick={() => setSelectedAsset(a)}
                            className="hover:bg-slate-50 cursor-pointer transition"
                          >
                            <td className="p-3 font-mono text-xs font-bold text-slate-700 whitespace-nowrap">
                              {a.asset_no}
                            </td>
                            <td className="p-3 font-medium text-slate-900">{a.name}</td>
                            <td className="p-3">
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                {a.asset_type}
                              </span>
                            </td>
                            <td className="p-3 text-xs text-slate-600 whitespace-nowrap">
                              {plant?.name || '—'} → {line?.name || '—'}
                            </td>
                            <td className="p-3 text-center">
                              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                {historyCount}
                              </span>
                            </td>
                            <td className="p-3 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setQrModalAsset(a);
                                }}
                                className="px-2.5 py-1 border border-slate-900/20 bg-slate-50 rounded text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-100"
                              >
                                <QrCode className="w-3.5 h-3.5" /> QR
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedAsset(a);
                                }}
                                className="px-2.5 py-1 border rounded text-xs font-medium hover:bg-slate-100"
                              >
                                View
                              </button>
                              {isMgr && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditAsset(a);
                                    }}
                                    className="px-2.5 py-1 border border-slate-300 rounded text-xs font-medium hover:bg-slate-100"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteAsset(a);
                                    }}
                                    className="px-2.5 py-1 border border-rose-200 text-rose-700 bg-rose-50 rounded text-xs font-medium hover:bg-rose-100"
                                  >
                                    Delete
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Asset Detail Modal */}
              {selectedAsset && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
                  <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="text-xs font-mono text-slate-500">
                          {selectedAsset.asset_no} · {selectedAsset.asset_type}
                        </div>
                        <h3 className="text-xl font-bold">{selectedAsset.name}</h3>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setQrModalAsset(selectedAsset)}
                          className="px-3 py-1.5 border rounded-lg text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50"
                        >
                          <QrCode className="w-4 h-4" /> QR Code
                        </button>
                        <button onClick={() => setSelectedAsset(null)}>
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs bg-slate-50 p-3 rounded-xl">
                      <div><b>Serial No.:</b> {selectedAsset.serial_number || '—'}</div>
                      <div><b>Year:</b> {selectedAsset.manufacture_year || '—'}</div>
                      <div><b>Certification:</b> {selectedAsset.certification || '—'}</div>
                      <div><b>Op. Pressure:</b> {selectedAsset.operating_pressure || '—'}</div>
                      <div><b>Design Pressure:</b> {selectedAsset.design_pressure || '—'}</div>
                      <div><b>Op. Temp:</b> {selectedAsset.operating_temperature || '—'}</div>
                      <div><b>Design Temp:</b> {selectedAsset.design_temperature || '—'}</div>
                      <div><b>Capacity:</b> {selectedAsset.capacity || '—'}</div>
                    </div>

                    <div className="flex flex-wrap gap-3 text-xs">
                      {selectedAsset.oem_manual_url && (
                        <a
                          href={selectedAsset.oem_manual_url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-2 border rounded-lg flex items-center gap-1.5 hover:bg-slate-50"
                        >
                          <FileText className="w-4 h-4" /> OEM Manual
                        </a>
                      )}
                      {selectedAsset.schematic_url && (
                        <a
                          href={selectedAsset.schematic_url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-2 border rounded-lg flex items-center gap-1.5 hover:bg-slate-50"
                        >
                          <Wrench className="w-4 h-4" /> Electrical Schematic
                        </a>
                      )}
                      <Link
                        href={`/request?assetId=${selectedAsset.id}`}
                        target="_blank"
                        className="px-3 py-2 bg-amber-600 text-white rounded-lg flex items-center gap-1.5 hover:bg-amber-700 font-medium"
                      >
                        <ClipboardPlus className="w-4 h-4" /> New Request for Asset
                      </Link>
                    </div>

                    <div className="space-y-2">
                      <h4 className="font-bold text-sm">Repair History</h4>
                      {requisitions
                        .filter((r) => r.asset_id === selectedAsset.id)
                        .map((r) => (
                          <div key={r.id} className="p-3 border rounded-lg text-xs flex justify-between gap-2">
                            <div>
                              <b>{r.requisition_no}</b> ({r.maintenance_type}) — {r.fault_description}
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {r.req_date} · Duration: {formatDuration(getReqRepairMinutes(r) ?? getReqDowntimeMinutes(r))}
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 h-fit rounded-full border font-semibold ${STATUS_BADGE_CLASSES[r.status] || 'bg-slate-100'}`}>
                              {r.status}
                            </span>
                          </div>
                        ))}
                      {requisitions.filter((r) => r.asset_id === selectedAsset.id).length === 0 && (
                        <p className="text-xs text-slate-400">No repair history recorded yet.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODULE 3: MAINTENANCE REQUISITIONS & WORK ORDERS */}
          {moduleView === 'REQUISITIONS' && (
            <div className="space-y-4">
              <div className="bg-white p-4 rounded-xl border flex flex-wrap gap-3 justify-between items-center">
                <div className="flex flex-wrap gap-2 items-center">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      value={reqSearch}
                      onChange={(e) => setReqSearch(e.target.value)}
                      placeholder="Search Req, WO, equipment..."
                      className="pl-9 pr-3 py-2 border rounded-lg text-xs"
                    />
                  </div>
                  <select
                    value={reqStatusFilter}
                    onChange={(e) => setReqStatusFilter(e.target.value)}
                    className="px-3 py-2 border rounded-lg text-xs bg-white"
                  >
                    <option value="ALL">All Statuses</option>
                    {WO_STATUSES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/request"
                    target="_blank"
                    className="px-3 py-2 border rounded-lg text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50"
                  >
                    Public Form ↗
                  </Link>
                  {isMgr && (
                    <button
                      onClick={() => {
                        setEditingReq(null);
                        setShowReqModal(true);
                      }}
                      className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" /> New Maintenance Request
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-xl border overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="p-3">Req / WO No.</th>
                      <th className="p-3">Equipment</th>
                      <th className="p-3">Type / Priority</th>
                      <th className="p-3 text-center">Duration</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredRequisitions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-400">
                          No maintenance requisitions found.
                        </td>
                      </tr>
                    ) : (
                      filteredRequisitions.map((r) => {
                        const isLockedForTech = !isMgr && r.status === 'Completed';
                        const elapsed =
                          r.status === 'Completed'
                            ? getReqRepairMinutes(r) ?? getReqDowntimeMinutes(r)
                            : diffMinutes(getReqOpenedAt(r), new Date().toISOString());

                        return (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="p-3 font-mono text-xs whitespace-nowrap">
                              <div className="font-bold text-slate-900">{r.requisition_no}</div>
                              <div className="text-slate-400">{r.work_order_no || 'No WO'}</div>
                            </td>
                            <td className="p-3">
                              <div className="font-medium text-slate-900">{r.equipment_name}</div>
                              <div className="text-xs text-slate-500">
                                {r.location || r.department_area || '—'} · Req by {r.requested_by_name}
                              </div>
                            </td>
                            <td className="p-3 text-xs space-y-1">
                              <div>{r.maintenance_type}</div>
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  PRIORITY_BADGE_CLASSES[r.priority_level] || 'bg-slate-100'
                                }`}
                              >
                                {r.priority_level}
                              </span>
                            </td>
                            <td className="p-3 text-center text-xs font-mono whitespace-nowrap">
                              {formatDuration(elapsed)}
                              <div className="text-[10px] text-slate-400 font-sans">
                                {r.status === 'Completed' ? 'Repair Time' : 'Elapsed'}
                              </div>
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <span
                                className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${
                                  STATUS_BADGE_CLASSES[r.status] || 'bg-slate-100'
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                            <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                onClick={() => {
                                  setEditingReq(r);
                                  setShowReqModal(true);
                                }}
                                className="px-2.5 py-1 border rounded text-xs font-medium hover:bg-slate-100 inline-flex items-center gap-1"
                              >
                                {isLockedForTech && <Lock className="w-3 h-3 text-slate-500" />}
                                {isLockedForTech ? 'View' : 'Work Order'}
                              </button>
                              <button
                                onClick={() => triggerPrintForm(r)}
                                className="px-2.5 py-1 border rounded text-xs hover:bg-slate-100 inline-flex items-center gap-1"
                              >
                                <Printer className="w-3.5 h-3.5" /> Print
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULE 4: PERFORMANCE & RELIABILITY KPIs */}
          {moduleView === 'PERFORMANCE' && (
            <PerformanceDashboard
              requisitions={requisitions}
              assets={assets}
              lines={lines}
              plants={plants}
            />
          )}

          {/* MODULE 5: USER ACCOUNTS (ADMIN / ENGINEER) */}
          {moduleView === 'USERS' && isMgr && (
            <UserManagement
              currentUserRole={userRole}
              onUsersChanged={loadTechnicianOptions}
            />
          )}
        </main>

        {/* MODALS */}
        {showAddPart && isMgr && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <form onSubmit={handleCreatePart} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3">
              <h3 className="font-bold text-lg">Add Spare Part</h3>
              <div className="flex gap-2">
                <input
                  required
                  value={newPart.part_number}
                  onChange={(e) => setNewPart({ ...newPart, part_number: e.target.value })}
                  className="flex-1 px-3 py-2 border rounded-lg text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() =>
                    setNewPart({ ...newPart, part_number: generateSku(newPart.category) })
                  }
                  className="px-3 py-2 bg-slate-100 rounded-lg text-xs font-semibold"
                >
                  Auto
                </button>
              </div>
              <input
                required
                value={newPart.name}
                onChange={(e) => setNewPart({ ...newPart, name: e.target.value })}
                placeholder="Part name"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newPart.category}
                  onChange={(e) =>
                    setNewPart({
                      ...newPart,
                      category: e.target.value,
                      part_number: generateSku(e.target.value),
                    })
                  }
                  className="px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <input
                  value={newPart.location}
                  onChange={(e) => setNewPart({ ...newPart, location: e.target.value })}
                  placeholder="Location"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  min={0}
                  value={newPart.quantity}
                  onChange={(e) => setNewPart({ ...newPart, quantity: +e.target.value })}
                  placeholder="Qty"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  type="number"
                  min={0}
                  value={newPart.min_stock}
                  onChange={(e) => setNewPart({ ...newPart, min_stock: +e.target.value })}
                  placeholder="Min"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newPart.unit}
                  onChange={(e) => setNewPart({ ...newPart, unit: e.target.value })}
                  placeholder="Unit"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddPart(false)}
                  className="px-4 py-2 border rounded-lg text-sm"
                >
                  Cancel
                </button>
                <button className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm">
                  Save
                </button>
              </div>
            </form>
          </div>
        )}

        {stockType && activePart && isMgr && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <form onSubmit={handleStockTx} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-3">
              <h3 className="font-bold text-lg">
                Stock {stockType}: {activePart.name}
              </h3>
              <input
                type="number"
                min={1}
                value={txQty}
                onChange={(e) => setTxQty(+e.target.value)}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
              <input
                value={txReason}
                onChange={(e) => setTxReason(e.target.value)}
                placeholder="PO / Work Order / Reason"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStockType(null)}
                  className="px-4 py-2 border rounded-lg text-sm"
                >
                  Cancel
                </button>
                <button className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm">
                  Confirm
                </button>
              </div>
            </form>
          </div>
        )}

        {isScannerOpen && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="font-bold">Scan Barcode ({scanMode})</h3>
                <button onClick={() => setIsScannerOpen(false)}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <video ref={videoRef} className="w-full aspect-video bg-black rounded-lg object-cover" />
              {scanMessage && <p className="text-xs text-red-600">{scanMessage}</p>}
            </div>
          </div>
        )}

        {showAssetModal && isMgr && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <form
              onSubmit={handleSaveAsset}
              className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-3 max-h-[90vh] overflow-y-auto"
            >
              <h3 className="font-bold text-lg">
                {editingAsset ? `Edit Asset (${editingAsset.asset_no})` : 'Add Equipment / Machine'}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  required
                  value={newAsset.line_id}
                  onChange={(e) => setNewAsset({ ...newAsset, line_id: e.target.value })}
                  className="px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Select Line</option>
                  {lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newAsset.asset_type}
                  onChange={(e) => setNewAsset({ ...newAsset, asset_type: e.target.value })}
                  className="px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="Machine">Machine</option>
                  <option value="Equipment">Equipment</option>
                </select>
                <input
                  required
                  value={newAsset.asset_no}
                  onChange={(e) => setNewAsset({ ...newAsset, asset_no: e.target.value })}
                  placeholder="Asset No."
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  required
                  value={newAsset.name}
                  onChange={(e) => setNewAsset({ ...newAsset, name: e.target.value })}
                  placeholder="Name"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.serial_number}
                  onChange={(e) => setNewAsset({ ...newAsset, serial_number: e.target.value })}
                  placeholder="Serial Number"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  type="number"
                  value={newAsset.manufacture_year}
                  onChange={(e) => setNewAsset({ ...newAsset, manufacture_year: +e.target.value })}
                  placeholder="Year"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.certification}
                  onChange={(e) => setNewAsset({ ...newAsset, certification: e.target.value })}
                  placeholder="Certification (CE, DOSH, ASME)"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.capacity}
                  onChange={(e) => setNewAsset({ ...newAsset, capacity: e.target.value })}
                  placeholder="Capacity"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.operating_pressure}
                  onChange={(e) => setNewAsset({ ...newAsset, operating_pressure: e.target.value })}
                  placeholder="Operating Pressure"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.design_pressure}
                  onChange={(e) => setNewAsset({ ...newAsset, design_pressure: e.target.value })}
                  placeholder="Design Pressure"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.operating_temperature}
                  onChange={(e) =>
                    setNewAsset({ ...newAsset, operating_temperature: e.target.value })
                  }
                  placeholder="Operating Temp"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
                <input
                  value={newAsset.design_temperature}
                  onChange={(e) =>
                    setNewAsset({ ...newAsset, design_temperature: e.target.value })
                  }
                  placeholder="Design Temp"
                  className="px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="border rounded-lg p-2">
                  OEM Manual (PDF)
                  <input
                    type="file"
                    accept=".pdf,image/*"
                    onChange={(e) => setManualFile(e.target.files?.[0] || null)}
                    className="block mt-1"
                  />
                </label>
                <label className="border rounded-lg p-2">
                  Electrical Schematic
                  <input
                    type="file"
                    accept=".pdf,image/*"
                    onChange={(e) => setSchematicFile(e.target.files?.[0] || null)}
                    className="block mt-1"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAssetModal(false);
                    setEditingAsset(null);
                  }}
                  className="px-4 py-2 border rounded-lg text-sm"
                >
                  Cancel
                </button>
                <button className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm">
                  {editingAsset ? 'Update Asset' : 'Save Asset'}
                </button>
              </div>
            </form>
          </div>
        )}

        {qrModalAsset && (
          <AssetQrModal
            asset={qrModalAsset}
            line={lines.find((l) => l.id === qrModalAsset.line_id)}
            plant={plants.find(
              (p) => p.id === lines.find((l) => l.id === qrModalAsset.line_id)?.plant_id
            )}
            onClose={() => setQrModalAsset(null)}
          />
        )}

        {showAssetQrScanner && (
          <AssetQrScannerModal
            onDetected={handleAssetQrDetected}
            onClose={() => setShowAssetQrScanner(false)}
          />
        )}

        {showReqModal && (
          <RequisitionFormModal
            userRole={userRole}
            userName={displayName}
            editingReq={editingReq}
            assets={assets}
            inventoryParts={parts}
            technicianOptions={technicianOptions}
            onSaved={() => {
              setShowReqModal(false);
              setEditingReq(null);
              loadAllData();
            }}
            onClose={() => {
              setShowReqModal(false);
              setEditingReq(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
