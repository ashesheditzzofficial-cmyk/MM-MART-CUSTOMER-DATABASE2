export type AgeCategory = 'above_18' | 'below_18';

export interface Customer {
  id: number;
  customerCode: string;
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  address: string;
  ageCategory: AgeCategory;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerStats {
  total: number;
  above18: number;
  below18: number;
  recent7Days: number;
}

export interface CustomerFormPayload {
  fullName: string;
  contactNumber: string;
  address: string;
  ageCategory: AgeCategory;
}

export interface AdminProfile {
  name: string;
  email: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  usesEnvPasscode: boolean;
}

export interface AuthSuccessResponse {
  token: string;
  admin: AdminProfile;
}
