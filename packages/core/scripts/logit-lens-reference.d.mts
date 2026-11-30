export interface LensReadout {
  tokenIds: number[];
  logits: Float64Array;
  probabilities: Float64Array;
}

export interface LensReadoutInput {
  residual: Float64Array | number[];
  normWeight: Float64Array | number[];
  outputWeight: { shape: number[]; values: Float64Array };
  epsilon: number;
  softcap?: number;
  topK?: number;
}

export function rmsNorm(
  vector: ArrayLike<number>,
  weight: ArrayLike<number> | null,
  epsilon: number,
): Float64Array;

export function applySoftcap(logits: ArrayLike<number>, softcap: number): ArrayLike<number>;

export function softmax(logits: ArrayLike<number>): Float64Array;

export function lensReadout(input: LensReadoutInput): LensReadout;

export function withinTolerance(
  actual: number,
  reference: number,
  atol?: number,
  rtol?: number,
): boolean;

export function goldenDigest(dataset: unknown): string;

export class GgufReader {
  static open(file: string): Promise<GgufReader>;
  readonly metadata: Map<string, unknown>;
  tensors(): Map<string, { name: string; shape: number[]; type: number; dataOffset: number }>;
  float32(name: string): Promise<{ shape: number[]; values: Float64Array }>;
  close(): Promise<void>;
}
