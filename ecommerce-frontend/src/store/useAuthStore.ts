import { User } from '@/types';
import { create } from 'zustand';
import { removeAuthCookie } from '@/actions/auth';
import { useCartStore } from '@/store/useCartStore';
import { useAddressStore } from '@/store/useAddressStore';


interface AuthState {
  user: User | null;
  setUser: (user: User | null) => void;
  syncSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  changeDefaultAddress: (addressId: number, onError: (code: string | undefined, message: string) => void
  ) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  setUser: (user) => set({ user }),

  // Hydrate user + cart + addresses from the server (cookie auth via the
  // /api proxy). Returns false when there is no valid session (e.g. 401),
  // leaving all stores cleared.
  syncSession: async () => {
    try {
      const res = await fetch(`/api/auth/me`);
      if (!res.ok) {
        useCartStore.setState({ items: [], isLoaded: true });
        useAddressStore.setState({ addresses: [] });
        set({ user: null });
        return false;
      }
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
        return;
      }
      const {defaultShippingAddress} = await response.json();
      if (defaultShippingAddress) {
        set((state) => ({
          user: state.user
            ? { ...state.user, defaultShippingAddress: addressId }
            : null
        }))
      }} catch {
        onError?.(undefined, "Network error. Is the server running?");
      }
    }
}));
