import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import overviewDoc from '../../docs/01-project-overview.md?raw';
import userGuideDoc from '../../docs/02-user-guide.md?raw';
import techArchDoc from '../../docs/03-tech-architecture.md?raw';
import skillsDoc from '../../docs/04-engineering-skills.md?raw';
import type { Locale, ThemeMode } from '../types/quant';

export interface ProjectDocEntry {
  readonly id: string;
  readonly index: number;
  readonly fileName: string;
  readonly tabLabelVi: string;
  readonly tabLabelEn: string;
  readonly subtitleVi: string;
  readonly subtitleEn: string;
  readonly content: string;
}

export const PROJECT_DOCS_CATALOG: readonly ProjectDocEntry[] = [
  {
    id: 'overview',
    index: 0,
    fileName: 'docs/01-project-overview.md',
    tabLabelVi: '01 Tổng Quan',
    tabLabelEn: '01 Overview',
    subtitleVi: 'Bài toán thực tế, mục tiêu hệ thống, 6 thị trường & Đạo diễn Living World',
    subtitleEn: 'Domain problem, system goals, 6 global markets & Wave 18 Living World',
    content: overviewDoc,
  },
  {
    id: 'user-guide',
    index: 1,
    fileName: 'docs/02-user-guide.md',
    tabLabelVi: '02 Hướng Dẫn',
    tabLabelEn: '02 User Guide',
    subtitleVi: 'Thao tác WebGL2 3D/Bookmap, 4 pha sống động, Right Rail & 6 phòng lab',
    subtitleEn: 'WebGL2 3D/Bookmap controls, 4 Living phases, Right Rail & 6 deep labs',
    content: userGuideDoc,
  },
  {
    id: 'tech-architecture',
    index: 2,
    fileName: 'docs/03-tech-architecture.md',
    tabLabelVi: '03 Công Nghệ',
    tabLabelEn: '03 Tech Stack',
    subtitleVi: 'Stack React 19 + FastAPI, 4 GLSL shaders, chiến lược 60 FPS & Strict CSP',
    subtitleEn: 'React 19 + FastAPI stack, 4 GLSL shaders, 60 FPS SwiftShader & Strict CSP',
    content: techArchDoc,
  },
  {
    id: 'engineering-skills',
    index: 3,
    fileName: 'docs/04-engineering-skills.md',
    tabLabelVi: '04 Kỹ Năng',
    tabLabelEn: '04 Skills',
    subtitleVi: 'Ma trận năng lực Quant Math, Low-Latency SRE, WebGL2 & Full-Stack Parity',
    subtitleEn: 'Competency matrix: Quant Math, Low-Latency SRE, WebGL2 & Full-Stack Parity',
    content: skillsDoc,
  },
] as const;

export interface DocHeadingItem {
  readonly id: string;
  readonly level: number;
  readonly text: string;
}

export type MarkdownBlock =
  | { readonly type: 'heading'; readonly level: 1 | 2 | 3 | 4; readonly id: string; readonly text: string }
  | { readonly type: 'hr' }
  | { readonly type: 'code'; readonly lang: string; readonly code: string }
  | { readonly type: 'blockquote'; readonly lines: readonly string[] }
  | { readonly type: 'table'; readonly headers: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'list'; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly type: 'paragraph'; readonly text: string };

export function slugifyHeading(raw: string, ordinal: number): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `doc-sec-${ordinal}-${ascii || 'section'}`;
}

export function sanitizeDocHref(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return null;
}

