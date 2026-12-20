export class ConfigurationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ConfigurationError';
    this.code = code;
  }
}

export class StageFailed extends Error {
  readonly stage: number;
  readonly code: string;
  readonly detail: string | null;

  constructor(stage: number, code: string, detail: string | null = null) {
    super(`Stage ${stage} failed: ${code}`);
    this.name = 'StageFailed';
    this.stage = stage;
    this.code = code;
    this.detail = detail;
  }
}
