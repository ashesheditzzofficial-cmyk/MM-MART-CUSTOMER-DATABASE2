export interface Customer {
  id: number;
  customerCode: string;
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerStats {
  total: number;
  addedToday: number;
  recent7Days: number;
  withName: number;
}

export interface CustomerFormPayload {
  fullName: string;
  contactNumber: string;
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