function splitTableRow(line: string): string[] {
  const stripped = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  let headingSeq = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // ATX Headings (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const text = headingMatch[2].trim();
      headingSeq += 1;
      blocks.push({
        type: 'heading',
        level,
        id: slugifyHeading(text, headingSeq),
        text,
      });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // GFM Pipe Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(rawLine);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes('|')) break;
        rows.push(splitTableRow(rowLine));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const l = lines[i].trim();
        const m = /^[-*]\s+(.+)$/.exec(l);
        if (m) {
          items.push(m[1].trim());
          i += 1;
        } else if (l && /^\s{2,}/.test(lines[i]) && items.length > 0) {
          items[items.length - 1] = `${items[items.length - 1]} ${l}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const l = lines[i].trim();
        const m = /^\d+\.\s+(.+)$/.exec(l);
        if (m) {
          items.push(m[1].trim());
          i += 1;
        } else if (l && /^\s{2,}/.test(lines[i]) && items.length > 0) {
          // Support nested bullet lines inside numbered items cleanly
          items[items.length - 1] = `${items[items.length - 1]} ${l.replace(/^[-*]\s+/, '· ')}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph (coalesce consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const nextTrim = lines[i].trim();
      if (
        !nextTrim ||
        nextTrim.startsWith('```') ||
        nextTrim.startsWith('#') ||
        nextTrim.startsWith('>') ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(nextTrim) ||
        /^[-*]\s+/.test(nextTrim) ||
        /^\d+\.\s+/.test(nextTrim) ||
        (nextTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

export function extractDocHeadings(blocks: readonly MarkdownBlock[]): DocHeadingItem[] {
  const out: DocHeadingItem[] = [];
  for (const b of blocks) {
    if (b.type === 'heading' && (b.level === 2 || b.level === 3)) {
      const cleanText = b.text.replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');
      out.push({ id: b.id, level: b.level, text: cleanText });
    }
  }
  return out;
}

/**
 * Pure React JSX inline Markdown token renderer (bold, italic, inline code, safe links).
 * Zero dangerouslySetInnerHTML, zero innerHTML, zero eval.
 */
function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const raw = match[0];
    const key = `${keyPrefix}-${tokenIdx}`;
    tokenIdx += 1;

    if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="font-mono-num text-[0.88em] px-1.5 py-0.5 rounded border"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--accent-cyan)',
          }}
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      nodes.push(
        <strong key={key} style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
          {renderInlineMarkdown(raw.slice(2, -2), `${key}-b`)}
        </strong>,
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      nodes.push(
        <em key={key} style={{ color: 'var(--text-primary)' }}>
          {raw.slice(1, -1)}
        </em>,
      );
    } else if (raw.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
      if (linkMatch) {
        const safeHref = sanitizeDocHref(linkMatch[2]);
        if (safeHref) {
          const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
          nodes.push(
            <a
              key={key}
              href={safeHref}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              className="underline decoration-dotted underline-offset-2 font-semibold"
              style={{ color: 'var(--accent-cyan)' }}
            >
              {linkMatch[1]}
            </a>,
          );
        } else {
          nodes.push(linkMatch[1]);
        }
      } else {
        nodes.push(raw);
      }
    } else {
      nodes.push(raw);
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export interface ProjectDocsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  locale: Locale;
  theme: ThemeMode;
}

export const ProjectDocsDrawer: React.FC<ProjectDocsDrawerProps> = ({
  isOpen,
  onClose,
  locale,
  theme,
}) => {
  const [activeTabIdx, setActiveTabIdx] = useState<number>(0);
  const [activeHeadingId, setActiveHeadingId] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const scrollPaneRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeDoc = PROJECT_DOCS_CATALOG[activeTabIdx] ?? PROJECT_DOCS_CATALOG[0];

  const blocks = useMemo(() => parseMarkdownBlocks(activeDoc.content), [activeDoc.content]);
  const headings = useMemo(() => extractDocHeadings(blocks), [blocks]);

  // Pause background WebGL2 & Living World overlay while reading (0% GPU)
  useEffect(() => {
    if (!isOpen) return;
    window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: true } }));
    return () => {
      window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: false } }));
    };
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Reset scroll to top & initial heading highlight when switching docs
  useEffect(() => {
    if (scrollPaneRef.current) {
      scrollPaneRef.current.scrollTop = 0;
    }
    setActiveHeadingId(headings[0]?.id ?? '');
    setCopied(false);
  }, [activeTabIdx, headings]);

  const handleJumpToSection = useCallback((headingId: string) => {
    setActiveHeadingId(headingId);
    const container = scrollPaneRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-doc-heading="${headingId}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleCopyMarkdown = useCallback(async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeDoc.content);
      }
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [activeDoc.content]);

  if (!isOpen || typeof document === 'undefined') return null;

  const scrimBg = theme === 'light' ? 'rgba(15, 23, 42, 0.56)' : 'rgba(3, 7, 15, 0.80)';
  const lineCount = activeDoc.content.split('\n').length;

  return createPortal(
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      style={{ backgroundColor: scrimBg }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          locale === 'vi'
            ? 'Hồ Sơ Kỹ Thuật & Tài Liệu Dự Án Helios Quant Terminal'
            : 'Helios Quant Terminal Engineering Dossier & Documentation'
        }
        data-testid="project-docs-drawer"
        className="w-full max-w-[1160px] h-[min(88vh,820px)] rounded-xl border shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Top Dossier Header */}
        <div
          className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="font-mono-num text-[10px] font-bold tracking-[0.14em] uppercase px-1.5 py-0.5 rounded border"
                style={{
                  borderColor: 'var(--accent-cyan)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--accent-cyan)',
                }}
              >
                WAVE 18 DOSSIER
              </span>
              <h2 className="font-display text-sm sm:text-base font-bold truncate">
                {locale === 'vi'
                  ? 'Hồ Sơ Kỹ Thuật — HELIOS QUANT TERMINAL v6.0'
                  : 'Engineering Dossier — HELIOS QUANT TERMINAL v6.0'}
              </h2>
            </div>
            <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
              {locale === 'vi' ? activeDoc.subtitleVi : activeDoc.subtitleEn}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="project-docs-copy-btn"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-[11px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
              style={{
                borderColor: copied ? 'var(--bid-color)' : 'var(--border-strong)',
                backgroundColor: copied ? 'var(--bid-soft)' : 'var(--bg-elevated)',
                color: copied ? 'var(--bid-color)' : 'var(--text-primary)',
              }}
            >
              {copied ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="w-3.5 h-3.5" aria-hidden="true">
                  <path d="M5 12.5 9.5 17 19 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-3.5 h-3.5" aria-hidden="true">
                  <rect x="9" y="9" width="11" height="11" rx="2" />
                  <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
                </svg>
              )}
              <span>
                {copied
                  ? locale === 'vi'
                    ? 'Đã sao chép'
                    : 'Copied MD'
                  : locale === 'vi'
                    ? 'Sao chép MD'
                    : 'Copy Markdown'}
              </span>
            </button>

            <button
              type="button"
              data-testid="project-docs-close-btn"
              aria-label={locale === 'vi' ? 'Đóng tài liệu' : 'Close documentation'}
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>ESC</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        {/* 4 Standalone Document Tabs */}
        <div
          className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-hairline)',
          }}
          role="tablist"
          aria-label={locale === 'vi' ? 'Danh mục tài liệu dự án' : 'Project Documentation Tabs'}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {PROJECT_DOCS_CATALOG.map((doc) => {
              const active = doc.index === activeTabIdx;
              return (
                <button
                  key={doc.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`project-docs-tab-${doc.index}`}
                  onClick={() => setActiveTabIdx(doc.index)}
                  className="px-3 py-1.5 rounded-md border text-[11.5px] font-mono-num font-bold cursor-pointer whitespace-nowrap transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent-cyan)' : 'var(--border-hairline)',
                    backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                    color: active ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  }}
                >
                  {locale === 'vi' ? doc.tabLabelVi : doc.tabLabelEn}
                </button>
              );
            })}
          </div>

          <div
            className="hidden lg:flex items-center gap-2 text-[10.5px] font-mono-num"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{activeDoc.fileName}</span>
            <span>·</span>
            <span>{lineCount} lines</span>
            <span>·</span>
            <span style={{ color: 'var(--bid-color)' }}>WebGL2 Paused (0% GPU)</span>
          </div>
        </div>

        {/* Main Split Body: Quick Section Jump + Pure JSX Markdown Reading Pane */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Desktop Section Outline */}
          <aside
            className="hidden md:flex flex-col w-60 shrink-0 border-r overflow-y-auto terminal-scroll p-3 gap-1"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
            aria-label={locale === 'vi' ? 'Mục lục nhanh' : 'Quick Section Jump'}
          >
            <div
              className="text-[10px] font-mono-num font-bold tracking-[0.12em] uppercase px-2 pb-1.5 mb-1 border-b"
              style={{
                color: 'var(--accent-amber)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {locale === 'vi' ? 'Mục Lục Nhanh' : 'Quick Section Jump'}
            </div>
            {headings.map((h) => {
              const selected = activeHeadingId === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => handleJumpToSection(h.id)}
                  className={`text-left rounded px-2 py-1.5 text-[11px] leading-snug cursor-pointer transition-colors ${
                    h.level === 3 ? 'pl-4 text-[10.5px]' : 'font-semibold'
                  }`}
                  style={{
                    backgroundColor: selected ? 'var(--bg-elevated)' : 'transparent',
                    color: selected ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                    borderLeft: selected ? '2px solid var(--accent-cyan)' : '2px solid transparent',
                  }}
                >
                  {h.text}
                </button>
              );
            })}
          </aside>

          {/* Mobile Quick Jump Strip */}
          {headings.length > 0 && (
            <div
              className="md:hidden px-3 py-2 border-b flex items-center gap-1.5 overflow-x-auto terminal-scroll shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {headings
                .filter((h) => h.level === 2)
                .map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleJumpToSection(h.id)}
                    className="px-2 py-1 rounded border text-[10.5px] font-mono-num whitespace-nowrap cursor-pointer shrink-0"
                    style={{
                      borderColor:
                        activeHeadingId === h.id ? 'var(--accent-cyan)' : 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-canvas)',
                      color:
                        activeHeadingId === h.id ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                    }}
                  >
                    {h.text}
                  </button>
                ))}
            </div>
          )}

          {/* Markdown Content Reader */}
          <article
            ref={scrollPaneRef}
            data-testid="project-docs-content"
            className="flex-1 min-w-0 overflow-y-auto terminal-scroll px-4 sm:px-7 py-5"
            style={{ backgroundColor: 'var(--bg-surface)' }}
          >
            <div className="max-w-[82ch] mx-auto flex flex-col gap-3.5 text-[13.5px] leading-[1.68]">
              {blocks.map((block, bIdx) => {
                const key = `b-${activeDoc.id}-${bIdx}`;

                if (block.type === 'heading') {
                  if (block.level === 1) {
                    return (
                      <h1
                        key={key}
                        data-doc-heading={block.id}
                        className="font-display text-lg sm:text-xl font-bold tracking-tight pb-2 border-b"
                        style={{
                          color: 'var(--text-primary)',
                          borderColor: 'var(--border-strong)',
                        }}
                      >
                        {renderInlineMarkdown(block.text, key)}
                      </h1>
                    );
                  }
                  if (block.level === 2) {
                    return (
                      <h2
                        key={key}
                        data-doc-heading={block.id}
                        className="font-display text-[15px] sm:text-base font-bold mt-3 pt-2 border-t scroll-mt-3"
                        style={{
                          color: 'var(--accent-cyan)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        {renderInlineMarkdown(block.text, key)}
                      </h2>
                    );
                  }
                  if (block.level === 3) {
                    return (
                      <h3
                        key={key}
                        data-doc-heading={block.id}
                        className="font-display text-[13.5px] font-bold mt-1.5 scroll-mt-3"
                        style={{ color: 'var(--accent-amber)' }}
                      >
                        {renderInlineMarkdown(block.text, key)}
                      </h3>
                    );
                  }
                  return (
                    <h4
                      key={key}
                      data-doc-heading={block.id}
                      className="font-semibold text-[13px] mt-1"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {renderInlineMarkdown(block.text, key)}
                    </h4>
                  );
                }

                if (block.type === 'hr') {
                  return (
                    <hr
                      key={key}
                      className="my-1 border-0 border-t"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    />
                  );
                }

                if (block.type === 'blockquote') {
                  return (
                    <blockquote
                      key={key}
                      className="rounded-r-md border-l-[3px] px-3.5 py-2.5 text-[12.5px] space-y-1"
                      style={{
                        borderLeftColor: 'var(--accent-cyan)',
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {block.lines.map((ln, li) => (
                        <p key={`${key}-q-${li}`}>{renderInlineMarkdown(ln, `${key}-q-${li}`)}</p>
                      ))}
                    </blockquote>
                  );
                }

                if (block.type === 'code') {
                  return (
                    <div
                      key={key}
                      className="rounded-lg border overflow-hidden"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg-canvas)',
                      }}
                    >
                      {block.lang && (
                        <div
                          className="px-3 py-1 border-b text-[10px] font-mono-num font-bold uppercase tracking-wider"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--accent-amber)',
                          }}
                        >
                          {block.lang}
                        </div>
                      )}
                      <pre
                        className="p-3 overflow-x-auto terminal-scroll font-mono-num text-[11.5px] leading-relaxed m-0"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <code>{block.code}</code>
                      </pre>
                    </div>
                  );
                }

                if (block.type === 'table') {
                  return (
                    <div
                      key={key}
                      className="w-full overflow-x-auto terminal-scroll rounded-lg border"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <table className="w-full border-collapse text-left text-[12px]">
                        <thead>
                          <tr
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {block.headers.map((head, hi) => (
                              <th
                                key={`${key}-th-${hi}`}
                                className="px-3 py-2 font-mono-num text-[11px] font-bold border-b whitespace-nowrap"
                                style={{ borderColor: 'var(--border-strong)' }}
                              >
                                {renderInlineMarkdown(head, `${key}-th-${hi}`)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {block.rows.map((row, ri) => (
                            <tr
                              key={`${key}-tr-${ri}`}
                              style={{
                                backgroundColor:
                                  ri % 2 === 1 ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                              }}
                            >
                              {row.map((cell, ci) => (
                                <td
                                  key={`${key}-td-${ri}-${ci}`}
                                  className="px-3 py-2 border-b align-top"
                                  style={{
                                    borderColor: 'var(--border-hairline)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  {renderInlineMarkdown(cell, `${key}-td-${ri}-${ci}`)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                if (block.type === 'list') {
                  if (block.ordered) {
                    return (
                      <ol
                        key={key}
                        className="list-decimal pl-5 space-y-1.5"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {block.items.map((item, li) => (
                          <li key={`${key}-ol-${li}`} className="pl-1">
                            {renderInlineMarkdown(item, `${key}-ol-${li}`)}
                          </li>
                        ))}
                      </ol>
                    );
                  }
                  return (
                    <ul
                      key={key}
                      className="list-disc pl-5 space-y-1.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {block.items.map((item, li) => (
                        <li key={`${key}-ul-${li}`} className="pl-1">
                          {renderInlineMarkdown(item, `${key}-ul-${li}`)}
                        </li>
                      ))}
                    </ul>
                  );
                }

                return (
                  <p key={key} style={{ color: 'var(--text-secondary)' }}>
                    {renderInlineMarkdown(block.text, key)}
                  </p>
                );
              })}
            </div>
          </article>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ProjectDocsDrawer;
