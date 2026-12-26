import { useEffect, useRef, type DragEvent } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Image as ImageIcon,
  Indent,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Outdent,
  Quote,
  Redo2,
  Underline,
  Undo2,
  Video,
} from 'lucide-react';

interface SunoRichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
}

export default function SunoRichTextEditor({ value, onChange }: SunoRichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastExternalValue = useRef<string>(value);

  useEffect(() => {
    if (editorRef.current && value !== lastExternalValue.current) {
      if (editorRef.current.innerHTML !== value) {
        editorRef.current.innerHTML = value;
      }
      lastExternalValue.current = value;
    }
  }, [value]);

  function emitChange() {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    lastExternalValue.current = html;
    onChange(html);
  }

  function exec(command: string, val?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, val);
    emitChange();
  }

  function handleInsertLink() {
    const url = window.prompt('Nhập đường dẫn URL:', 'https://');
    if (url && url.trim()) {
      exec('createLink', url.trim());
    }
  }

  function handleInsertImageUrlOrFile() {
    fileInputRef.current?.click();
  }

  function insertImageFile(file: File) {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        exec('insertImage', reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleInsertVideo() {
    const url = window.prompt('Nhập URL video YouTube hoặc embed:', 'https://www.youtube.com/watch?v=');
    if (!url || !url.trim()) return;
    let embedUrl = url.trim();
    const ytMatch = embedUrl.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (ytMatch) {
      embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
    }
    const iframe = `<div style="margin:8px 0;"><iframe src="${embedUrl}" width="560" height="315" frameborder="0" allowfullscreen></iframe></div>`;
    exec('insertHTML', iframe);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    for (const file of files) {
      insertImageFile(file);
    }
  }

  return (
    <div className="space-y-1.5">
      {/* Exact Suno light-blue grouped toolbar (25 controls in 4 groups) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Group 1: Headings & Blocks */}
        <div className="inline-flex">
          {(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'pre'] as const).map((tag) => (
            <button
              key={tag}
              type="button"
              title={tag}
              onClick={() => exec('formatBlock', `<${tag}>`)}
              className="suno-rte-btn"
            >
              {tag}
            </button>
          ))}
          <button
            type="button"
            title="Trích dẫn"
            onClick={() => exec('formatBlock', '<BLOCKQUOTE>')}
            className="suno-rte-btn"
          >
            <Quote className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Group 2: Formatting & Lists */}
        <div className="inline-flex">
          <button type="button" title="In đậm" onClick={() => exec('bold')} className="suno-rte-btn">
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="In nghiêng" onClick={() => exec('italic')} className="suno-rte-btn">
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="Gạch chân" onClick={() => exec('underline')} className="suno-rte-btn">
            <Underline className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Danh sách dấu đầu dòng"
            onClick={() => exec('insertUnorderedList')}
            className="suno-rte-btn"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Danh sách đánh số"
            onClick={() => exec('insertOrderedList')}
            className="suno-rte-btn"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="Làm lại" onClick={() => exec('redo')} className="suno-rte-btn">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="Hoàn tác" onClick={() => exec('undo')} className="suno-rte-btn">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Xóa định dạng"
            onClick={() => exec('removeFormat')}
            className="suno-rte-btn"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Group 3: Alignment & Indent */}
        <div className="inline-flex">
          <button
            type="button"
            title="Căn trái"
            onClick={() => exec('justifyLeft')}
            className="suno-rte-btn"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Căn giữa"
            onClick={() => exec('justifyCenter')}
            className="suno-rte-btn"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Căn phải"
            onClick={() => exec('justifyRight')}
            className="suno-rte-btn"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Tăng thụt lề"
            onClick={() => exec('indent')}
            className="suno-rte-btn"
          >
            <Indent className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Giảm thụt lề"
            onClick={() => exec('outdent')}
            className="suno-rte-btn"
          >
            <Outdent className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Group 4: Media & Links */}
        <div className="inline-flex">
          <button
            type="button"
            title="Chèn hình ảnh"
            onClick={handleInsertImageUrlOrFile}
            className="suno-rte-btn"
          >
            <ImageIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Chèn / sửa liên kết"
            onClick={handleInsertLink}
            className="suno-rte-btn"
          >
            <LinkIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Chèn video"
            onClick={handleInsertVideo}
            className="suno-rte-btn"
          >
            <Video className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) insertImageFile(f);
          e.target.value = '';
        }}
      />

      <div
        ref={editorRef}
        contentEditable
        onInput={emitChange}
        onBlur={emitChange}
        onDrop={handleDrop}
        className="w-full min-h-[240px] max-h-[520px] overflow-y-auto p-3 border border-[#d5d5d5] bg-white rounded-[2px] text-[13px] text-[#393939] outline-none focus:border-[#0b87c9] prose max-w-none"
      />
    </div>
  );
}
