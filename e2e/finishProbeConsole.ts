import type { TestInfo } from "@playwright/test";

/**
 * finish-probe.html on swiftshader: PMREM + teardown on the WebGL2 backend logs these exact lines.
 * Wired only for the R8 test in finishes.spec.ts (plant: catalog home must stay silent).
 */
export const FINISH_PROBE_CONSOLE_ALLOWS: readonly RegExp[] = [
  /^\[\.WebGL-[0-9a-fx]+\] GL_INVALID_OPERATION: glFramebufferTexture2D: Invalid or unsupported texture target\.$/,
  /^\[\.WebGL-[0-9a-fx]+\] GL_INVALID_FRAMEBUFFER_OPERATION: glClearBufferfv: Framebuffer is incomplete: No attachments and default size is zero\.$/,
  /^\[\.WebGL-[0-9a-fx]+\] GL_INVALID_FRAMEBUFFER_OPERATION: glClearBufferfi: Framebuffer is incomplete: No attachments and default size is zero\.$/,
  /^\[\.WebGL-[0-9a-fx]+\] GL_INVALID_FRAMEBUFFER_OPERATION: glDrawElements: Framebuffer is incomplete: No attachments and default size is zero\.$/,
];

export function finishProbeConsoleAllows(testInfo: TestInfo): readonly RegExp[] {
  if (testInfo.file.includes("finishes.spec.ts") && testInfo.title.includes("finish probe page")) {
    return FINISH_PROBE_CONSOLE_ALLOWS;
  }
  return [];
}
