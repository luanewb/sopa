import { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Trash2, ArrowLeft, Calendar, Edit } from 'lucide-react';
import type { CalendarEvent, Category, Promotion } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { formatMoney, SunoModal, todayDateInput } from '../components/SunoUI';

export default function PromotionsPage() {
  const [view, setView] = useState<'list' | 'create'>('list');
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [today, setToday] = useState(todayDateInput());
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [msg, setMsg] = useState('');

  // Form
  const [editId, setEditId] = useState<string | null>(null);
  const [scope, setScope] = useState<'product' | 'order'>('order');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState(10);
  const [minOrder, setMinOrder] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [maxUses, setMaxUses] = useState(0);
  const [requireCode, setRequireCode] = useState(false);
  const [startDate, setStartDate] = useState(todayDateInput());
  const [endDate, setEndDate] = useState(todayDateInput());
  const [notes, setNotes] = useState('');

  // Event modal
  const [eventModal, setEventModal] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(todayDateInput());

  const loadData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (statusFilter) qs.set('status', statusFilter);
      const [pRes, eRes] = await Promise.all([
        apiFetch<{ promotions: Promotion[]; today: string }>(`/api/promotions?${qs.toString()}`),
        apiFetch<{ events: CalendarEvent[] }>('/api/promotions/events'),
      ]);
      setPromotions(pRes.promotions);
      setToday(pRes.today);
      setEvents(eRes.events);
    } catch {
      // ignore
    }
  }, [q, statusFilter]);

  useEffect(() => {
    apiFetch<{ categories: Category[] }>('/api/categories').then((r) => setCategories(r.categories)).catch(() => {});
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreate(p?: Promotion) {
    if (p) {
      setEditId(p.id);
      setScope(p.apply_scope ?? 'order');
      setName(p.name);
      setCode(p.code ?? '');
      setPromoType(p.promo_type);
      setValue(p.value);
      setMinOrder(p.min_order_amount);
      setCategoryId(p.category_id ?? '');
      setMaxUses(p.max_uses ?? 0);
      setRequireCode((p.require_code ?? 0) === 1);
      setStartDate(p.start_date);
      setEndDate(p.end_date);
      setNotes(p.notes ?? '');
    } else {
      setEditId(null);
      setScope('order');
      setName('');
      setCode('');
      setPromoType('percent');
      setValue(10);
      setMinOrder(0);
      setCategoryId('');
      setMaxUses(0);
      setRequireCode(false);
      setStartDate(today);
      setEndDate(today);
      setNotes('');
    }
    setView('create');
  }

  async function savePromo(isActive: number) {
    try {
      const payload = {
        name,
        code,
        apply_scope: scope,
        promo_type: promoType,
        value,
        min_order_amount: minOrder,
        category_id: categoryId || null,
        max_uses: maxUses,
        require_code: requireCode ? 1 : 0,
        start_date: startDate,
        end_date: endDate,
        notes,
        is_active: isActive,
      };
      if (editId) {
        await apiFetch(`/api/promotions/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/promotions', { method: 'POST', body: JSON.stringify(payload) });
      }
      setView('list');
      setMsg('Đã lưu chương trình khuyến mãi.');
      void loadData();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu khuyến mãi.');
    }
  }

  async function saveEvent() {
    if (!evTitle.trim()) return;
    await apiFetch('/api/promotions/events', {
      method: 'POST',
      body: JSON.stringify({ title: evTitle.trim(), event_date: evDate }),
    });
    setEventModal(false);
    setEvTitle('');
    void loadData();
  }

  function getStatusBadge(p: Promotion) {
    if (p.is_active === 0) return <span className="suno-badge suno-badge-orange">Lưu tạm</span>;
    if (p.end_date < today) return <span className="suno-badge suno-badge-gray">Hết hạn</span>;
    if (p.start_date > today) return <span className="suno-badge suno-badge-blue">Chưa bắt đầu</span>;
    return <span className="suno-badge suno-badge-green">Đang chạy</span>;
  }

  if (view === 'create') {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
          <div className="flex items-center gap-4">
            <h3 className="suno-page-title">{editId ? 'Sửa khuyến mãi' : 'Tạo khuyến mãi'}</h3>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" checked={scope === 'product'} onChange={() => setScope('product')} /> Hàng hóa
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" checked={scope === 'order'} onChange={() => setScope('order')} /> Hóa đơn
            </label>
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => void savePromo(0)} className="suno-btn suno-btn-warning">Lưu tạm</button>
            <button type="button" onClick={() => void savePromo(1)} className="suno-btn suno-btn-primary">Lưu và kích hoạt</button>
            <button type="button" onClick={() => setView('list')} className="suno-btn suno-btn-default">
              <ArrowLeft className="w-3.5 h-3.5" /> Trở về
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-[13px]">
          <div className="lg:col-span-8 suno-widget p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Tên chương trình *</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nhập tên chương trình khuyến mãi" className="suno-input w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Mã chương trình</label>
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Hệ thống tự tạo nếu để trống" className="suno-input w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Từ ngày</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="suno-input w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Đến ngày</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="suno-input w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Loại giảm giá</label>
                <select value={promoType} onChange={(e) => setPromoType(e.target.value as 'percent' | 'fixed')} className="suno-select w-full">
                  <option value="percent">Theo phần trăm (%)</option>
                  <option value="fixed">Theo số tiền (VNĐ)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Mức giảm ({promoType === 'percent' ? '%' : 'VNĐ'})</label>
                <input type="number" min={0} value={value} onChange={(e) => setValue(Number(e.target.value) || 0)} className="suno-input w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Đơn hàng từ (VNĐ)</label>
                <input type="number" min={0} value={minOrder} onChange={(e) => setMinOrder(Number(e.target.value) || 0)} className="suno-input w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Số phiếu áp dụng (0 = không giới hạn)</label>
                <input type="number" min={0} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value) || 0)} className="suno-input w-full" />
              </div>
            </div>
            {scope === 'product' && (
              <div>
                <label className="block font-semibold mb-1">Nhóm hàng áp dụng</label>
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="suno-select w-full">
                  <option value="">Tất cả nhóm hàng</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requireCode} onChange={(e) => setRequireCode(e.target.checked)} />
              Áp dụng nhập mã voucher?
            </label>
            <div>
              <label className="block font-semibold mb-1">Ghi chú</label>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-[#d5d5d5] rounded-[3px] p-2" />
            </div>
          </div>

          <div className="lg:col-span-4 suno-widget p-4 space-y-3">
            <div className="font-bold border-b pb-1.5">Phạm vi áp dụng</div>
            <label className="flex items-center gap-2"><input type="checkbox" defaultChecked /> Tất cả cửa hàng</label>
            <label className="flex items-center gap-2"><input type="checkbox" defaultChecked /> Tất cả khách hàng</label>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">Chương trình khuyến mãi</h3>
        <button type="button" onClick={() => openCreate()} className="suno-btn suno-btn-primary">
          <Plus className="w-3.5 h-3.5" /> Tạo khuyến mãi
        </button>
      </div>

      {msg && (
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px]">{msg}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left 70% promotions list */}
        <div className="lg:col-span-8 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nhập mã hoặc tên để tìm chương trình"
              className="suno-input flex-1 min-w-[200px]"
            />
            <button type="button" onClick={() => void loadData()} className="suno-btn suno-btn-primary">
              <Search className="w-3.5 h-3.5" /> Tìm kiếm
            </button>
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Chương trình KM</th>
                  <th>Mã</th>
                  <th>
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="suno-select suno-select-sm font-normal">
                      <option value="">Trạng thái</option>
                      <option value="running">Đang chạy</option>
                      <option value="draft">Lưu tạm</option>
                      <option value="upcoming">Chưa bắt đầu</option>
                      <option value="expired">Hết hạn</option>
                    </select>
                  </th>
                  <th>Mức giảm</th>
                  <th>Thời gian</th>
                  <th className="w-16 text-center" />
                </tr>
              </thead>
              <tbody>
                {promotions.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-8 text-[#999]">Chưa có chương trình khuyến mãi nào.</td></tr>
                ) : (
                  promotions.map((p) => (
                    <tr key={p.id}>
                      <td className="font-semibold text-[#428bca]">{p.name}</td>
                      <td>{p.code || '—'}</td>
                      <td>{getStatusBadge(p)}</td>
                      <td className="font-bold">
                        {p.promo_type === 'percent' ? `-${p.value}%` : `-${formatMoney(p.value)}đ`}
                      </td>
                      <td className="text-[12px] whitespace-nowrap">{p.start_date} → {p.end_date}</td>
                      <td className="text-center">
                        <div className="inline-flex gap-1.5">
                          <button type="button" onClick={() => openCreate(p)} className="text-[#428bca] cursor-pointer"><Edit className="w-3.5 h-3.5" /></button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm(`Xóa CTKM "${p.name}"?`)) return;
                              await apiFetch(`/api/promotions/${p.id}`, { method: 'DELETE' });
                              void loadData();
                            }}
                            className="text-[#dd5a43] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="suno-footer-bar">
            <div className="flex gap-4 text-[13px]">
              <span>- Số chương trình: <strong className="text-[#f0ad4e]">{promotions.length}</strong></span>
            </div>
          </div>
        </div>

        {/* Right 30% Upcoming events */}
        <div className="lg:col-span-4 suno-widget self-start">
          <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold text-[#555]">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-4 h-4" /> Sự kiện sắp diễn ra
            </span>
            <button type="button" onClick={() => setEventModal(true)} className="suno-btn suno-btn-primary suno-btn-sm">
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-3 space-y-2 text-[13px]">
            {events.length === 0 ? (
              <div className="text-[#999] text-center py-4">Chưa có sự kiện nào.</div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between border-b border-[#f0f0f0] pb-1.5">
                  <div>
                    <div className="font-semibold text-[#2b7dbc]">{ev.title}</div>
                    <div className="text-[11.5px] text-[#777]">{ev.event_date}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/promotions/events/${ev.id}`, { method: 'DELETE' });
                      void loadData();
                    }}
                    className="text-[#dd5a43] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {eventModal && (
        <SunoModal
          title="Thêm sự kiện sắp diễn ra"
          onClose={() => setEventModal(false)}
          maxWidth="max-w-sm"
          footer={
            <>
              <button type="button" onClick={() => setEventModal(false)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void saveEvent()} className="suno-btn suno-btn-primary">Lưu</button>
            </>
          }
        >
          <div className="space-y-3">
            <div>
              <label className="block font-semibold mb-1">Tên sự kiện</label>
              <input value={evTitle} onChange={(e) => setEvTitle(e.target.value)} className="suno-input w-full" placeholder="VD: Khuyến mãi 8/3" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày diễn ra</label>
              <input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} className="suno-input w-full" />
            </div>
          </div>
        </SunoModal>
      )}
    </div>
  );
}
