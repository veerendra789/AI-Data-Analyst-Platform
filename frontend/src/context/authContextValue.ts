import { createContext } from "react";
import type { User } from "../types/auth";

export type AuthContextValue = {
  user: User | null;
  isLoading: boolean;
  profileUnavailable: boolean;
  login: (email: string, password: string) => Promise<void>;
  retryProfile: () => Promise<void>;
  recoveryReady: boolean;
  resetPassword: (password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);
