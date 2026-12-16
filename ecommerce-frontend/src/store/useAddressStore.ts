import type { Address } from "@/types/index";
import { create } from 'zustand';

export interface NewAddress {
    lineOne: string;
    lineTwo: string | null;
    city: string;
    pincode: string;
    country: string;
}

interface AddressStore {
    addresses: Address[];
    setAddresses: () => Promise<void>;
    addAddress: (address: NewAddress, onError?: (code: string | undefined, message: string) => void) => Promise<Address | null>;
    removeAddress: (id: number, onError?: (code: string | undefined, message: string) => void) => Promise<boolean>;
}

export const useAddressStore = create<AddressStore>((set, get) => ({
    // 1. Initial state
    addresses: [],

    // 2. Overwrite the entire array (great for initial fetch from backend)
    setAddresses: async () => {
        try {
            const response = await fetch(`/api/user/address`, {
                method: "GET",
                headers: {
        "Content-Type": "application/json",
      },
            })

            if (!response.ok) {
                // 401 = session gone: clear. Other failures keep the
                // addresses we already have instead of blanking the UI.
                if (response.status === 401) {
                    set({ addresses: [] });
                }
                return;
            }

            const data = await response.json();
            set({ addresses: data });
        } catch (err: any) {
            console.log(err);
        }
    },

    // 3. Append a new address to the existing array
    addAddress: async (address: NewAddress, onError) => {
        try {
            const response = await fetch(`/api/user/address`, {
                method: "POST",
               headers: {
        "Content-Type": "application/json",
    },
                body: JSON.stringify({
                    lineOne: address.lineOne,
                    lineTwo: address.lineTwo,
                    city: address.city,
                    pincode: address.pincode,
                    country: address.country
                })
            });
            const data = await response.json().catch(() => null);
            if (!response.ok) {
                onError?.(data?.errorCode, data?.message || "Failed to add address");
                return null;
            }
            const newAddress = data as Address;
            set((state) => ({
                addresses: [...state.addresses, newAddress]
            }));
            return newAddress;

        } catch {
            onError?.(undefined, "Network error. Is the server running?");
            return null;
        }
    },

    // 4. Remove an address by filtering out the specific index
    removeAddress: async (id: number, onError) => {
        try {
            const response = await fetch(`/api/user/address/${id}`, {
                method: "DELETE",
                headers: {
        "Content-Type": "application/json",
    },
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => null);
                onError?.(errorData?.errorCode, errorData?.message || "Failed to delete address");
                return false;
            }
            set((state) => ({
                addresses: state.addresses.filter((a) => a.id !== id)
            }));
            return true;
        } catch {
            onError?.(undefined, "Network error. Is the server running?");
            return false;
        }
    }
}));