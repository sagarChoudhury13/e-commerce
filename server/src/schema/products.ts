import {z} from 'zod';

export const productSchema = z.object({
    name: z.string().min(2),
    description: z.string().min(2),
    tags: z.union([z.string(), z.array(z.string())]),
    price: z.coerce.number().positive(),

})

// For partial updates: every field optional, unknown keys (id, createdAt,
// image_url, ...) are stripped by Zod and never reach Prisma.
export const updateProductSchema = productSchema.partial()