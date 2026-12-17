import { User } from '@/types';
import { create } from 'zustand';
import { removeAuthCookie, setAuthCookie } from '@/actions/auth';
import { useCartStore } from '@/store/useCartStore';
import { useAddressStore } from '@/store/useAddressStore';


interface AuthState {
  user: User | null;
  setUser: (user: User | null) => void;
  syncSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  changeDefaultAddress: (addressId: number, onError: (code: string | undefined, message: string) => void
  ) => Promise<boolean>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  setUser: (user) => set({ user }),

  // Hydrate user + cart + addresses from the server (cookie auth via the
  // /api proxy). Returns false when there is no valid session (e.g. 401),
  // leaving all stores cleared.
  syncSession: async () => {
    try {
      let res = await fetch(`/api/auth/me`);

      if (res.status === 401) {
        // Legacy migration: sessions created before httpOnly-cookie auth
        // live in localStorage. Exchange that token for the cookie once,
        // then delete the localStorage copy.
        const legacyToken = typeof window !== "undefined" ? localStorage.getItem("token") : null;
        if (legacyToken) {
          localStorage.removeItem("token");
          await setAuthCookie(legacyToken).catch(() => {});
          res = await fetch(`/api/auth/me`);
        }
      }

      if (!res.ok) {
        if (res.status === 401) {
          // Genuinely unauthenticated: drop the stale cookie and state.
          // Other statuses (5xx etc.) keep both — a transient backend
          // error must not destroy a valid session.
          await removeAuthCookie().catch(() => {});
          useCartStore.setState({ items: [], isLoaded: true });
          useAddressStore.setState({ addresses: [] });
          set({ user: null });
        }
        return false;
      }

      // Cookie session is authoritative now; drop any stale legacy token.
      if (typeof window !== "undefined") localStorage.removeItem("token");

      const data = await res.json();
      set({ user: data });
      await Promise.all([
        useCartStore.getState().fetchCart(),
        useAddressStore.getState().setAddresses(),
      ]);
      return true;
    } catch {
      // Network error: keep the cookie (session may still be valid) but
      // report failure so callers don't assume a hydrated session.
      return false;
    }
  },

  logout: async() => {
    await removeAuthCookie();
    useCartStore.setState({ items: [], isLoaded: false });
    useAddressStore.setState({ addresses: [] });
    set({ user: null });
  },
  changeDefaultAddress: async (addressId: number, onError) => {
    try {
      const response = await fetch(`/api/user`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          defaultShippingAddress: Number(addressId)
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        onError?.(errorData?.errorCode, errorData?.message || "Failed to change default address");
        return false;
      }
      set((state) => ({
        user: state.user
          ? { ...state.user, defaultShippingAddress: addressId }
          : null
      }))
      return true;
    } catch {
        onError?.(undefined, "Network error. Is the server running?");
        return false;
      }
    }
}));
