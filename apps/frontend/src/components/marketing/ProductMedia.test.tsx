import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductClip } from './ProductMedia';

describe('ProductClip pause button placement flag', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private cb: IntersectionObserverCallback;
        constructor(cb: IntersectionObserverCallback) {
          this.cb = cb;
        }
        observe() {
          this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
        disconnect() {}
        unobserve() {}
        takeRecords() {
          return [];
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('keeps pause button at bottom-right when VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED is OFF', () => {
    vi.stubEnv('VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED', '');
    render(
      <ProductClip
        videoSrc="/product/clip-coding-transcript.mp4"
        posterStem="clip-coding-transcript"
        alt="QualCanvas coding clip"
        label="QualCanvas coding clip"
      />,
    );

    const button = screen.getByRole('button', { name: 'Pause QualCanvas coding clip' });
    expect(button.className).toContain('bottom-3');
    expect(button.className).toContain('right-3');
    expect(button.className).not.toContain('top-3');
  });

  it('moves pause button to top-right with 44x44px hit area when VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED is true', () => {
    vi.stubEnv('VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED', 'true');
    render(
      <ProductClip
        videoSrc="/product/clip-coding-transcript.mp4"
        posterStem="clip-coding-transcript"
        alt="QualCanvas coding clip"
        label="QualCanvas coding clip"
      />,
    );

    const button = screen.getByRole('button', { name: 'Pause QualCanvas coding clip' });
    expect(button.className).toContain('top-3');
    expect(button.className).toContain('right-3');
    expect(button.className).toContain('min-h-11');
    expect(button.className).toContain('min-w-11');
    expect(button.className).not.toContain('bottom-3');
  });
});
