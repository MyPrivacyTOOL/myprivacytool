import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import HexagonGrid from './HexagonGrid';
import type { HexagonData } from '@/lib/deviceDetection';

// MPC-11738 follow-up: the DNS-leak fix guide is a modal. It opens only when the visitor presses "See how to fix",
// never by itself when the leak guess lands (it used to open 2s later, over the tiles, in the middle of the scan).

vi.mock('./VoiceAI', () => ({ default: () => null }));
vi.mock('./RiskScore', () => ({ default: () => null }));
vi.mock('./LanguageIntelligencePanel', () => ({ default: () => null }));
vi.mock('./FingerprintPanel', () => ({ default: () => null }));
vi.mock('./StoragePanel', () => ({ default: () => null }));
vi.mock('./SocialAccountsPanel', () => ({ default: () => null }));
vi.mock('./SecurityPanel', () => ({ default: () => null }));
vi.mock('./BehaviorPanel', () => ({ default: () => null }));
vi.mock('./FinalSummaryPanel', () => ({ default: () => null }));
// The stub shows whether the guide was opened. It is only mounted once something asked to open it.
vi.mock('./DNSLeakFixGuide', () => ({
  default: ({ open }: { open: boolean }) => <div data-testid="dns-guide" data-open={String(open)} />,
}));
vi.mock('@/lib/securityDetection', async (orig) => ({
  ...(await orig<typeof import('@/lib/securityDetection')>()),
  detectDNSLeak: vi.fn(async () => ({
    checked: true, isLeaking: true, dnsServers: ['192.168.1.20'], expectedLocation: 'UTC',
    actualLocation: 'Public IP detected: 203.0.113...', vpnDetected: false, risk: 'critical',
  })),
}));
vi.mock('@/lib/behaviorDetection', () => ({
  startBehaviorTracking: vi.fn(),
  stopBehaviorTracking: vi.fn(),
  getAllBehaviorData: vi.fn(() => ({})),
}));
vi.mock('@/lib/analytics', () => ({
  trackHexagonConfirm: vi.fn(),
  trackDeepScanUnlocked: vi.fn(),
  trackFunnelStep: vi.fn(),
  trackHexagonAccuracy: vi.fn(),
  trackTimeToFirstConfirmation: vi.fn(),
  trackActivity: vi.fn(),
  trackScanStarted: vi.fn(),
}));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

const makeHexagons = (): HexagonData[] =>
  Array.from({ length: 50 }, (_, i) => ({
    id: `hex-${i}`,
    label: `Label ${i}`,
    value: `Value ${i}`,
    icon: '•',
    confidence: 80,
    risk: 'risk',
    confirmed: false,
    category: 'device' as const,
  }));

// Confirm every visible hexagon, let the next wave reveal, repeat until the security wave has fired and its leak check has answered.
async function scanUntilLeakBanner() {
  for (let round = 0; round < 40 && !screen.queryByText('Security notice'); round++) {
    for (const b of screen.getAllByRole('button')) fireEvent.click(b);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  }
}

describe('DNS-leak fix guide', () => {
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); }); // jsdom has none; the grid scrolls itself into view on each reveal
  afterEach(() => { vi.useRealTimers(); });

  it('does not open by itself when the leak guess lands, and opens when the visitor presses See how to fix', async () => {
    vi.useFakeTimers();
    render(<HexagonGrid hexagons={makeHexagons()} />);
    await scanUntilLeakBanner();

    expect(screen.getByText('Security notice')).toBeInTheDocument();
    // well past the old 2s auto-open
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(screen.queryByTestId('dns-guide')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /see how to fix/i }));
    await act(async () => { await vi.advanceTimersByTimeAsync(500); }); // the guide is React.lazy: let it load
    expect(screen.getByTestId('dns-guide')).toHaveAttribute('data-open', 'true');
    // Walking 40 confirmations through the reveal waves takes ~3s locally and over 5s on the CI runner with coverage on,
    // so it gets its own budget instead of the 5s default.
  }, 30_000);
});
