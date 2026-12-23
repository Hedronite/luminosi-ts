export {};

declare global {
  interface Window {
    __runR8?: (forceWebGL: boolean) => Promise<Record<string, unknown>>;
    __cspViolations?: string[];
  }
}
