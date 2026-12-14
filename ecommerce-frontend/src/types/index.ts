export interface User {
  id: number; // Use 'number' if your Prisma ID is an Int
  email: string;
  name?: string | null;
  role?: 'USER' | 'ADMIN'; // Add any other roles you have
  // Matches the backend PublicUser select (GET /auth/me); both nullable.
  defaultShippingAddress: number | null;
  defaultBillingAddress: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: number;
  name: string;
  image_url: string;
  description: string;
  price: number;
  tags: string;
  createdAt: Date;
  updatedAt: Date;
  cart: Object[];
  orderProduct: Object[]
}

export interface Address {
  id: number,
  lineOne: string,
  lineTwo: string | null,
  city: string,
  pincode: string,
  country: string,
  userId: number,
  createdAt: Date,
  updatedAt: Date,
  formattedAddress: string
}

export type NewsletterForm = {
  email: string;
};
