import { create } from 'zustand';
import type { Product } from '../types';

interface CartStore {
  items: Array<{ productId: number; quantity: number; products: Product }>; 
  isLoaded: boolean; // Tracks if the initial fetch is complete
  fetchCart: () => Promise<void>;
  addToCart: (product: Product, onError?: (code: string | undefined, message: string) => void, quantity?: number) => Promise<boolean>;
  updateQuantity: (
    productId: number, 
    quantity: number, 
    onError?: (code: string | undefined, message: string) => void
  ) => Promise<boolean>;
  clearCartItem: (productId: number, onError?: (code: string | undefined, message: string) => void) => Promise<boolean>,
  clearCart: () => void;
}

export const useCartStore = create<CartStore>((set,get) => ({
  items: [],
  isLoaded: false,

  // 1. Fetch existing cart from the database on initial load
  fetchCart: async () => {
    try {
      const response = await fetch(`/api/cart`, {
        method: "GET",
      });

      if (response.ok) {
        const cartData = await response.json();

        const fetchedItems = cartData.map((item:any) => ({
          productId: Number(item.productId),
          quantity: Number(item.quantity),
          products: item.products, 
        }));

        set({ items: fetchedItems, isLoaded: true });
      } else {
        // 401 (logged out / expired session): drop stale items and settle
        set({ items: [], isLoaded: true });
      }
       
    } catch (error) {
      console.log(error);
      set({ isLoaded: true });
    }
  },
  addToCart: async (product: Product, onError, quantity = 1) => {
    // Snapshot for rollback; adding increments an existing entry locally
    // (mirrors the server's upsert-increment semantics, one row per product).
    const prevItems = get().items;

    set((state) => ({
      items: state.items.some(item => item.productId === product.id)
        ? state.items.map(item => item.productId === product.id ? { ...item, quantity: item.quantity + quantity } : item)
        : [...state.items, { productId: product.id, quantity, products: product }],
    }));

    try{
      const response = await fetch(`/api/cart`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ productId : product.id, quantity }),
      });

      if(!response.ok){
        const errorData = await response.json().catch(() => null);
        set({ items: prevItems });
        onError?.(errorData?.errorCode, errorData?.message || "Failed to add item to cart");
        return false;
      }

      // Reconcile the quantity with the server-returned row.
      const data = await response.json().catch(() => null);
      if (data && typeof data.quantity === "number") {
        set((state) => ({
          items: state.items.map(item => item.productId === product.id ? { ...item, quantity: data.quantity } : item),
        }));
      }
      return true;
    }catch {
      set({ items: prevItems });
      onError?.(undefined, "Network error. Is the server running?");
      return false;
    }
  },
  // 3. Optimistic Update (Existing logic)
  updateQuantity: async (productId: number, newQuantity: number, onError) => {

    if (newQuantity < 1) {
      return get().clearCartItem(productId, onError);
    }

    const prevItems = get().items;
     
   set((state) => ({
        items: state.items.map((item) =>
          item.productId === productId
            ? { ...item, quantity: newQuantity }
            : item
        ),
      }));

    try {      
      const response = await fetch(`/api/cart/${productId}`, {
        method: "PUT", 
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ 
          quantity: newQuantity 
        }), 
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        set({ items: prevItems });
        onError?.(errorData?.errorCode, errorData?.message || "Failed to update quantity");
        return false;
      }

      // Reconcile from the server-returned cart row when present.
      const data = await response.json().catch(() => null);
      if (data && typeof data.quantity === "number") {
        set((state) => ({
          items: state.items.map(item =>
            item.productId === productId
              ? { ...item, quantity: data.quantity, products: data.products ?? item.products }
              : item
          ),
        }));
      }
      return true;
    } catch {
      set({ items: prevItems });
      onError?.(undefined, "Network error. Is the server running?");
      return false;
    }
  },

  clearCartItem: async(productId: number, onError) => {
    const prevItems = get().items;
    set((state) => ({
      items: state.items.filter((item) => item.productId !== productId),
    }));
    try {
      const response = await fetch(`/api/cart/${productId}`, {
        method: "DELETE", 
        headers: {
          "Content-Type": "application/json",
        }
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        set({ items: prevItems });
        onError?.(errorData?.errorCode, errorData?.message || "Failed to remove item from cart");
        return false;
      }
      return true;
    } catch {
      set({ items: prevItems });
      onError?.(undefined, "Network error. Is the server running?");
      return false;
    }
  },
  clearCart: () => set({ items: [] })
}));