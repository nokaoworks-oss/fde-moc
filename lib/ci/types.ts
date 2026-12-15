export type CIIssue = { message: string; cause?: string; fix?: string };

export type CheckResult = {
  name: string;
  ok: boolean;
  detail: string;
  issues?: CIIssue[];
  ms?: number;
};
