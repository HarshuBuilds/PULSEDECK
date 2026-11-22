/**
 * Shared jsdom globals for the headless App suites.
 *
 * Both `ui.test.ts` and `shareApp.test.ts` mount the real App. Keeping the
 * browser shims here means the mounts exercise one definition of the DOM
 * environment, not two copies that can drift apart.
 */

export function installJsdomGlobals(win: import('jsdom').DOMWindow): void {
  const define = (key: string, value: unknown) => {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };

  define('window', win);
  define('document', win.document);
  define('navigator', win.navigator);
  define('localStorage', win.localStorage);
  define('HTMLElement', win.HTMLElement);
  define('HTMLInputElement', win.HTMLInputElement);
  define('HTMLButtonElement', win.HTMLButtonElement);
  define('HTMLCanvasElement', win.HTMLCanvasElement);
  define('Element', win.Element);
  define('Node', win.Node);
  define('Event', win.Event);
  define('MouseEvent', win.MouseEvent);
  define('KeyboardEvent', win.KeyboardEvent);
  define('getComputedStyle', win.getComputedStyle.bind(win));
  define('IS_REACT_ACT_ENVIRONMENT', true);

  win.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof win.matchMedia;
  win.scrollTo = (() => undefined) as typeof win.scrollTo;
  win.HTMLElement.prototype.scrollIntoView = () => undefined;
  win.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 900,
      bottom: 600,
      width: 900,
      height: 600,
      toJSON: () => ({}),
    } as DOMRect;
  };

  const raf = (callback: FrameRequestCallback): number => {
    void callback; // Draw calls are not under test; never spin a timer.
    return 1;
  };
  define('requestAnimationFrame', raf);
  define('cancelAnimationFrame', () => undefined);
  win.requestAnimationFrame = raf;
  win.cancelAnimationFrame = () => undefined;
  define('ResizeObserver', class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  define('IntersectionObserver', class IntersectionObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });

  const context = new Proxy({} as Record<string, unknown>, {
    get(target, property) {
      if (property === 'canvas') return win.document.createElement('canvas');
      if (property === 'createLinearGradient' || property === 'createRadialGradient') {
        return () => ({ addColorStop: () => undefined });
      }
      if (property === 'createPattern') return () => null;
      if (property === 'measureText') return () => ({ width: 12 });
      if (property === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (typeof property === 'string' && !(property in target)) {
        target[property] = () => undefined;
      }
      return target[property as string];
    },
    set(target, property, value) {
      target[property as string] = value;
      return true;
    },
  });
  win.HTMLCanvasElement.prototype.getContext = (() =>
    context) as unknown as HTMLCanvasElement['getContext'];
}
