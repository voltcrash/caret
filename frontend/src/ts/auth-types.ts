export type AuthUser = {
  uid: string;
  email: string;
  displayName: string;
  registered?: boolean;
  providerData: { providerId: string; email: string | null }[];
};
export type SocialProvider = "google" | "github";
