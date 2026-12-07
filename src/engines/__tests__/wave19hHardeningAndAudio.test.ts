import { describe, expect, it, vi } from 'vitest';
import viteConfigRaw from '../../../vite.config.ts?raw';
import indexHtmlRaw from '../../../index.html?raw';
import { QuantAudioFoley } from '../quantAudioFoley';

const EMOJI_OR_DINGBAT_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const BACKDROP_FILTER_RE = /backdrop-filter|backdrop-blur/i;

const RAW_SRC_MODULES = import.meta.glob<string>(
  [
    '/src/**/*.ts',
    '/src/**/*.tsx',
    '/src/**/*.css',
    '!/src/**/__tests__/**',
  ],
  { query: '?raw', import: 'default', eager: true },
);

function readProjectFile(relPath: string): string {
  if (relPath === 'vite.config.ts') return viteConfigRaw;
  if (relPath === 'index.html') return indexHtmlRaw;
  const key = relPath.startsWith('/') ? relPath : `/${relPath}`;
  const content = RAW_SRC_MODULES[key];
  if (typeof content !== 'string') {
    throw new Error(`Missing raw source for ${relPath} (lookup key ${key})`);
  }
  return content;
}

function createFakeAudioContext() {
  let state: AudioContextState = 'running';
  const oscillators: Array<{
    type: OscillatorType;
    started: boolean;
    stopped: boolean;
    disconnected: boolean;
    onended: (() => void) | null;
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const gains: Array<{
    gain: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const suspend = vi.fn(async () => {
    state = 'suspended';
  });
  const resume = vi.fn(async () => {
    state = 'running';
  });
  const close = vi.fn(async () => {
    state = 'closed';
  });

  const ctx = {
    get state() {
      return state;
    },
    currentTime: 1.25,
    destination: {},
    createGain: vi.fn(() => {
      const node = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine' as OscillatorType,
        started: false,
        stopped: false,
        disconnected: false,
        onended: null as (() => void) | null,
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          osc.disconnected = true;
        }),
        start: vi.fn(() => {
          osc.started = true;
        }),
        stop: vi.fn(() => {
          osc.stopped = true;
        }),
      };
      oscillators.push(osc);
      return osc;
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass' as BiquadFilterType,
      frequency: { setValueAtTime: vi.fn() },
      Q: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    suspend,
    resume,
    close,
  };

  return {
    ctx: ctx as unknown as AudioContext,
    oscillators,
    gains,
    suspend,
    resume,
    close,
  };
}

describe('Wave 19H Bundle Preload Hygiene & Zero-Lag Interaction Hardening', () => {
  it('excludes lazy ProjectDocsDrawer & workbench-deep chunks from modulePreload and pins preload-helper in vendor-react', () => {
    const viteCfg = readProjectFile('vite.config.ts');
    expect(viteCfg).toContain('modulePreload');
    expect(viteCfg).toContain('resolveDependencies');
    expect(viteCfg).toContain("!dep.includes('ProjectDocsDrawer')");
    expect(viteCfg).toContain("!dep.includes('workbench-deep')");
    expect(viteCfg).toContain("id.includes('vite/preload-helper')");
  });

  it('uses startTransition and useDeferredValue across hot analytical & slider paths for <16ms INP', () => {
    const filesWithBoth = [
      'src/App.tsx',
      'src/components/HeliosHybridStage.tsx',
      'src/components/DeskRightRail.tsx',
      'src/components/QuantChartCanvas.tsx',
      'src/components/OptionsGreeksLab.tsx',
      'src/components/RiskVarVolatilityLab.tsx',
      'src/components/AlgoBacktestLab.tsx',
      'src/components/GridSearchHeatmapPanel.tsx',
      'src/components/SmartOrderRouterPanel.tsx',
    ];
    for (const rel of filesWithBoth) {
      const src = readProjectFile(rel);
      expect(src, `${rel} should use useDeferredValue`).toContain('useDeferredValue');
      expect(src, `${rel} should use startTransition`).toContain('startTransition');
    }

    const workbenchSrc = readProjectFile('src/components/DeepQuantWorkbench.tsx');
    expect(workbenchSrc).toContain('startTransition');
  });

  it('enforces tvt:pause-bg-webgl, document.hidden, and DPR <= 2 guards across all render/tick loops', () => {
    const hybrid = readProjectFile('src/graphics/heliosWebgl2HybridEngine.ts');
    expect(hybrid).toContain('tvt:pause-bg-webgl');
    expect(hybrid).toContain('document.hidden');
    expect(hybrid).toContain('Math.min(2.0, rawDpr)');

    const overlay = readProjectFile('src/components/QuantLivingOverlay.tsx');
    expect(overlay).toContain('tvt:pause-bg-webgl');
    expect(overlay).toContain('document.hidden');
    expect(overlay).toContain('Math.min(2, window.devicePixelRatio || 1)');

    const chart = readProjectFile('src/components/QuantChartCanvas.tsx');
    expect(chart).toContain('tvt:pause-bg-webgl');
    expect(chart).toContain('document.hidden');
    expect(chart).toContain('Math.min(2, window.devicePixelRatio || 1)');

    const app = readProjectFile('src/App.tsx');
    expect(app).toContain('tvt:pause-bg-webgl');
    expect(app).toContain('document.hidden || docsOpenRef.current || bgPausedRef.current');
  });

  it('enforces zero backdrop-filter, zero UI emojis, and zero external audio URLs across production files', () => {
    const entries: Array<[string, string]> = [
      ['index.html', indexHtmlRaw],
      ...Object.entries(RAW_SRC_MODULES),
    ];
    expect(entries.length).toBeGreaterThan(20);

    for (const [rel, content] of entries) {
      expect(BACKDROP_FILTER_RE.test(content), `Found backdrop-filter in ${rel}`).toBe(false);
      expect(EMOJI_OR_DINGBAT_RE.test(content), `Found emoji/dingbat in ${rel}`).toBe(false);
    }

    const foleySrc = readProjectFile('src/engines/quantAudioFoley.ts');
    expect(foleySrc).not.toMatch(/https?:\/\/|\.(mp3|wav|ogg|flac|m4a)/i);

    const stageSrc = readProjectFile('src/components/HeliosHybridStage.tsx');
    expect(stageSrc).toContain('data-testid="quant-sound-toggle-btn"');
    expect(stageSrc).toContain('Sound: OFF');
    expect(stageSrc).toContain('Sound: ON');
    expect(stageSrc).toContain('Âm Thanh: TẮT');
    expect(stageSrc).toContain('Âm Thanh: BẬT');
  });
});

describe('Wave 19H QuantAudioFoley Opt-In Procedural Web Audio Engine', () => {
  it('stays muted by default and creates ZERO AudioContext until explicit user opt-in', () => {
    const factory = vi.fn(() => createFakeAudioContext().ctx);
    const foley = new QuantAudioFoley({ audioContextFactory: factory });

    expect(foley.isEnabled()).toBe(false);
    expect(foley.getSnapshot().contextCreated).toBe(false);
    expect(foley.isEffectivelyAudible()).toBe(false);

    // Triggering voices while muted must NOT construct AudioContext
    foley.playOrderFill('buy');
    foley.playTapeTick(1);
    foley.playVolAlert('gamma-squeeze');
    foley.playPhaseTransition('alpha-locked');
    expect(factory).not.toHaveBeenCalled();

    foley.dispose();
  });

  it('synthesizes ambient bed, order fills, rate-limited tape ticks, vol alerts, and phase chords after opt-in', () => {
    let clockMs = 1_000;
    const fake = createFakeAudioContext();
    const foley = new QuantAudioFoley({
      audioContextFactory: () => fake.ctx,
      tapeTickCooldownMs: 900,
      nowMs: () => clockMs,
    });

    expect(foley.toggle()).toBe(true);
    expect(foley.isEnabled()).toBe(true);
    expect(foley.isEffectivelyAudible()).toBe(true);
    expect(foley.getSnapshot().contextCreated).toBe(true);

    // Ambient bed starts 3 oscillators (2 warm floor hums + 1 breathing LFO)
    expect(fake.oscillators).toHaveLength(3);
    expect(fake.oscillators.every((o) => o.started)).toBe(true);

    // Order fill adds 3 oscillators (2 harmonic tones + 1 crisp transient click)
    const beforeFill = fake.oscillators.length;
    foley.playOrderFill('buy');
    expect(fake.oscillators.length).toBe(beforeFill + 3);

    // Rate-limited tape ticks: first plays (+1), second within cooldown is skipped, third after cooldown plays (+1)
    const beforeTick = fake.oscillators.length;
    foley.playTapeTick(1);
    expect(fake.oscillators.length).toBe(beforeTick + 1);
    clockMs += 300;
    foley.playTapeTick(-1);
    expect(fake.oscillators.length).toBe(beforeTick + 1);
    clockMs += 700;
    foley.playTapeTick(-1);
    expect(fake.oscillators.length).toBe(beforeTick + 2);

    // Gamma-squeeze shimmer (4 notes) & vol-shock radar (3 pulses) & delta-hedge chord (4 notes) & alpha-locked chord (4 notes)
    const beforePhase = fake.oscillators.length;
    foley.playPhaseTransition('gamma-squeeze');
    expect(fake.oscillators.length).toBe(beforePhase + 4);
    foley.playPhaseTransition('vol-shock');
    expect(fake.oscillators.length).toBe(beforePhase + 7);
    foley.playPhaseTransition('delta-hedge');
    expect(fake.oscillators.length).toBe(beforePhase + 11);
    foley.playPhaseTransition('alpha-locked');
    expect(fake.oscillators.length).toBe(beforePhase + 15);

    foley.dispose();
  });

  it('auto-silences immediately on external pause (Docs drawer / live pause) and disposes cleanly', () => {
    const fake = createFakeAudioContext();
    const foley = new QuantAudioFoley({ audioContextFactory: () => fake.ctx });

    expect(foley.enable()).toBe(true);
    expect(foley.isEffectivelyAudible()).toBe(true);

    // Docs drawer opens or live engine pauses -> immediate silence & suspend
    foley.setExternalPause(true);
    expect(foley.isEffectivelyAudible()).toBe(false);
    expect(fake.suspend).toHaveBeenCalledTimes(1);

    const oscBeforePausedCall = fake.oscillators.length;
    foley.playOrderFill('sell');
    expect(fake.oscillators.length).toBe(oscBeforePausedCall);

    // Resume when Docs drawer closes
    foley.setExternalPause(false);
    expect(foley.isEffectivelyAudible()).toBe(true);
    expect(fake.resume).toHaveBeenCalledTimes(1);

    // Manual toggle OFF suspends cleanly
    expect(foley.toggle()).toBe(false);
    expect(foley.isEnabled()).toBe(false);
    expect(fake.suspend).toHaveBeenCalledTimes(2);

    // Dispose stops ambient oscillators, closes AudioContext, and blocks further activation
    foley.dispose();
    expect(foley.getSnapshot().disposed).toBe(true);
    expect(fake.oscillators[0].stopped).toBe(true);
    expect(fake.oscillators[1].stopped).toBe(true);
    expect(fake.oscillators[2].stopped).toBe(true);
    expect(fake.close).toHaveBeenCalledTimes(1);
    expect(foley.enable()).toBe(false);
  });

  it('handles missing or throwing AudioContext safely with silent no-op fallback', () => {
    const foleyNull = new QuantAudioFoley({ audioContextFactory: () => null });
    expect(foleyNull.enable()).toBe(false);
    expect(foleyNull.isEnabled()).toBe(false);
    expect(foleyNull.getSnapshot().supported).toBe(false);
    expect(() => {
      foleyNull.playOrderFill('buy');
      foleyNull.playVolAlert('vol-shock');
      foleyNull.playPhaseTransition('delta-hedge');
      foleyNull.setExternalPause(true);
      foleyNull.dispose();
    }).not.toThrow();

    const foleyThrow = new QuantAudioFoley({
      audioContextFactory: () => {
        throw new Error('Blocked by policy');
      },
    });
    expect(() => foleyThrow.toggle()).not.toThrow();
    expect(foleyThrow.isEnabled()).toBe(false);
    foleyThrow.dispose();
  });

  it('auto-silences on tvt:pause-bg-webgl and document visibilitychange events and unregisters listeners on dispose()', () => {
    const winListeners = new Map<string, Set<(ev: Event) => void>>();
    const docListeners = new Map<string, Set<(ev: Event) => void>>();
    const fakeDoc = {
      hidden: false,
      addEventListener: vi.fn((name: string, fn: (ev: Event) => void) => {
        if (!docListeners.has(name)) docListeners.set(name, new Set());
        docListeners.get(name)!.add(fn);
      }),
      removeEventListener: vi.fn((name: string, fn: (ev: Event) => void) => {
        docListeners.get(name)?.delete(fn);
      }),
    };
    const fakeWin = {
      addEventListener: vi.fn((name: string, fn: (ev: Event) => void) => {
        if (!winListeners.has(name)) winListeners.set(name, new Set());
        winListeners.get(name)!.add(fn);
      }),
      removeEventListener: vi.fn((name: string, fn: (ev: Event) => void) => {
        winListeners.get(name)?.delete(fn);
      }),
    };

    vi.stubGlobal('window', fakeWin);
    vi.stubGlobal('document', fakeDoc);

    try {
      const fake = createFakeAudioContext();
      const foley = new QuantAudioFoley({ audioContextFactory: () => fake.ctx });
      expect(foley.enable()).toBe(true);
      expect(foley.isEffectivelyAudible()).toBe(true);

      // Dispatch tvt:pause-bg-webgl { paused: true }
      for (const fn of winListeners.get('tvt:pause-bg-webgl') ?? []) {
        fn({ detail: { paused: true } } as unknown as Event);
      }
      expect(foley.getSnapshot().bgPaused).toBe(true);
      expect(foley.isEffectivelyAudible()).toBe(false);
      expect(fake.suspend).toHaveBeenCalledTimes(1);

      // Dispatch tvt:pause-bg-webgl { paused: false }
      for (const fn of winListeners.get('tvt:pause-bg-webgl') ?? []) {
        fn({ detail: { paused: false } } as unknown as Event);
      }
      expect(foley.getSnapshot().bgPaused).toBe(false);
      expect(foley.isEffectivelyAudible()).toBe(true);
      expect(fake.resume).toHaveBeenCalledTimes(1);

      // Simulate document.hidden = true via visibilitychange
      fakeDoc.hidden = true;
      for (const fn of docListeners.get('visibilitychange') ?? []) {
        fn({} as Event);
      }
      expect(foley.getSnapshot().documentHidden).toBe(true);
      expect(foley.isEffectivelyAudible()).toBe(false);
      expect(fake.suspend).toHaveBeenCalledTimes(2);

      // Simulate tab visible again
      fakeDoc.hidden = false;
      for (const fn of docListeners.get('visibilitychange') ?? []) {
        fn({} as Event);
      }
      expect(foley.isEffectivelyAudible()).toBe(true);
      expect(fake.resume).toHaveBeenCalledTimes(2);

      // Dispose removes all listeners cleanly
      foley.dispose();
      expect(winListeners.get('tvt:pause-bg-webgl')?.size ?? 0).toBe(0);
      expect(docListeners.get('visibilitychange')?.size ?? 0).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
