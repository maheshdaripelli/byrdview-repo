export type RhombusErrorCode =
  | "LIVE_CAMERA_EXCLUDED"
  | "CAPABILITY_NOT_ENABLED"
  | "INVALID_TENANT"
  | "INVALID_REQUEST"
  | "UNIT4_BLOCKED"
  | "TEXT_NOT_EXECUTABLE";

export class RhombusIntegrationError extends Error {
  code: RhombusErrorCode;

  constructor(message: string, code: RhombusErrorCode) {
    super(message);
    this.name = "RhombusIntegrationError";
    this.code = code;
  }
}
