import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  Grid2x2,
  HardDrive,
  Info,
  List,
  Pencil,
  RotateCw,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes } from '../types';
import { downloadBlobFile } from '../lib/exportDocs';
import { getOfflineRecords, getOfflineMediaBlob } from '../lib/offlineCache';

interface ExplorerEntry {
  id: string;
  name: string;
  kind: 'file' | 'folder';
  parentPath: string; // '' for root, e.g. 'Music' or 'Music/Worship'
  fullPath: string;
  sizeBytes: number;
  lastModified: number;
  mimeType: string;
  file?: File;
  blobLoader?: () => Promise<Blob | null>;
  source: 'device' | 'offline' | 'virtual';
}

type ViewerMode =
  | 'audio'
  | 'video'
  | 'image'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'csv'
  | 'pptx'
  | 'epub'
  | 'zip'
  | 'text'
  | 'binary';

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function detectViewerMode(name: string, mime: string): ViewerMode {
  const ext = getExt(name);
  const m = (mime || '').toLowerCase();
  if (m.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'amr', 'mid', 'midi'].includes(ext)) return 'audio';
  if (m.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', '3gp', 'm4v', 'avi', 'ogv', 'ts'].includes(ext)) return 'video';
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp', 'avif', 'ico', 'heic', 'heif'].includes(ext)) return 'image';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'pptx') return 'pptx';
  if (ext === 'epub') return 'epub';
  if (['zip', 'jar', 'apk', 'odt', 'ods'].includes(ext)) return 'zip';
  if (
    m.startsWith('text/') ||
    m.includes('json') ||
    m.includes('xml') ||
    ['txt', 'md', 'json', 'xml', 'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'kt', 'c', 'cpp', 'h', 'go', 'rs', 'php', 'rb', 'sh', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'env', 'log', 'srt', 'vtt', 'lrc', 'sql'].includes(ext)
  ) {
    return 'text';
  }
  return 'binary';
}

function getEntryIcon(entry: ExplorerEntry) {
  if (entry.kind === 'folder') return Folder;
  const mode = detectViewerMode(entry.name, entry.mimeType);
  switch (mode) {
    case 'audio': return FileAudio;
    case 'video': return FileVideo;
    case 'image': return FileImage;
    case 'xlsx':
    case 'csv': return FileSpreadsheet;
    case 'zip': return FileArchive;
    case 'text': return FileCode;
    case 'pdf':
    case 'docx':
    case 'pptx':
    case 'epub': return FileText;
    default: return FileIcon;
  }
}

function parseCsvRows(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0).slice(0, 400);
  for (const line of lines) {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        cells.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    rows.push(cells);
  }
  return rows;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function makeHexDump(bytes: Uint8Array, limit = 2048): string {
  const slice = bytes.subarray(0, Math.min(bytes.byteLength, limit));
  const lines: string[] = [];
  for (let i = 0; i < slice.byteLength; i += 16) {
    const row = slice.subarray(i, i + 16);
    const hex = Array.from(row, (b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const ascii = Array.from(row, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${i.toString(16).padStart(8, '0')}  ${hex}  |${ascii}|`);
  }
  if (bytes.byteLength > limit) {
    lines.push(`\n… showing first ${formatBytes(limit)} of ${formatBytes(bytes.byteLength)}`);
  }
  return lines.join('\n');
}

function extractReadableStrings(bytes: Uint8Array, maxChars = 4000): string {
  const chunks: string[] = [];
  let cur = '';
  const len = Math.min(bytes.byteLength, 200000);
  for (let i = 0; i < len; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      cur += String.fromCharCode(b);
    } else {
      if (cur.length >= 4) chunks.push(cur);
      cur = '';
      if (chunks.join(' ').length > maxChars) break;
    }
  }
  if (cur.length >= 4) chunks.push(cur);
  return chunks.join('\n') || '(No printable ASCII text segments found in this binary file.)';
}

interface FileExplorerModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

export function FileExplorerModal({ open, onClose, onNotice }: FileExplorerModalProps) {
  const [entries, setEntries] = useState<ExplorerEntry[]>([]);
  const [currentPath, setCurrentPath] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'date' | 'type'>('name');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [showHidden, setShowHidden] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'audio' | 'video' | 'docs' | 'image' | 'other'>('all');

  // Active in-app file viewer state
  const [viewing, setViewing] = useState<ExplorerEntry | null>(null);
  const [viewBlobUrl, setViewBlobUrl] = useState('');
  const [viewText, setViewText] = useState('');
  const [viewLoading, setViewLoading] = useState(false);
  const [viewError, setViewError] = useState('');
  const [docxParas, setDocxParas] = useState<string[]>([]);
  const [sheets, setSheets] = useState<{ name: string; rows: string[][] }[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [slides, setSlides] = useState<string[][]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [epubChapters, setEpubChapters] = useState<{ title: string; text: string }[]>([]);
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [zipItems, setZipItems] = useState<{ path: string; size: number }[]>([]);
  const [hexDump, setHexDump] = useState('');
  const [asciiPreview, setAsciiPreview] = useState('');
  const [sha256, setSha256] = useState('');
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const [textWrap, setTextWrap] = useState(true);
  const [textSize, setTextSize] = useState(13);
  const [binaryTab, setBinaryTab] = useState<'hex' | 'strings'>('hex');

  // Manager dialogs
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renaming, setRenaming] = useState<ExplorerEntry | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [infoItem, setInfoItem] = useState<ExplorerEntry | null>(null);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load saved offline app files on open so explorer immediately has real items
  useEffect(() => {
    if (!open) return;
    const recs = getOfflineRecords();
    const offlineEntries: ExplorerEntry[] = recs.map((r) => ({
      id: `off_${r.item.id}`,
      name: r.item.fileName || `${r.item.title}.${r.item.mediaType === 'video' ? 'mp4' : r.item.mediaType === 'audio' ? 'mp3' : 'txt'}`,
      kind: 'file',
      parentPath: 'App Offline Storage',
      fullPath: `App Offline Storage/${r.item.id}`,
      sizeBytes: r.sizeBytes || 0,
      lastModified: new Date(r.savedAt).getTime() || Date.now(),
      mimeType: r.item.mimeType || (r.item.mediaType === 'video' ? 'video/mp4' : r.item.mediaType === 'audio' ? 'audio/mpeg' : 'text/plain'),
      source: 'offline',
      blobLoader: () => getOfflineMediaBlob(r.item.id),
    }));

    setEntries((prev) => {
      const keep = prev.filter((e) => e.source !== 'offline');
      const hasOfflineFolder = keep.some((e) => e.fullPath === 'App Offline Storage' && e.kind === 'folder');
      const rootFolder: ExplorerEntry[] =
        offlineEntries.length > 0 && !hasOfflineFolder
          ? [
              {
                id: 'folder_offline_root',
                name: 'App Offline Storage',
                kind: 'folder',
                parentPath: '',
                fullPath: 'App Offline Storage',
                sizeBytes: 0,
                lastModified: Date.now(),
                mimeType: '',
                source: 'virtual',
              },
            ]
          : [];
      return [...keep, ...rootFolder, ...offlineEntries];
    });
  }, [open]);

  // Cleanup blob URL when leaving viewer
  useEffect(() => {
    return () => {
      if (viewBlobUrl) URL.revokeObjectURL(viewBlobUrl);
    };
  }, [viewBlobUrl]);

  const ensureFolderChain = useCallback((list: ExplorerEntry[], folderPath: string) => {
    if (!folderPath) return list;
    const parts = folderPath.split('/').filter(Boolean);
    const existing = new Set(list.filter((e) => e.kind === 'folder').map((e) => e.fullPath));
    const added: ExplorerEntry[] = [];
    let built = '';
    for (const part of parts) {
      const parent = built;
      built = built ? `${built}/${part}` : part;
      if (!existing.has(built)) {
        existing.add(built);
        added.push({
          id: `fld_${built}_${Math.random().toString(36).slice(2, 6)}`,
          name: part,
          kind: 'folder',
          parentPath: parent,
          fullPath: built,
          sizeBytes: 0,
          lastModified: Date.now(),
          mimeType: '',
          source: 'device',
        });
      }
    }
    return added.length ? [...list, ...added] : list;
  }, []);

  const addFilesToExplorer = useCallback(
    (files: File[], basePath = '') => {
      if (!files.length) return;
      setEntries((prev) => {
        let next = [...prev];
        for (const f of files) {
          const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
          const combined = basePath ? `${basePath}/${rel}` : rel;
          const parts = combined.split('/').filter(Boolean);
          const fileName = parts.pop() || f.name;
          const parentPath = parts.join('/');
          next = ensureFolderChain(next, parentPath);
          const fullPath = parentPath ? `${parentPath}/${fileName}` : fileName;
          const existingIdx = next.findIndex((e) => e.fullPath === fullPath && e.kind === 'file');
          const rec: ExplorerEntry = {
            id: `dev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: fileName,
            kind: 'file',
            parentPath,
            fullPath,
            sizeBytes: f.size,
            lastModified: f.lastModified || Date.now(),
            mimeType: f.type || 'application/octet-stream',
            file: f,
            source: 'device',
          };
          if (existingIdx >= 0) next[existingIdx] = rec;
          else next.push(rec);
        }
        return next;
      });
      onNotice?.(`Loaded ${files.length} item${files.length === 1 ? '' : 's'} into explorer.`);
    },
    [ensureFolderChain, onNotice],
  );

  const handleOpenDeviceDirectory = async () => {
    const win = window as Window & {
      showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const rootHandle = await win.showDirectoryPicker();
        const collected: File[] = [];
        const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
          const iter = (dir as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
          for await (const handle of iter) {
            if (collected.length > 2500) break;
            if (handle.kind === 'file') {
              const fh = handle as FileSystemFileHandle;
              const file = await fh.getFile();
              Object.defineProperty(file, 'webkitRelativePath', {
                value: prefix ? `${prefix}/${file.name}` : file.name,
                configurable: true,
              });
              collected.push(file);
            } else if (handle.kind === 'directory') {
              await walk(handle as FileSystemDirectoryHandle, prefix ? `${prefix}/${handle.name}` : handle.name);
            }
          }
        };
        await walk(rootHandle, rootHandle.name);
        addFilesToExplorer(collected);
        setCurrentPath(rootHandle.name);
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
        // Fallback to standard folder picker input
      }
    }
    folderInputRef.current?.click();
  };

  const openEntryInApp = async (entry: ExplorerEntry) => {
    if (entry.kind === 'folder') {
      setCurrentPath(entry.fullPath);
      setSearch('');
      return;
    }

    if (viewBlobUrl) {
      URL.revokeObjectURL(viewBlobUrl);
      setViewBlobUrl('');
    }
    setViewing(entry);
    setViewLoading(true);
    setViewError('');
    setViewText('');
    setDocxParas([]);
    setSheets([]);
    setActiveSheetIdx(0);
    setSlides([]);
    setActiveSlideIdx(0);
    setEpubChapters([]);
    setActiveChapterIdx(0);
    setZipItems([]);
    setHexDump('');
    setAsciiPreview('');
    setSha256('');
    setImgZoom(1);
    setImgRotate(0);
    setBinaryTab('hex');

    try {
      const blob = entry.file
        ? entry.file
        : entry.blobLoader
          ? await entry.blobLoader()
          : null;
      if (!blob) throw new Error('File contents are not available offline yet.');

      const mode = detectViewerMode(entry.name, entry.mimeType || blob.type);
      const url = URL.createObjectURL(blob);
      setViewBlobUrl(url);

      if (mode === 'text') {
        const txt = await blob.text();
        setViewText(txt.slice(0, 500000));
      } else if (mode === 'csv') {
        const txt = await blob.text();
        const sep = getExt(entry.name) === 'tsv' ? '\t' : ',';
        setSheets([{ name: entry.name, rows: parseCsvRows(txt, sep) }]);
      } else if (mode === 'docx') {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const docXml = await zip.file('word/document.xml')?.async('string');
        if (!docXml) throw new Error('Could not find document body inside DOCX.');
        const paras = docXml
          .split(/<\/w:p>/i)
          .map((p) => {
            const texts = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi)).map((m) => decodeXmlEntities(m[1]));
            return texts.join('').trim();
          })
          .filter(Boolean);
        setDocxParas(paras.length ? paras : ['(Document contains no plain text paragraphs.)']);
      } else if (mode === 'xlsx') {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const sharedXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) || '';
        const shared = Array.from(sharedXml.matchAll(/<si[\s\S]*?<\/si>/gi)).map((m) =>
          Array.from(m[0].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gi))
            .map((tm) => decodeXmlEntities(tm[1]))
            .join(''),
        );
        const sheetFiles = Object.keys(zip.files)
          .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
          .sort();
        const parsedSheets: { name: string; rows: string[][] }[] = [];
        for (let sIdx = 0; sIdx < sheetFiles.length; sIdx++) {
          const sx = (await zip.file(sheetFiles[sIdx])?.async('string')) || '';
          const rows: string[][] = [];
          for (const rm of sx.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gi)) {
            if (rows.length >= 300) break;
            const cells: string[] = [];
            for (const cm of rm[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/gi)) {
              const attrs = cm[1] || '';
              const body = cm[2] || '';
              const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/i.exec(body);
              const tMatch = /<t[^>]*>([\s\S]*?)<\/t>/i.exec(body);
              if (/t="s"/.test(attrs) && vMatch) {
                cells.push(shared[Number(vMatch[1])] ?? vMatch[1]);
              } else if (tMatch) {
                cells.push(decodeXmlEntities(tMatch[1]));
              } else if (vMatch) {
                cells.push(decodeXmlEntities(vMatch[1]));
              } else {
                cells.push('');
              }
            }
            if (cells.some((c) => c.trim())) rows.push(cells);
          }
          parsedSheets.push({ name: `Sheet ${sIdx + 1}`, rows });
        }
        setSheets(parsedSheets.length ? parsedSheets : [{ name: 'Sheet 1', rows: [['(Empty spreadsheet)']] }]);
      } else if (mode === 'pptx') {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const slideFiles = Object.keys(zip.files)
          .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
          .sort((a, b) => Number(a.match(/\d+/)?.[0] || 0) - Number(b.match(/\d+/)?.[0] || 0));
        const deck: string[][] = [];
        for (const sf of slideFiles) {
          const xml = (await zip.file(sf)?.async('string')) || '';
          const lines = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi))
            .map((m) => decodeXmlEntities(m[1]).trim())
            .filter(Boolean);
          deck.push(lines.length ? lines : ['(Slide has visual elements only)']);
        }
        setSlides(deck.length ? deck : [['(No slides found)']]);
      } else if (mode === 'epub') {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const chFiles = Object.keys(zip.files)
          .filter((k) => /\.(xhtml|html|htm)$/i.test(k) && !zip.files[k].dir)
          .sort();
        const chapters: { title: string; text: string }[] = [];
        for (const cf of chFiles.slice(0, 60)) {
          const raw = (await zip.file(cf)?.async('string')) || '';
          const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
          const body = raw
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<\/(p|div|h\d|li|br)>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .trim();
          chapters.push({
            title: titleMatch ? decodeXmlEntities(titleMatch[1]).trim() : cf.split('/').pop() || cf,
            text: decodeXmlEntities(body).replace(/\n{3,}/g, '\n\n'),
          });
        }
        setEpubChapters(chapters.length ? chapters : [{ title: 'EPUB', text: '(No readable chapters found.)' }]);
      } else if (mode === 'zip') {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const list = Object.values(zip.files)
          .filter((z) => !z.dir)
          .map((z) => ({
            path: z.name,
            size: (z as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize || 0,
          }))
          .sort((a, b) => a.path.localeCompare(b.path));
        setZipItems(list);
      } else if (mode === 'binary') {
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        setHexDump(makeHexDump(bytes, 4096));
        setAsciiPreview(extractReadableStrings(bytes, 6000));
        if (window.crypto?.subtle && bytes.byteLength <= 32 * 1024 * 1024) {
          const hashBuf = await window.crypto.subtle.digest('SHA-256', bytes);
          setSha256(
            Array.from(new Uint8Array(hashBuf))
              .map((b) => b.toString(16).padStart(2, '0'))
              .join(''),
          );
        }
      }
    } catch (err) {
      setViewError(err instanceof Error ? err.message : 'Could not parse this file.');
    } finally {
      setViewLoading(false);
    }
  };

  const breadcrumbs = useMemo(() => {
    const parts = currentPath ? currentPath.split('/').filter(Boolean) : [];
    const list = [{ label: 'Internal Storage', path: '' }];
    let acc = '';
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      list.push({ label: p, path: acc });
    }
    return list;
  }, [currentPath]);

  const categoryCounts = useMemo(() => {
    const counts = { all: 0, audio: 0, video: 0, docs: 0, image: 0, other: 0 };
    for (const e of entries) {
      if (e.kind !== 'file') continue;
      counts.all++;
      const mode = detectViewerMode(e.name, e.mimeType);
      if (mode === 'audio') counts.audio++;
      else if (mode === 'video') counts.video++;
      else if (mode === 'image') counts.image++;
      else if (['pdf', 'docx', 'xlsx', 'csv', 'pptx', 'epub', 'text'].includes(mode)) counts.docs++;
      else counts.other++;
    }
    return counts;
  }, [entries]);

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list: ExplorerEntry[];
    if (categoryFilter !== 'all') {
      list = entries.filter((e) => {
        if (e.kind !== 'file') return false;
        const mode = detectViewerMode(e.name, e.mimeType);
        if (categoryFilter === 'audio') return mode === 'audio';
        if (categoryFilter === 'video') return mode === 'video';
        if (categoryFilter === 'image') return mode === 'image';
        if (categoryFilter === 'docs') return ['pdf', 'docx', 'xlsx', 'csv', 'pptx', 'epub', 'text'].includes(mode);
        return mode === 'zip' || mode === 'binary';
      });
      if (q) {
        list = list.filter((e) => e.name.toLowerCase().includes(q) || e.fullPath.toLowerCase().includes(q));
      }
    } else if (q) {
      list = entries.filter((e) => e.name.toLowerCase().includes(q) || e.fullPath.toLowerCase().includes(q));
    } else {
      list = entries.filter((e) => e.parentPath === currentPath);
    }
    const filtered = showHidden ? list : list.filter((e) => !e.name.startsWith('.'));
    return [...filtered].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      switch (sortBy) {
        case 'size': return b.sizeBytes - a.sizeBytes;
        case 'date': return b.lastModified - a.lastModified;
        case 'type': return getExt(a.name).localeCompare(getExt(b.name));
        default: return a.name.localeCompare(b.name);
      }
    });
  }, [entries, currentPath, search, showHidden, sortBy, categoryFilter]);

  const handleCreateFolder = () => {
    const name = newFolderName.trim().replace(/[/\\]/g, '');
    if (!name) return;
    const fullPath = currentPath ? `${currentPath}/${name}` : name;
    if (entries.some((e) => e.fullPath === fullPath && e.kind === 'folder')) {
      onNotice?.('A folder with that name already exists.');
      return;
    }
    setEntries((prev) => [
      {
        id: `vfld_${Date.now()}`,
        name,
        kind: 'folder',
        parentPath: currentPath,
        fullPath,
        sizeBytes: 0,
        lastModified: Date.now(),
        mimeType: '',
        source: 'virtual',
      },
      ...prev,
    ]);
    setNewFolderName('');
    setNewFolderOpen(false);
    onNotice?.(`Created folder "${name}"`);
  };

  const handleRenameSubmit = () => {
    if (!renaming) return;
    const clean = renameVal.trim().replace(/[/\\]/g, '');
    if (!clean) return;
    const nextFull = renaming.parentPath ? `${renaming.parentPath}/${clean}` : clean;
    setEntries((prev) =>
      prev.map((e) => {
        if (e.id === renaming.id) return { ...e, name: clean, fullPath: nextFull };
        if (renaming.kind === 'folder' && e.fullPath.startsWith(`${renaming.fullPath}/`)) {
          const rest = e.fullPath.slice(renaming.fullPath.length);
          const parentRest = e.parentPath.startsWith(`${renaming.fullPath}/`)
            ? `${nextFull}${e.parentPath.slice(renaming.fullPath.length)}`
            : nextFull;
          return { ...e, fullPath: `${nextFull}${rest}`, parentPath: parentRest };
        }
        return e;
      }),
    );
    setRenaming(null);
    onNotice?.(`Renamed to "${clean}"`);
  };

  const handleDeleteEntry = (entry: ExplorerEntry) => {
    setEntries((prev) =>
      prev.filter((e) => {
        if (e.id === entry.id) return false;
        if (entry.kind === 'folder' && e.fullPath.startsWith(`${entry.fullPath}/`)) return false;
        return true;
      }),
    );
    onNotice?.(`Removed "${entry.name}" from view.`);
  };

  const handleDownloadViewing = async () => {
    if (!viewing) return;
    if (viewing.file) {
      downloadBlobFile(viewing.file, viewing.name);
      return;
    }
    if (viewing.blobLoader) {
      const b = await viewing.blobLoader();
      if (b) downloadBlobFile(b, viewing.name);
    }
  };

  if (!open) return null;

  const activeViewerMode = viewing ? detectViewerMode(viewing.name, viewing.mimeType) : null;

  return (
    <div
      className="fixed inset-0 z-[85] flex flex-col bg-[#f6f8fc] dark:bg-[#0d1016] text-slate-900 dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="Universal Internal Storage File Explorer"
    >
      {/* Hidden native pickers */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files || []);
          addFilesToExplorer(list);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files || []);
          addFilesToExplorer(list, currentPath);
          e.target.value = '';
        }}
      />

      {/* Top Header */}
      <header className="shrink-0 flex items-center gap-2 px-3 py-2.5 pt-safe bg-white dark:bg-[#14171d] border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            if (viewing) {
              setViewing(null);
            } else if (currentPath) {
              const parts = currentPath.split('/');
              parts.pop();
              setCurrentPath(parts.join('/'));
            } else {
              onClose();
            }
          }}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Back"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <h2 className="font-display text-sm sm:text-base font-bold truncate">
            {viewing ? viewing.name : 'All-Files Explorer & Universal Viewer'}
          </h2>
          <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">
            {viewing
              ? `${activeViewerMode?.toUpperCase()} · ${formatBytes(viewing.sizeBytes) || 'Unknown size'}`
              : `${entries.filter((e) => e.kind === 'file').length} files loaded · Opens every file type inside this app`}
          </p>
        </div>

        {viewing ? (
          <button
            type="button"
            onClick={() => void handleDownloadViewing()}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3 text-xs font-medium shrink-0"
          >
            <Download className="h-3.5 w-3.5" /> Save
          </button>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleOpenDeviceDirectory()}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open Folder</span>
              <span className="sm:hidden">Folder</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add Any File</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-red-50 dark:hover:bg-red-950/50 text-slate-600 hover:text-red-600"
          aria-label="Close Explorer"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      {/* UNIVERSAL FILE VIEWER MODE */}
      {viewing ? (
        <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-5 flex flex-col">
          {viewLoading && (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
              Opening file inside app…
            </div>
          )}
          {viewError && (
            <div className="m-auto max-w-md rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-5 text-sm text-red-700 dark:text-red-300 space-y-2">
              <p className="font-semibold">Could not render this format directly</p>
              <p className="text-xs">{viewError}</p>
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'audio' && viewBlobUrl && (
            <div className="m-auto w-full max-w-lg rounded-3xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-center shadow-lg">
              <div className="mx-auto h-16 w-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow">
                <FileAudio className="h-8 w-8" />
              </div>
              <div>
                <h3 className="font-bold text-base break-words">{viewing.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{viewing.mimeType || 'Audio'} · {formatBytes(viewing.sizeBytes)}</p>
              </div>
              <audio controls autoPlay src={viewBlobUrl} className="w-full" />
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'video' && viewBlobUrl && (
            <div className="flex-1 min-h-0 flex items-center justify-center bg-black rounded-2xl overflow-hidden">
              <video controls autoPlay playsInline src={viewBlobUrl} className="max-h-full max-w-full" />
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'image' && viewBlobUrl && (
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              <div className="flex items-center justify-center gap-2 shrink-0">
                <button onClick={() => setImgZoom((z) => Math.max(0.25, z - 0.25))} className="p-2 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"><ZoomOut className="h-4 w-4" /></button>
                <span className="text-xs font-mono tabular-nums px-2">{Math.round(imgZoom * 100)}%</span>
                <button onClick={() => setImgZoom((z) => Math.min(4, z + 0.25))} className="p-2 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"><ZoomIn className="h-4 w-4" /></button>
                <button onClick={() => setImgRotate((r) => (r + 90) % 360)} className="p-2 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"><RotateCw className="h-4 w-4" /></button>
              </div>
              <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center rounded-2xl bg-slate-200/60 dark:bg-black/60 p-4">
                <img
                  src={viewBlobUrl}
                  alt={viewing.name}
                  style={{ transform: `scale(${imgZoom}) rotate(${imgRotate}deg)` }}
                  className="max-h-full max-w-full object-contain transition-transform duration-150"
                />
              </div>
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'pdf' && viewBlobUrl && (
            <iframe src={viewBlobUrl} title={viewing.name} className="flex-1 min-h-0 w-full rounded-2xl bg-white border border-slate-200 dark:border-slate-800" />
          )}

          {!viewLoading && !viewError && activeViewerMode === 'docx' && (
            <div className="mx-auto w-full max-w-3xl rounded-3xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 p-6 sm:p-10 space-y-3 shadow-sm">
              {docxParas.map((p, i) => (
                <p key={i} className={`${i === 0 ? 'font-bold text-lg' : 'text-sm leading-relaxed'} text-slate-800 dark:text-slate-100 whitespace-pre-wrap`}>
                  {p}
                </p>
              ))}
            </div>
          )}

          {!viewLoading && !viewError && (activeViewerMode === 'xlsx' || activeViewerMode === 'csv') && sheets.length > 0 && (
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              {sheets.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                  {sheets.map((s, idx) => (
                    <button
                      key={s.name}
                      onClick={() => setActiveSheetIdx(idx)}
                      className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap ${
                        idx === activeSheetIdx ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex-1 min-h-0 overflow-auto rounded-2xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs border-collapse">
                  <tbody>
                    {(sheets[activeSheetIdx]?.rows || []).map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-100 dark:bg-slate-800 font-semibold' : 'border-t border-slate-100 dark:border-slate-800'}>
                        <td className="px-2 py-1.5 text-[10px] text-slate-400 border-r border-slate-100 dark:border-slate-800 select-none">{rIdx + 1}</td>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-2.5 py-1.5 border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'pptx' && slides.length > 0 && (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4">
              <div className="w-full max-w-3xl aspect-[16/9] rounded-3xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-700 shadow-xl p-6 sm:p-10 flex flex-col justify-center overflow-auto space-y-2">
                <span className="text-[11px] font-bold uppercase text-[var(--accent)]">Slide {activeSlideIdx + 1} of {slides.length}</span>
                {(slides[activeSlideIdx] || []).map((ln, i) => (
                  <p key={i} className={i === 0 ? 'text-xl sm:text-2xl font-bold' : 'text-sm sm:text-base text-slate-700 dark:text-slate-200'}>{ln}</p>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <button disabled={activeSlideIdx <= 0} onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))} className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium disabled:opacity-35"><ChevronLeft className="h-4 w-4" /> Prev</button>
                <span className="text-xs font-mono tabular-nums">{activeSlideIdx + 1} / {slides.length}</span>
                <button disabled={activeSlideIdx >= slides.length - 1} onClick={() => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))} className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium disabled:opacity-35">Next <ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'epub' && epubChapters.length > 0 && (
            <div className="mx-auto w-full max-w-3xl space-y-4">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {epubChapters.map((c, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveChapterIdx(idx)}
                    className={`px-3 py-1 rounded-full text-xs whitespace-nowrap ${
                      idx === activeChapterIdx ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-medium' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
              <div className="rounded-3xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-sm leading-relaxed whitespace-pre-wrap">
                {epubChapters[activeChapterIdx]?.text}
              </div>
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'zip' && (
            <div className="mx-auto w-full max-w-3xl rounded-3xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              <div className="px-4 py-3 text-xs font-semibold bg-slate-50 dark:bg-slate-800/60">
                Archive contents ({zipItems.length} files)
              </div>
              {zipItems.map((z) => (
                <div key={z.path} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-mono">{z.path}</span>
                  <span className="text-slate-400 shrink-0 tabular-nums">{formatBytes(z.size)}</span>
                </div>
              ))}
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'text' && (
            <div className="flex-1 min-h-0 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button onClick={() => setTextWrap((w) => !w)} className="rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1">{textWrap ? 'Wrap: On' : 'Wrap: Off'}</button>
                  <button onClick={() => setTextSize((s) => Math.max(10, s - 1))} className="rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1">A-</button>
                  <button onClick={() => setTextSize((s) => Math.min(24, s + 1))} className="rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1">A+</button>
                </div>
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(viewText);
                    onNotice?.('Copied text to clipboard.');
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3 py-1 font-medium"
                >
                  <Copy className="h-3 w-3" /> Copy
                </button>
              </div>
              <pre
                style={{ fontSize: `${textSize}px` }}
                className={`flex-1 min-h-0 overflow-auto rounded-2xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 p-4 font-mono leading-relaxed ${textWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
              >
                {viewText}
              </pre>
            </div>
          )}

          {!viewLoading && !viewError && activeViewerMode === 'binary' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              <div className="rounded-2xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 p-4 text-xs space-y-1">
                <p><strong>Universal Binary Inspector</strong> — opens any unknown file type inside the app</p>
                <p className="text-slate-500">MIME: {viewing.mimeType || 'application/octet-stream'} · Size: {formatBytes(viewing.sizeBytes)}</p>
                {sha256 && <p className="text-slate-500 font-mono text-[10px] break-all">SHA-256: {sha256}</p>}
              </div>
              <div className="flex gap-2">
                <button onClick={() => setBinaryTab('hex')} className={`px-3.5 py-1.5 rounded-full text-xs font-medium ${binaryTab === 'hex' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-white dark:bg-slate-800'}`}>Hex Dump</button>
                <button onClick={() => setBinaryTab('strings')} className={`px-3.5 py-1.5 rounded-full text-xs font-medium ${binaryTab === 'strings' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-white dark:bg-slate-800'}`}>Readable Strings</button>
              </div>
              <pre className="flex-1 min-h-0 overflow-auto rounded-2xl bg-slate-950 text-emerald-300 p-4 text-[11px] font-mono leading-relaxed whitespace-pre-wrap">
                {binaryTab === 'hex' ? hexDump : asciiPreview}
              </pre>
            </div>
          )}
        </div>
      ) : (
        /* EXPLORER BROWSING MODE */
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Breadcrumbs + Search + Actions Bar */}
          <div className="shrink-0 bg-white dark:bg-[#14171d] border-b border-slate-200/80 dark:border-slate-800/80 px-3 py-2 space-y-2">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar text-xs">
              {breadcrumbs.map((b, idx) => (
                <div key={b.path} className="flex items-center gap-1 shrink-0">
                  {idx > 0 && <ChevronRight className="h-3 w-3 text-slate-400" />}
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPath(b.path);
                      setSearch('');
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${
                      idx === breadcrumbs.length - 1 ? 'font-bold text-[var(--accent)]' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {idx === 0 && <HardDrive className="h-3 w-3" />}
                    {b.label}
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search all folders & files…"
                  className="w-full rounded-full bg-slate-100 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs focus:outline-none"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'date' | 'type')}
                className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              >
                <option value="name">Sort: Name</option>
                <option value="date">Sort: Date</option>
                <option value="size">Sort: Size</option>
                <option value="type">Sort: Extension</option>
              </select>

              <button
                type="button"
                onClick={() => setNewFolderOpen(true)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800"
                title="New folder"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowHidden((h) => !h)}
                className={`px-2.5 h-8 rounded-full text-[11px] font-medium ${showHidden ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]' : 'bg-slate-100 dark:bg-slate-800'}`}
                title="Show hidden dotfiles"
              >
                .*
              </button>
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'list' ? 'grid' : 'list'))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800"
                title="Toggle List/Grid"
              >
                {viewMode === 'list' ? <Grid2x2 className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Entries Area */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
            {/* Quick Category Folder Shortcuts (File Viewer for Android style) */}
            {!currentPath && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(
                    [
                      { id: 'all', label: 'Folders', icon: Folder, count: entries.filter((e) => e.kind === 'folder').length },
                      { id: 'audio', label: 'Audio', icon: FileAudio, count: categoryCounts.audio },
                      { id: 'video', label: 'Video', icon: FileVideo, count: categoryCounts.video },
                      { id: 'docs', label: 'Documents', icon: FileText, count: categoryCounts.docs },
                      { id: 'image', label: 'Images', icon: FileImage, count: categoryCounts.image },
                      { id: 'other', label: 'Archives', icon: FileArchive, count: categoryCounts.other },
                    ] as const
                  ).map((catItem) => {
                    const CatIcon = catItem.icon;
                    const active = categoryFilter === catItem.id;
                    return (
                      <button
                        key={catItem.id}
                        type="button"
                        onClick={() => setCategoryFilter(catItem.id)}
                        className={`flex flex-col items-center gap-1 rounded-2xl border px-2 py-2.5 text-center transition-colors ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-soft-fg)]'
                            : 'bg-white dark:bg-[#171a22] border-slate-200 dark:border-slate-800 hover:border-[var(--accent)]'
                        }`}
                      >
                        <CatIcon className="h-4 w-4 shrink-0" />
                        <span className="text-[11px] font-semibold truncate w-full">{catItem.label}</span>
                        <span className="text-[10px] opacity-65 tabular-nums">{catItem.count}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-2xl bg-slate-100/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  <strong>All-in-app viewer:</strong> Every file you pick opens 100% inside this app (audio, video, images, PDF, Word, Excel, PowerPoint, EPUB, ZIP, code, hex). Note: Android Chrome requires tapping <strong>Folder</strong> to grant folder access (the installed Android APK unlocks full internal storage automatically).
                </div>
              </div>
            )}

            {visibleEntries.length === 0 ? (
              <div className="m-auto max-w-md py-10 text-center space-y-4">
                <HardDrive className="h-12 w-12 mx-auto text-[var(--accent)] opacity-80" />
                <h3 className="font-display text-lg font-bold">
                  {categoryFilter === 'all' ? 'Open Your Device Storage' : `No ${categoryFilter} files loaded yet`}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Tap <strong>Open Folder</strong> to browse every folder and file on your phone/computer — audio, video, images, PDF, Word (.docx), Excel (.xlsx/.csv), PowerPoint (.pptx), EPUB, ZIP, code, subtitles, or any unknown binary format (with Hex inspector) — all strictly inside this app.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenDeviceDirectory()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--accent-fg)]"
                  >
                    <FolderOpen className="h-4 w-4" /> Open Internal Storage Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-5 py-2.5 text-xs font-semibold"
                  >
                    <Upload className="h-4 w-4" /> Pick Any Files
                  </button>
                </div>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                {visibleEntries.map((entry) => {
                  const Icon = getEntryIcon(entry);
                  return (
                    <button
                      key={entry.id}
                      onClick={() => void openEntryInApp(entry)}
                      className="rounded-2xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 p-3 flex flex-col items-center text-center gap-2 hover:border-[var(--accent)] transition-colors"
                    >
                      <Icon className={`h-8 w-8 ${entry.kind === 'folder' ? 'text-amber-500 fill-amber-500/20' : 'text-[var(--accent)]'}`} />
                      <span className="text-xs font-medium line-clamp-2 break-all">{entry.name}</span>
                      <span className="text-[10px] text-slate-400">
                        {entry.kind === 'folder' ? 'Folder' : formatBytes(entry.sizeBytes) || getExt(entry.name).toUpperCase()}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl bg-white dark:bg-[#171a22] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                {visibleEntries.map((entry) => {
                  const Icon = getEntryIcon(entry);
                  return (
                    <div key={entry.id} className="flex items-center gap-2.5 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                      <button
                        type="button"
                        onClick={() => void openEntryInApp(entry)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <Icon className={`h-5 w-5 shrink-0 ${entry.kind === 'folder' ? 'text-amber-500 fill-amber-500/20' : 'text-[var(--accent)]'}`} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-semibold truncate">{entry.name}</p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {entry.kind === 'folder'
                              ? 'Folder'
                              : `${formatBytes(entry.sizeBytes) || '0 B'} · ${new Date(entry.lastModified).toLocaleDateString()}`}
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={() => {
                            setRenaming(entry);
                            setRenameVal(entry.name);
                          }}
                          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                          title="Rename"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setInfoItem(entry)}
                          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                          title="Details"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteEntry(entry)}
                          className="p-1.5 rounded-full hover:bg-red-50 dark:hover:bg-red-950/50 text-slate-500 hover:text-red-500"
                          title="Remove"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Folder Dialog */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-[95] bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1a1d24] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">Create Folder</h3>
              <button onClick={() => setNewFolderOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setNewFolderOpen(false)} className="rounded-full px-4 py-1.5 text-xs bg-slate-100 dark:bg-slate-800">Cancel</button>
              <button onClick={handleCreateFolder} className="rounded-full px-4 py-1.5 text-xs bg-[var(--accent)] text-[var(--accent-fg)] font-medium">Create</button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Dialog */}
      {renaming && (
        <div className="fixed inset-0 z-[95] bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1a1d24] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">Rename</h3>
              <button onClick={() => setRenaming(null)}><X className="h-4 w-4" /></button>
            </div>
            <input
              type="text"
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRenaming(null)} className="rounded-full px-4 py-1.5 text-xs bg-slate-100 dark:bg-slate-800">Cancel</button>
              <button onClick={handleRenameSubmit} className="rounded-full px-4 py-1.5 text-xs bg-[var(--accent)] text-[var(--accent-fg)] font-medium">Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Details Dialog */}
      {infoItem && (
        <div className="fixed inset-0 z-[95] bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1a1d24] p-5 space-y-3 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">File Details</h3>
              <button onClick={() => setInfoItem(null)}><X className="h-4 w-4" /></button>
            </div>
            <p><strong>Name:</strong> {infoItem.name}</p>
            <p><strong>Path:</strong> /{infoItem.fullPath}</p>
            <p><strong>Type:</strong> {infoItem.kind === 'folder' ? 'Folder' : infoItem.mimeType || 'Unknown'}</p>
            <p><strong>Size:</strong> {formatBytes(infoItem.sizeBytes) || '0 B'}</p>
            <p><strong>Modified:</strong> {new Date(infoItem.lastModified).toLocaleString()}</p>
            <p><strong>Source:</strong> {infoItem.source}</p>
          </div>
        </div>
      )}
    </div>
  );
}
