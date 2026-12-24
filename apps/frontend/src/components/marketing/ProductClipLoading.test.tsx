import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductClip } from './ProductMedia';

function mockIntersectionObserver(intersecting: boolean) {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe() {
        if (intersecting) {
          this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
      }
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    },
  );
}

describe('ProductClip deferred video loading', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows Play before the clip loads and loads the video when pressed', () => {
    mockIntersectionObserver(false);
    const { container } = render(
      <ProductClip
        videoSrc="/product/clip-export-flow.mp4"
        posterStem="step-4-export-qdpx"
        alt="Export flow clip"
        label="export flow clip"
      />,
    );

    expect(container.querySelector('video')).toBeNull();
    const button = screen.getByRole('button', { name: 'Play export flow clip' });
    expect(button).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(button);

    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute('preload', 'none');
    expect(screen.getByRole('button', { name: 'Pause export flow clip' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps only the poster image when reduced motion is enabled', () => {
    mockIntersectionObserver(true);
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const { container } = render(
      <ProductClip
        videoSrc="/product/clip-coding-transcript.mp4"
        posterStem="hero-canvas-workspace"
        alt="QualCanvas coding clip"
        label="QualCanvas coding clip"
        priority
      />,
    );

    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('img', { name: 'QualCanvas coding clip' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('holds video loading when Save-Data is enabled until Play is pressed', () => {
    mockIntersectionObserver(true);
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData: true },
    });
    try {
      const { container } = render(
        <ProductClip
          videoSrc="/product/clip-export-flow.mp4"
          posterStem="step-4-export-qdpx"
          alt="Export flow clip"
          label="export flow clip"
        />,
      );

      expect(container.querySelector('video')).toBeNull();
      const button = screen.getByRole('button', { name: 'Play export flow clip' });
      fireEvent.click(button);
      expect(container.querySelector('video')).not.toBeNull();
      expect(screen.getByRole('button', { name: 'Pause export flow clip' })).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(navigator, 'connection');
    }
  });
});
