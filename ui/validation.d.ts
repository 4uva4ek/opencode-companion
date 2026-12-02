type Validator = ((value: unknown) => boolean) & {
  errors?: Array<{ instancePath: string; message: string }>;
};
declare const checks: Validator[];
export default checks;
