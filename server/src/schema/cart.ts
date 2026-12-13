import {z} from "zod";

export const cartSchema = z.object({
    productId : z.number().int().positive(),
    quantity: z.number().int().min(1).max(999)
})

export const changeQuantitySchema = z.object({
    quantity: z.number().int().min(1).max(999)
})
