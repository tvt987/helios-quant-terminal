import { describe, expect, it } from 'vitest';
import {
  PROJECT_DOCS_CATALOG,
  extractDocHeadings,
  parseMarkdownBlocks,
  sanitizeDocHref,
} from '../ProjectDocsDrawer';

const FORBIDDEN_EMOJI_OR_DINGBAT_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const FORBIDDEN_HTML_INJECTION_RE =
  /<script\b|<iframe\b|<object\b|<embed\b|javascript:|onerror\s*=|onload\s*=|onclick\s*=/i;

describe('Wave 18 Standalone Markdown Dossier & ProjectDocsDrawer', () => {
  it('loads all 4 separate standalone markdown files with distinct non-empty bilingual content', () => {
    expect(PROJECT_DOCS_CATALOG).toHaveLength(4);
    expect(PROJECT_DOCS_CATALOG.map((d) => d.fileName)).toEqual([
      'docs/01-project-overview.md',
      'docs/02-user-guide.md',
      'docs/03-tech-architecture.md',
      'docs/04-engineering-skills.md',
    ]);

    const seenContents = new Set<string>();
    for (const doc of PROJECT_DOCS_CATALOG) {
      expect(doc.content.trim().length).toBeGreaterThan(2500);
      expect(seenContents.has(doc.content)).toBe(false);
      seenContents.add(doc.content);

      const blocks = parseMarkdownBlocks(doc.content);
      const headings = extractDocHeadings(blocks);
      expect(blocks.length).toBeGreaterThan(10);
      expect(headings.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('grounds every document in verified helios-quant-terminal codebase modules & capabilities', () => {
    const [overview, guide, arch, skills] = PROJECT_DOCS_CATALOG;

    // 01 Overview
    expect(overview.content).toContain('Tổng Quan Dự Án');
    expect(overview.content).toContain('Project Overview');
    expect(overview.content).toContain('QuantActivityDirector');
    expect(overview.content).toContain('VN30F1M');
    expect(overview.content).toContain('64x48');

    // 02 User Guide
    expect(guide.content).toContain('Hướng Dẫn Sử Dụng');
    expect(guide.content).toContain('User Guide');
    expect(guide.content).toContain('Delta Hedge');
    expect(guide.content).toContain('Gamma Squeeze');
    expect(guide.content).toContain('Vol Shock');
    expect(guide.content).toContain('Alpha Locked');
    expect(guide.content).toContain('Auto-Cycle');

    // 03 Tech Architecture
    expect(arch.content).toContain('Công Nghệ Bên Trong');
    expect(arch.content).toContain('Tech Stack & Architecture');
    expect(arch.content).toContain('^19.2.0');
    expect(arch.content).toContain('fastapi');
    expect(arch.content).toContain('IMPLIED_VOL_SMILE');
    expect(arch.content).toContain('0 PointLights');
    expect(arch.content).toContain('SwiftShader');
    expect(arch.content).toContain('Content-Security-Policy');
    expect(arch.content).toContain('tvt:pause-bg-webgl');

    // 04 Engineering Skills
    expect(skills.content).toContain('Kỹ Năng Kỹ Thuật');
    expect(skills.content).toContain('Engineering Skills Matrix');
    expect(skills.content).toContain('Black-Scholes-Merton');
    expect(skills.content).toContain('Gil Tene');
    expect(skills.content).toContain('Cholesky');
    expect(skills.content).toContain('Karush-Kuhn-Tucker');
  });

  it('enforces zero UI emojis, zero dingbats, and zero HTML/XSS injection payloads across all docs', () => {
    for (const doc of PROJECT_DOCS_CATALOG) {
      for (const meta of [doc.tabLabelVi, doc.tabLabelEn, doc.subtitleVi, doc.subtitleEn, doc.content]) {
        expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(meta)).toBe(false);
      }
      expect(FORBIDDEN_HTML_INJECTION_RE.test(doc.content)).toBe(false);
    }
  });

  it('parses headings, code fences, GFM tables, lists, blockquotes and sanitizes links safely', () => {
    const sample = [
      '# Title',
      '',
      '> Callout line',
      '',
      '## Section One',
      '',
      '| Col A | Col B |',
      '| :--- | :--- |',
      '| `foo` | **bar** |',
      '',
      '- item one',
      '- item two',
      '',
      '```ts',
      'const x = 1;',
      '```',
    ].join('\n');

    const blocks = parseMarkdownBlocks(sample);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'blockquote',
      'heading',
      'table',
      'list',
      'code',
    ]);

    const tableBlock = blocks[3];
    expect(tableBlock.type).toBe('table');
    if (tableBlock.type === 'table') {
      expect(tableBlock.headers).toEqual(['Col A', 'Col B']);
      expect(tableBlock.rows).toEqual([['`foo`', '**bar**']]);
    }

    const headings = extractDocHeadings(blocks);
    expect(headings).toHaveLength(1);
    expect(headings[0].text).toBe('Section One');

    expect(sanitizeDocHref('https://github.com/tvt987')).toBe('https://github.com/tvt987');
    expect(sanitizeDocHref('#section-1')).toBe('#section-1');
    expect(sanitizeDocHref('./docs/openapi.yaml')).toBe('./docs/openapi.yaml');
    expect(sanitizeDocHref('javascript:alert(1)')).toBeNull();
    expect(sanitizeDocHref('data:text/html,<script>alert(1)</script>')).toBeNull();
  });
});
