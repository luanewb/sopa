import { useState, type FormEvent } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import type { Customer } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';

interface PosCreateCustomerModalProps {
  onClose: () => void;
  onCreated: (customer: Customer) => void;
}

export default function PosCreateCustomerModal({
  onClose,
  onCreated,
}: PosCreateCustomerModalProps) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'' | 'Nam' | 'Nữ'>('');
  const [taxCode, setTaxCode] = useState('');
  const [idCard, setIdCard] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập tên khách hàng.');
      return;
    }
    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Email không hợp lệ.');
      return;
    }
    const trimmedDob = dob.trim();
    if (trimmedDob && !/^\d{2}\/\d{2}\/\d{4}$/.test(trimmedDob)) {
      setError('Sinh nhật phải theo định dạng dd/mm/yyyy.');
      return;
    }
    const trimmedIdCard = idCard.trim();
    if (trimmedIdCard && !/^\d{12}$/.test(trimmedIdCard)) {
      setError('CCCD phải gồm 12 ký tự số.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          code: code.trim(),
          phone: phone.trim() || null,
          email: trimmedEmail,
          address: address.trim(),
          notes: notes.trim(),
          dob: trimmedDob,
          gender,
          tax_code: taxCode.trim(),
          id_card: trimmedIdCard,
        }),
      });
      onCreated(res.customer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể thêm khách hàng.');
    } finally {
      setSaving(false);
    }
  }

  const canSave = name.trim().length > 0 && !saving;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white border border-[#d5d5d5] rounded-[3px] shadow-2xl w-[95vw] max-w-[600px] max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#e5e5e5] flex items-center justify-between shrink-0">
          <h3 className="text-[19px] font-normal text-[#555] m-0 leading-tight">
            Tạo mới khách hàng
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[#999] hover:text-[#333] p-1 cursor-pointer bg-transparent border-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="px-6 py-4 overflow-y-auto flex-1 space-y-2.5 text-[13px]">
          {error && (
            <div className="px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[2px] mb-2">
              {error}
            </div>
          )}

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">
              Tên khách hàng
            </label>
            <input
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nhập tên khách hàng (bắt buộc)"
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">
              Mã khách hàng
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Nhập mã khách hàng (tự động sinh nếu để trống)"
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">SĐT</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">Email</label>
            <input
              type="text"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Nhập email (ví dụ: kh10@gmail.com)"
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">Địa chỉ</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">Ghi chú</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">Sinh nhật</label>
            <div className="flex-1">
              <input
                type="text"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                placeholder="dd/mm/yyyy"
                className="suno-input w-1/2 min-w-[160px] h-[32px]"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="w-[125px] text-right text-[#555] shrink-0">Giới tính</span>
            <div className="flex-1 flex items-center gap-4 h-[30px]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="radio"
                  name="pos-cust-gender"
                  checked={gender === 'Nam'}
                  onChange={() => setGender('Nam')}
                  className="accent-[#0b87c9]"
                />
                <span>Nam</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="radio"
                  name="pos-cust-gender"
                  checked={gender === 'Nữ'}
                  onChange={() => setGender('Nữ')}
                  className="accent-[#0b87c9]"
                />
                <span>Nữ</span>
              </label>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">
              Mã số thuế
            </label>
            <input
              type="text"
              value={taxCode}
              onChange={(e) => setTaxCode(e.target.value)}
              className="suno-input flex-1 h-[32px]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="w-[125px] text-right text-[#555] shrink-0">CCCD</label>
            <input
              type="text"
              maxLength={12}
              value={idCard}
              onChange={(e) => setIdCard(e.target.value.replace(/\D/g, ''))}
              placeholder="CCCD phải gồm 12 ký tự số"
              className="suno-input flex-1 h-[32px]"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#e5e5e5] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 h-[38px] px-3.5 rounded-[3px] bg-[#abbac3] hover:bg-[#8b9aa3] text-white text-[13.5px] font-medium cursor-pointer border-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Trở về
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="inline-flex items-center gap-1.5 h-[38px] px-3.5 rounded-[3px] bg-[#6fb3e0] hover:bg-[#4f99c6] text-white text-[13.5px] font-medium cursor-pointer border-0 disabled:opacity-65 disabled:cursor-not-allowed"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
        </div>
      </form>
    </div>
  );
}
