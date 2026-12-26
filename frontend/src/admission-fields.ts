type Field = {
  name: string;
  label: string;
  kind: 'text' | 'amount' | 'address';
  limit: number;
};

export const guardianFields = [
  { name: 'guardianName', label: 'Father or guardian name', kind: 'text', limit: 160 },
  { name: 'occupation', label: 'Occupation', kind: 'text', limit: 120 },
  { name: 'qualification', label: 'Qualification', kind: 'text', limit: 120 },
  { name: 'income', label: 'Income', kind: 'amount', limit: 0 },
  { name: 'caste', label: 'Caste', kind: 'text', limit: 120 },
] as const satisfies readonly Field[];

export const feeFields = [
  { name: 'admissionFee', label: 'Admission fee', kind: 'amount', limit: 0 },
  { name: 'tuitionFee', label: 'Tuition fee', kind: 'amount', limit: 0 },
] as const satisfies readonly Field[];

export const addressFields = [
  { name: 'temporaryAddress', label: 'Temporary address', kind: 'address', limit: 500 },
  { name: 'permanentAddress', label: 'Permanent address', kind: 'address', limit: 500 },
] as const satisfies readonly Field[];

export const signatureField = { name: 'guardianSignature', label: 'Father or guardian signature', kind: 'text', limit: 160 } as const;
export const admissionFields = [...guardianFields, ...feeFields, ...addressFields, signatureField] as const;
export type AdmissionFormDetails = Partial<Record<(typeof admissionFields)[number]['name'], string | null>>;
