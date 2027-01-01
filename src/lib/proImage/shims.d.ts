declare module 'utif' {
  const UTIF: any;
  export default UTIF;
}

declare module '*.mjs?url' {
  const src: string;
  export default src;
}

declare module 'gifenc' {
  export function GIFEncoder(opts?: any): {
    writeFrame(index: Uint8Array, width: number, height: number, opts?: any): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
  };
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, opts?: any): any[][];
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: any[][], format?: string): Uint8Array;
}
